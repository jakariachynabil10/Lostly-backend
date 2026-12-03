import { prisma } from "../prisma";
import {
  ClaimStatus,
  MatchStatus,
  ReportStatus,
  NotificationType,
  Prisma,
  VerificationReviewStatus,
} from "@prisma/client";
import { AppError } from "../middleware/error.middleware";
import { NotificationService } from "./notification.service";
import { AuditService } from "./audit.service";
import { TrustService } from "./trust.service";
import { SuspiciousActivityService } from "./suspicious-activity.service";
import { SettingsService } from "./settings.service";

export interface CreateClaimInput {
  matchId: string;
}

export type ClaimAction = "approve" | "reject" | "cancel" | "complete" | "flag";

export interface ClaimActionInput {
  action: ClaimAction;
  reviewNotes?: string;
  reason?: string;
}

export interface ClaimQueryOptions {
  role?: "claimant" | "finder";
  status?: ClaimStatus;
  page?: number;
  limit?: number;
}

function isPrismaJsonObject(
  value: Prisma.JsonValue,
): value is Prisma.JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export class ClaimService {
  private static omitReviewNotes<T extends object>(
    claim: T,
  ): Omit<T, "reviewNotes"> {
    const { reviewNotes: _reviewNotes, ...publicClaim } =
      claim as T & { reviewNotes?: unknown };
    return publicClaim;
  }

  private static async trustSafely(operation: () => Promise<unknown>) {
    try {
      await operation();
    } catch (error) {
      console.warn("[ClaimService] Trust/detection hook failed:", error);
    }
  }

  private static async notifySafely(
    params: Parameters<typeof NotificationService.createNotification>[0],
  ) {
    try {
      await NotificationService.createNotification(params);
    } catch (error) {
      console.warn("[ClaimService] Notification dispatch failed:", error);
    }
  }

  private static async runSerializableTransaction<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await prisma.$transaction(operation, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        });
      } catch (error) {
        if ((error as { code?: string })?.code !== "P2034" || attempt === 1) {
          throw error;
        }
      }
    }
  }

  private static async updateClaimStatus(
    tx: Prisma.TransactionClient,
    claimId: string,
    allowedStatuses: ClaimStatus[],
    data: Prisma.ClaimUpdateManyMutationInput,
  ) {
    const updated = await tx.claim.updateMany({
      where: { id: claimId, status: { in: allowedStatuses } },
      data,
    });
    if (updated.count !== 1) {
      const error: AppError = new Error("Claim was modified, please refresh");
      error.statusCode = 409;
      throw error;
    }
    return tx.claim.findUniqueOrThrow({ where: { id: claimId } });
  }

  /**
  * Helper to check if a report has any remaining active claims.
   */
  private static async hasOtherActiveClaims(
    tx: Prisma.TransactionClient,
    reportId: string,
    excludeClaimId?: string,
  ): Promise<boolean> {
    const activeCount = await tx.claim.count({
      where: {
        id: excludeClaimId ? { not: excludeClaimId } : undefined,
        status: {
          in: [
            ClaimStatus.PENDING,
            ClaimStatus.UNDER_REVIEW,
            ClaimStatus.APPROVED,
          ],
        },
        match: {
          OR: [{ lostReportId: reportId }, { foundReportId: reportId }],
        },
      },
    });
    return activeCount > 0;
  }

  /**
   * Helper to revert report status to MATCH_FOUND if no other active claim exists
   */
  private static async revertReportStatusIfNeeded(
    tx: Prisma.TransactionClient,
    reportId: string,
    excludeClaimId: string,
  ) {
    const hasActive = await this.hasOtherActiveClaims(
      tx,
      reportId,
      excludeClaimId,
    );
    if (!hasActive) {
      await tx.itemReport.update({
        where: { id: reportId },
        data: { status: ReportStatus.MATCH_FOUND },
      });
    }
  }

  /**
   * Create a new claim against a match
   */
  static async createClaim(claimantId: string, input: CreateClaimInput) {
    const settings = await SettingsService.getSettings();
    const claimant = await prisma.user.findUnique({
      where: { id: claimantId },
      select: { trustStatus: true },
    });
    if (claimant?.trustStatus === "FRAUD") {
      const err: AppError = new Error("Restricted accounts cannot create claims");
      err.statusCode = 403;
      throw err;
    }
    // 1. Fetch match and its reports
    const match = await prisma.match.findUnique({
      where: { id: input.matchId },
      include: {
        lostReport: {
          include: {
            user: { select: { id: true, name: true } },
          },
        },
        foundReport: {
          include: {
            user: { select: { id: true, name: true } },
          },
        },
      },
    });

    if (!match) {
      const err: AppError = new Error("Match candidate not found");
      err.statusCode = 404;
      throw err;
    }

    if (
      match.status === MatchStatus.DISMISSED ||
      match.lostReport.status === ReportStatus.REJECTED ||
      match.foundReport.status === ReportStatus.REJECTED
    ) {
      const err: AppError = new Error("This match is no longer available for claims");
      err.statusCode = 400;
      throw err;
    }

    // 2. Ownership & Role Validation
    // Claimant must be the owner of the LOST report
    if (match.lostReport.userId !== claimantId) {
      const err: AppError = new Error(
        "Only the owner of the lost report can initiate an ownership claim",
      );
      err.statusCode = 403;
      throw err;
    }

    // Users cannot claim against their own reports
    if (match.foundReport.userId === claimantId) {
      const err: AppError = new Error(
        "You cannot submit an ownership claim against your own report",
      );
      err.statusCode = 400;
      throw err;
    }

    

    // Reports must not already be RESOLVED or CLOSED
    if (
      match.lostReport.status === ReportStatus.RESOLVED ||
      match.lostReport.status === ReportStatus.CLOSED ||
      match.foundReport.status === ReportStatus.RESOLVED ||
      match.foundReport.status === ReportStatus.CLOSED
    ) {
      const err: AppError = new Error(
        "Cannot claim an item that is already resolved or closed",
      );
      err.statusCode = 400;
      throw err;
    }

    // Execute race-sensitive checks and creation together.
    const finderId = match.foundReport.userId;

    const result = await this.runSerializableTransaction(async (tx) => {
      const activeClaimsCount = await tx.claim.count({
        where: {
          claimantId,
          status: { in: [ClaimStatus.PENDING, ClaimStatus.UNDER_REVIEW] },
        },
      });

      if (activeClaimsCount >= settings.MAX_ACTIVE_CLAIMS_PER_USER) {
        const err: AppError = new Error(
          `Active claim limit reached (maximum ${settings.MAX_ACTIVE_CLAIMS_PER_USER} concurrent active claims allowed). Please await resolution of existing claims.`,
        );
        err.statusCode = 400;
        throw err;
      }

      const existingActiveClaim = await tx.claim.findFirst({
        where: {
          matchId: match.id,
          claimantId,
          status: { in: [ClaimStatus.PENDING, ClaimStatus.UNDER_REVIEW] },
        },
      });

      if (existingActiveClaim) {
        const err: AppError = new Error(
          "You already have an active claim for this match.",
        );
        err.statusCode = 409;
        throw err;
      }

      // Create Claim
      const claim = await tx.claim.create({
        data: {
          matchId: match.id,
          claimantId,
          finderId,
          status: ClaimStatus.PENDING,
        },
      });

      // Update both reports to CLAIM_PENDING
      await tx.itemReport.update({
        where: { id: match.lostReportId },
        data: { status: ReportStatus.CLAIM_PENDING },
      });

      await tx.itemReport.update({
        where: { id: match.foundReportId },
        data: { status: ReportStatus.CLAIM_PENDING },
      });

      return claim;
    });

    // 6. Notify Finder (CLAIM_RECEIVED)
    await this.notifySafely({
      userId: finderId,
      type: NotificationType.CLAIM_RECEIVED,
      title: "New Ownership Claim Received",
      message: `${match.lostReport.user.name} submitted an ownership claim for the found item "${match.foundReport.itemName}". Please set up verification questions.`,
      link: `/claims/${result.id}`,
    });

    await AuditService.logSafely({
      actorId: claimantId,
      action: "CLAIM_CREATED",
      targetType: "CLAIM",
      targetId: result.id,
      description: "Claim created",
      metadata: { matchId: match.id },
    });

    await this.trustSafely(() =>
      SuspiciousActivityService.afterClaimCreated(
        claimantId,
        result.id,
        match.foundReportId,
      ),
    );

    return this.omitReviewNotes(result);
  }

  /**
   * List claims for a user (either as claimant or finder)
   */
  static async getClaims(userId: string, options: ClaimQueryOptions = {}) {
    const page = Math.max(1, Number(options.page) || 1);
    const limit = Math.max(1, Math.min(100, Number(options.limit) || 10));
    const skip = (page - 1) * limit;

    const where: Prisma.ClaimWhereInput = {};

    if (options.role === "claimant") {
      where.claimantId = userId;
    } else if (options.role === "finder") {
      where.finderId = userId;
    } else {
      where.OR = [{ claimantId: userId }, { finderId: userId }];
    }

    if (options.status) {
      where.status = options.status;
    }

    const [claims, total] = await Promise.all([
      prisma.claim.findMany({
        where,
        include: {
          claimant: {
            select: { id: true, name: true, profileImage: true },
          },
          finder: {
            select: { id: true, name: true, profileImage: true },
          },
          match: {
            include: {
              lostReport: {
                select: {
                  id: true,
                  itemName: true,
                  imageUrl: true,
                  location: true,
                  date: true,
                  status: true,
                },
              },
              foundReport: {
                select: {
                  id: true,
                  itemName: true,
                  imageUrl: true,
                  location: true,
                  date: true,
                  status: true,
                },
              },
            },
          },
          _count: {
            select: { questions: true },
          },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.claim.count({ where }),
    ]);

    return {
      claims: claims.map((claim) => this.omitReviewNotes(claim)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  /**
   * Get single claim detail (participants only)
   * Contact details are hidden until APPROVED or COMPLETED
   */
  static async getClaimById(claimId: string, userId: string) {
    const claim = await prisma.claim.findUnique({
      where: { id: claimId },
      include: {
        claimant: {
          select: { id: true, name: true, email: true, profileImage: true },
        },
        finder: {
          select: { id: true, name: true, email: true, profileImage: true },
        },
        match: {
          include: {
            lostReport: {
              include: {
                category: true,
                user: { select: { id: true, name: true } },
              },
            },
            foundReport: {
              include: {
                category: true,
                user: { select: { id: true, name: true } },
              },
            },
          },
        },
        questions: {
          include: {
            answers: {
              orderBy: { createdAt: "asc" },
            },
          },
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!claim) {
      const err: AppError = new Error("Claim room not found");
      err.statusCode = 404;
      throw err;
    }

    // Authorization: only claimant or finder can access
    const isClaimant = claim.claimantId === userId;
    const isFinder = claim.finderId === userId;

    if (!isClaimant && !isFinder) {
      const err: AppError = new Error(
        "Unauthorized to access this verification room",
      );
      err.statusCode = 403;
      throw err;
    }

    // Enforce privacy rule: Contact details hidden until claim is APPROVED or COMPLETED
    const canSeeContactDetails =
      claim.status === ClaimStatus.APPROVED ||
      claim.status === ClaimStatus.COMPLETED;

    const publicClaim = this.omitReviewNotes(claim);
    return {
      ...publicClaim,
      userRole: isClaimant ? ("claimant" as const) : ("finder" as const),
      claimant: {
        id: claim.claimant.id,
        name: claim.claimant.name,
        profileImage: claim.claimant.profileImage,
        email: canSeeContactDetails ? claim.claimant.email : undefined,
      },
      finder: {
        id: claim.finder.id,
        name: claim.finder.name,
        profileImage: claim.finder.profileImage,
        email: canSeeContactDetails ? claim.finder.email : undefined,
      },
    };
  }

  /**
   * Transition claim actions: approve, reject, cancel, complete
   */
  static async handleClaimAction(
    claimId: string,
    userId: string,
    input: ClaimActionInput,
  ) {
    const claim = await prisma.claim.findUnique({
      where: { id: claimId },
      include: {
        match: {
          include: {
            lostReport: true,
            foundReport: true,
          },
        },
      },
    });

    if (!claim) {
      const err: AppError = new Error("Claim not found");
      err.statusCode = 404;
      throw err;
    }

    const isClaimant = claim.claimantId === userId;
    const isFinder = claim.finderId === userId;

    if (!isClaimant && !isFinder) {
      const err: AppError = new Error("Unauthorized to modify this claim");
      err.statusCode = 403;
      throw err;
    }

    const { action, reviewNotes } = input;

    switch (action) {
      case "flag": {
        if (!input.reason?.trim()) {
          const err: AppError = new Error("A flag reason is required");
          err.statusCode = 400;
          throw err;
        }
        const reportedUserId =
          isClaimant ? claim.finderId : claim.claimantId;
        await prisma.$transaction(async (tx) => {
          const existing = await tx.suspiciousActivity.findFirst({
            where: {
              userId: reportedUserId,
              type: "CLAIM_FLAGGED",
              status: { in: ["OPEN", "UNDER_REVIEW"] },
            },
          });
          const evidence: Prisma.InputJsonObject = {
            count: 1,
            claimIds: [claim.id],
            window: "single event",
          };
          if (existing) {
            const previous = isPrismaJsonObject(existing.evidence)
              ? existing.evidence
              : {};
            const previousClaimIds = Array.isArray(previous.claimIds)
              ? previous.claimIds.filter(
                  (id): id is string => typeof id === "string",
                )
              : [];
            const claimIds = [...new Set([...previousClaimIds, claim.id])];
            const previousCount =
              typeof previous.count === "number" ? previous.count : 0;
            await tx.suspiciousActivity.update({
              where: { id: existing.id },
              data: {
                description: "A claim participant flagged this claim.",
                evidence: {
                  ...previous,
                  count:
                    previousCount +
                    Number(!previousClaimIds.includes(claim.id)),
                  claimIds,
                  window: "single event",
                },
              },
            });
          } else {
            await tx.suspiciousActivity.create({
              data: {
                userId: reportedUserId,
                type: "CLAIM_FLAGGED",
                riskLevel: "MEDIUM",
                description: "A claim participant flagged this claim.",
                evidence,
              },
            });
          }
          await AuditService.log({
            actorId: userId,
            action: "CLAIM_FLAGGED",
            targetType: "CLAIM",
            targetId: claim.id,
            description: input.reason!.trim(),
            metadata: { reportedUserId },
          }, tx);
        });
        return this.omitReviewNotes(claim);
      }
      case "approve": {
        // Only finder can approve
        if (!isFinder) {
          const err: AppError = new Error(
            "Only the finder can approve an ownership claim",
          );
          err.statusCode = 403;
          throw err;
        }

        // Only from UNDER_REVIEW
        if (claim.status !== ClaimStatus.UNDER_REVIEW) {
          const err: AppError = new Error(
            `Cannot approve claim from status ${claim.status}. Claim must be UNDER_REVIEW.`,
          );
          err.statusCode = 400;
          throw err;
        }

        // Rule 8: Only one APPROVED claim per found report at a time
        const updatedClaim = await this.runSerializableTransaction(async (tx) => {
          const questions = await tx.verificationQuestion.findMany({
            where: { claimId: claim.id },
            select: { answers: { select: { reviewStatus: true } } },
          });
          if (questions.length === 0) {
            const err: AppError = new Error(
              "Add at least one verification question before approving this claim.",
            );
            err.statusCode = 400;
            throw err;
          }
          if (
            questions.some(
              (question) =>
                question.answers.length !== 1 ||
                question.answers[0].reviewStatus !==
                  VerificationReviewStatus.ACCEPTED,
            )
          ) {
            const err: AppError = new Error(
              "Every verification question must have an accepted answer before approval.",
            );
            err.statusCode = 400;
            throw err;
          }

          const existingApproved = await tx.claim.findFirst({
            where: {
              id: { not: claim.id },
              status: ClaimStatus.APPROVED,
              match: { foundReportId: claim.match.foundReportId },
            },
          });

          if (existingApproved) {
            const err: AppError = new Error(
              "Another claim on this found item is already approved. Cannot approve multiple claims simultaneously.",
            );
            err.statusCode = 400;
            throw err;
          }

          return this.updateClaimStatus(
            tx,
            claim.id,
            [ClaimStatus.UNDER_REVIEW],
            {
              status: ClaimStatus.APPROVED,
              reviewedAt: new Date(),
              reviewNotes: reviewNotes?.trim() || null,
            },
          );
        });

        // Notify Claimant (CLAIM_APPROVED)
        await this.notifySafely({
          userId: claim.claimantId,
          type: NotificationType.CLAIM_APPROVED,
          title: "Ownership Claim Approved!",
          message: `Your ownership claim for "${claim.match.foundReport.itemName}" was approved! Contact details are now unlocked.`,
          link: `/claims/${claim.id}`,
        });

        await AuditService.logSafely({
          actorId: userId,
          action: "CLAIM_APPROVED",
          targetType: "CLAIM",
          targetId: claim.id,
          description: "Claim approved",
          metadata: {},
        });

        await this.trustSafely(() =>
          SuspiciousActivityService.afterClaimCreated(
            claim.claimantId,
            claim.id,
            claim.match.foundReportId,
          ),
        );

        return this.omitReviewNotes(updatedClaim);
      }

      case "reject": {
        // Only finder can reject
        if (!isFinder) {
          const err: AppError = new Error(
            "Only the finder can reject this claim",
          );
          err.statusCode = 403;
          throw err;
        }

        // Allowed from PENDING or UNDER_REVIEW
        if (
          claim.status !== ClaimStatus.PENDING &&
          claim.status !== ClaimStatus.UNDER_REVIEW
        ) {
          const err: AppError = new Error(
            `Cannot reject claim from status ${claim.status}. Claim must be PENDING or UNDER_REVIEW.`,
          );
          err.statusCode = 400;
          throw err;
        }

        // Reason (reviewNotes) is required
        if (!reviewNotes || !reviewNotes.trim()) {
          const err: AppError = new Error(
            "A clear rejection reason (reviewNotes) is required when rejecting a claim.",
          );
          err.statusCode = 400;
          throw err;
        }

        // Transaction: reject claim and revert reports if no other active claims
        const updatedClaim = await prisma.$transaction(async (tx) => {
          const updated = await this.updateClaimStatus(
            tx,
            claim.id,
            [ClaimStatus.PENDING, ClaimStatus.UNDER_REVIEW],
            {
              status: ClaimStatus.REJECTED,
              reviewNotes: reviewNotes.trim(),
              reviewedAt: new Date(),
            },
          );

          // Rule 7: Revert reports if no other active claim
          await this.revertReportStatusIfNeeded(
            tx,
            claim.match.lostReportId,
            claim.id,
          );
          await this.revertReportStatusIfNeeded(
            tx,
            claim.match.foundReportId,
            claim.id,
          );

          return updated;
        });

        // Notify Claimant (CLAIM_REJECTED)
        await this.notifySafely({
          userId: claim.claimantId,
          type: NotificationType.CLAIM_REJECTED,
          title: "Ownership Claim Rejected",
          message: `Your claim for "${claim.match.foundReport.itemName}" was rejected. Reason: "${reviewNotes.trim()}".`,
          link: `/claims/${claim.id}`,
        });

        await AuditService.logSafely({
          actorId: userId,
          action: "CLAIM_REJECTED",
          targetType: "CLAIM",
          targetId: claim.id,
          description: "Claim rejected",
          metadata: {},
        });

        await this.trustSafely(async () => {
          const [finder, rejectedAnswer] = await Promise.all([
            prisma.user.findUnique({
              where: { id: claim.finderId },
              select: { trustStatus: true },
            }),
            prisma.verificationAnswer.findFirst({
              where: {
                question: { claimId: claim.id },
                reviewStatus: VerificationReviewStatus.REJECTED,
              },
              select: { id: true },
            }),
          ]);
          await TrustService.applyEvent(
            claim.claimantId,
            rejectedAnswer
              ? "CLAIM_REJECTED_AFTER_FAILED_VERIFICATION"
              : "CLAIM_REJECTED_OTHER",
            {
              claimId: claim.id,
              rejectionWasFailedVerification: Boolean(rejectedAnswer),
              finderStatus: finder?.trustStatus,
            },
          );
          await SuspiciousActivityService.afterClaimRejected(claim.claimantId);
        });

        return this.omitReviewNotes(updatedClaim);
      }

      case "cancel": {
        // Only claimant can cancel
        if (!isClaimant) {
          const err: AppError = new Error(
            "Only the claimant can cancel this claim",
          );
          err.statusCode = 403;
          throw err;
        }

        // Allowed from PENDING or UNDER_REVIEW
        if (
          claim.status !== ClaimStatus.PENDING &&
          claim.status !== ClaimStatus.UNDER_REVIEW
        ) {
          const err: AppError = new Error(
            `Cannot cancel claim from status ${claim.status}. Claim must be PENDING or UNDER_REVIEW.`,
          );
          err.statusCode = 400;
          throw err;
        }

        // Transaction: cancel claim and revert reports if no other active claims
        const updatedClaim = await prisma.$transaction(async (tx) => {
          const updated = await this.updateClaimStatus(
            tx,
            claim.id,
            [ClaimStatus.PENDING, ClaimStatus.UNDER_REVIEW],
            {
              status: ClaimStatus.CANCELLED,
            },
          );

          // Rule 7: Revert reports if no other active claim
          await this.revertReportStatusIfNeeded(
            tx,
            claim.match.lostReportId,
            claim.id,
          );
          await this.revertReportStatusIfNeeded(
            tx,
            claim.match.foundReportId,
            claim.id,
          );

          return updated;
        });

        // Notify Finder (CLAIM_CANCELLED)
        await this.notifySafely({
          userId: claim.finderId,
          type: NotificationType.CLAIM_CANCELLED,
          title: "Claim Cancelled",
          message: `The ownership claim for "${claim.match.foundReport.itemName}" was cancelled by the claimant.`,
          link: `/claims/${claim.id}`,
        });

        await AuditService.logSafely({
          actorId: userId,
          action: "CLAIM_CANCELLED",
          targetType: "CLAIM",
          targetId: claim.id,
          description: "Claim cancelled",
          metadata: {},
        });

        await this.trustSafely(() =>
          SuspiciousActivityService.afterClaimCreated(
            claim.claimantId,
            claim.id,
            claim.match.foundReportId,
          ),
        );

        return this.omitReviewNotes(updatedClaim);
      }

      case "complete": {
        // Only finder can complete
        if (!isFinder) {
          const err: AppError = new Error(
            "Only the finder can mark an item as returned",
          );
          err.statusCode = 403;
          throw err;
        }

        // Must be in APPROVED status
        if (claim.status !== ClaimStatus.APPROVED) {
          const err: AppError = new Error(
            `Cannot complete claim from status ${claim.status}. Claim must be APPROVED first.`,
          );
          err.statusCode = 400;
          throw err;
        }

        // Transaction: Mark claim COMPLETED, both reports RESOLVED, cancel conflicting claims
        const { completedClaim, otherCancelledClaims } =
          await prisma.$transaction(async (tx) => {
            // 1. Mark this claim COMPLETED
            const completed = await this.updateClaimStatus(
              tx,
              claim.id,
              [ClaimStatus.APPROVED],
              {
                status: ClaimStatus.COMPLETED,
                completedAt: new Date(),
              },
            );

            // 2. Mark both reports RESOLVED
            await tx.itemReport.update({
              where: { id: claim.match.lostReportId },
              data: { status: ReportStatus.RESOLVED },
            });

            await tx.itemReport.update({
              where: { id: claim.match.foundReportId },
              data: { status: ReportStatus.RESOLVED },
            });

            // Rule 9: Automatically CANCEL any other open claims touching either of the two reports
            const otherClaims = await tx.claim.findMany({
              where: {
                id: { not: claim.id },
                status: {
                  in: [
                    ClaimStatus.PENDING,
                    ClaimStatus.UNDER_REVIEW,
                    ClaimStatus.APPROVED,
                  ],
                },
                match: {
                  OR: [
                    { lostReportId: claim.match.lostReportId },
                    { foundReportId: claim.match.foundReportId },
                  ],
                },
              },
              select: {
                id: true,
                claimantId: true,
                match: { select: { lostReportId: true, foundReportId: true } },
              },
            });

            for (const other of otherClaims) {
              const cancelled = await tx.claim.updateMany({
                where: {
                  id: other.id,
                  status: {
                    in: [
                      ClaimStatus.PENDING,
                      ClaimStatus.UNDER_REVIEW,
                      ClaimStatus.APPROVED,
                    ],
                  },
                },
                data: {
                  status: ClaimStatus.CANCELLED,
                  reviewNotes:
                    "Auto-cancelled: item has been returned and resolved in another claim.",
                },
              });
              if (cancelled.count !== 1) {
                const error: AppError = new Error(
                  "Claim was modified, please refresh",
                );
                error.statusCode = 409;
                throw error;
              }
            }

            const affectedReportIds = new Set<string>();
            for (const other of otherClaims) {
              affectedReportIds.add(other.match.lostReportId);
              affectedReportIds.add(other.match.foundReportId);
            }
            affectedReportIds.delete(claim.match.lostReportId);
            affectedReportIds.delete(claim.match.foundReportId);
            for (const reportId of affectedReportIds) {
              await this.revertReportStatusIfNeeded(tx, reportId, claim.id);
            }

            return {
              completedClaim: this.omitReviewNotes(completed),
              otherCancelledClaims: otherClaims,
            };
          });

        // Notify Claimant (CLAIM_COMPLETED)
        await this.notifySafely({
          userId: claim.claimantId,
          type: NotificationType.CLAIM_COMPLETED,
          title: "Item Returned & Recovery Complete!",
          message: `The finder marked "${claim.match.foundReport.itemName}" as returned. Your recovery is complete!`,
          link: `/claims/${claim.id}`,
        });

        await AuditService.logSafely({
          actorId: userId,
          action: "CLAIM_COMPLETED",
          targetType: "CLAIM",
          targetId: claim.id,
          description: "Claim completed",
          metadata: {},
        });

        await this.trustSafely(async () => {
          await TrustService.applyEvent(
            claim.finderId,
            "CLAIM_COMPLETED_AS_FINDER",
            { claimId: claim.id },
          );
          await TrustService.applyEvent(
            claim.claimantId,
            "CLAIM_COMPLETED_AS_CLAIMANT",
            { claimId: claim.id },
          );
        });

        // Notify other claimants whose claims were auto-cancelled
        for (const other of otherCancelledClaims) {
          if (other.claimantId !== claim.claimantId) {
            await this.notifySafely({
              userId: other.claimantId,
              type: NotificationType.CLAIM_CANCELLED,
              title: "Claim Closed",
              message: `The item "${claim.match.foundReport.itemName}" was confirmed returned to another owner and has been resolved.`,
              link: `/claims/${other.id}`,
            });
          }
        }

        return completedClaim;
      }

      default: {
        const err: AppError = new Error(`Unsupported action: ${action}`);
        err.statusCode = 400;
        throw err;
      }
    }
  }
}
