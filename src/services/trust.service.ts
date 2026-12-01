import {
  ClaimStatus,
  NotificationType,
  Prisma,
  ReportStatus,
  SuspiciousActivityStatus,
  SuspiciousActivityType,
  TrustStatus,
  UserRole,
} from "@prisma/client";
import { prisma } from "../prisma";
import { AppError } from "../middleware/error.middleware";
import { AuditService } from "./audit.service";
import { TRUST_EVENT_DELTAS, TrustEvent, clampTrustScore } from "../config/trust.config";

export interface TrustActor {
  id: string;
  role: UserRole;
}

export interface TrustEventContext {
  claimId?: string;
  answerId?: string;
  activityId?: string;
  activityRisk?: "MEDIUM" | "HIGH";
  finderStatus?: TrustStatus;
  rejectionWasFailedVerification?: boolean;
  reportId?: string;
  [key: string]: unknown;
}

export type TrustActivityDecision =
  | "start_review"
  | "clear"
  | "CLEAR"
  | "escalate"
  | "dismiss"
  | "CONFIRM_FRAUD";

function error(message: string, statusCode = 400): AppError {
  const err: AppError = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export class TrustService {
  static async applyEvent(
    userId: string,
    event: TrustEvent,
    context: TrustEventContext = {},
  ) {
    return prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          trustScore: true,
          trustStatus: true,
        },
      });
      if (!user) throw error("User not found", 404);

      if (
        (event === "CLAIM_REJECTED_AFTER_FAILED_VERIFICATION" ||
          event === "CLAIM_REJECTED_OTHER") &&
        context.finderStatus !== TrustStatus.GOOD
      ) {
        return user;
      }

      const eventReference =
        event === "ANSWER_ACCEPTED"
          ? context.answerId
            ? `claimId=${context.claimId};answerId=${context.answerId}`
            : undefined
          : event === "ACTIVITY_MEDIUM_CREATED" ||
              event === "ACTIVITY_HIGH_CREATED"
            ? context.activityId
              ? `activityId=${context.activityId}`
              : undefined
            : event === "STAFF_CONFIRMED_FALSE_REPORT"
              ? context.reportId
                ? `reportId=${context.reportId}`
                : undefined
              : context.claimId
                ? `claimId=${context.claimId}`
                : undefined;
      let reason = `${event}: ${event.replaceAll("_", " ").toLowerCase()}${
        eventReference ? ` [${eventReference}]` : ""
      }`;
      if (eventReference) {
        const duplicate = await tx.userTrustHistory.findFirst({
          where: {
            userId,
            reason: {
              startsWith: `${event}:`,
              contains: `[${eventReference}]`,
            },
          },
          select: { id: true },
        });
        if (duplicate) return user;
      }

      let delta = 0;
      if (event === "CLAIM_REJECTED_AFTER_FAILED_VERIFICATION") {
        if (context.rejectionWasFailedVerification !== true) {
          return user;
        }
        delta = TRUST_EVENT_DELTAS.CLAIM_REJECTED_AFTER_FAILED_VERIFICATION;
      } else if (event === "CLAIM_REJECTED_OTHER") {
        delta = TRUST_EVENT_DELTAS.CLAIM_REJECTED_OTHER;
      } else if (event === "ANSWER_ACCEPTED") {
        if (!context.claimId) return user;
        const acceptedCount = await tx.userTrustHistory.count({
          where: {
            userId,
            reason: {
              startsWith: "ANSWER_ACCEPTED:",
              contains: `[claimId=${context.claimId};`,
            },
          },
        });
        if (acceptedCount >= 3) return user;
        delta = TRUST_EVENT_DELTAS.ANSWER_ACCEPTED;
      } else {
        delta = TRUST_EVENT_DELTAS[event];
      }

      const previousScore = user.trustScore;
      const previousStatus = user.trustStatus;
      let newScore = clampTrustScore(previousScore + delta);

      const highActivity = await tx.suspiciousActivity.findFirst({
        where: {
          userId,
          OR: [
            {
              status: {
                in: [
                  SuspiciousActivityStatus.OPEN,
                  SuspiciousActivityStatus.UNDER_REVIEW,
                ],
              },
              riskLevel: "HIGH",
            },
            { status: SuspiciousActivityStatus.ESCALATED },
          ],
        },
      });

      if (previousStatus !== TrustStatus.FRAUD && newScore < 80) {
        const thresholdActivity = await tx.suspiciousActivity.findFirst({
          where: {
            userId,
            type: SuspiciousActivityType.SCORE_THRESHOLD,
            status: {
              in: [
                SuspiciousActivityStatus.OPEN,
                SuspiciousActivityStatus.UNDER_REVIEW,
                SuspiciousActivityStatus.ESCALATED,
              ],
            },
          },
        });
        if (!thresholdActivity) {
          const riskLevel = newScore < 50 ? "HIGH" : "MEDIUM";
          const created = await tx.suspiciousActivity.create({
            data: {
              userId,
              type: SuspiciousActivityType.SCORE_THRESHOLD,
              riskLevel,
              description: "Trust score entered the review threshold.",
              evidence: {
                count: 1,
                claimIds: [],
                window: "score recalculation",
              },
            },
          });
          reason += `; SCORE_THRESHOLD ${riskLevel.toLowerCase()} activity created`;
          newScore = clampTrustScore(
            newScore +
              (riskLevel === "HIGH"
                ? TRUST_EVENT_DELTAS.ACTIVITY_HIGH_CREATED
                : TRUST_EVENT_DELTAS.ACTIVITY_MEDIUM_CREATED),
          );
          if (riskLevel === "HIGH") {
            await this.notifyStaffOfHighActivity(tx, created.id);
          } else if (newScore < 50) {
            await tx.suspiciousActivity.update({
              where: { id: created.id },
              data: { riskLevel: "HIGH" },
            });
            reason += "; SCORE_THRESHOLD escalated to high";
            newScore = clampTrustScore(
              newScore + TRUST_EVENT_DELTAS.ACTIVITY_HIGH_CREATED,
            );
            await this.notifyStaffOfHighActivity(tx, created.id);
          }
        } else if (
          newScore < 50 &&
          thresholdActivity.riskLevel !== "HIGH"
        ) {
          await tx.suspiciousActivity.update({
            where: { id: thresholdActivity.id },
            data: { riskLevel: "HIGH" },
          });
          reason += "; SCORE_THRESHOLD escalated to high";
          newScore = clampTrustScore(
            newScore + TRUST_EVENT_DELTAS.ACTIVITY_HIGH_CREATED,
          );
          await this.notifyStaffOfHighActivity(tx, thresholdActivity.id);
        }
      }

      let newStatus: TrustStatus = previousStatus;
      if (previousStatus !== TrustStatus.FRAUD) {
        if (highActivity) {
          newStatus = TrustStatus.POTENTIAL_FRAUD;
        } else if (newScore >= 80) {
          newStatus = TrustStatus.GOOD;
        } else if (newScore >= 50) {
          newStatus = TrustStatus.POTENTIAL_FRAUD;
        } else {
          newStatus = TrustStatus.POTENTIAL_FRAUD;
        }
      }

      if (newScore !== previousScore || newStatus !== previousStatus) {
        await tx.user.update({
          where: { id: userId },
          data: { trustScore: newScore, trustStatus: newStatus, trustStatusUpdatedAt: new Date() },
        });
      }

      await tx.userTrustHistory.create({
        data: {
          userId,
          previousStatus,
          newStatus,
          previousScore,
          newScore,
          reason,
          changedBy: null,
        },
      });

      return { score: newScore, status: newStatus };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  private static async notifyStaffOfHighActivity(
    tx: Prisma.TransactionClient,
    activityId: string,
  ) {
    const staff = await tx.user.findMany({
      where: { role: { in: [UserRole.MODERATOR, UserRole.ADMIN] } },
      select: { id: true },
    });
    await Promise.all(
      staff.map((member) =>
        tx.notification.create({
          data: {
            userId: member.id,
            type: NotificationType.STAFF_REVIEW_NEEDED,
            title: "Suspicious activity needs review",
            message: "A high-risk suspicious activity was detected and requires staff review.",
            link: `/staff/suspicious-activities/${activityId}`,
          },
        }),
      ),
    );
  }

  static async getOwnerStatus(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { trustStatus: true },
    });
    if (!user) throw error("User not found", 404);
    const message =
      user.trustStatus === TrustStatus.GOOD
        ? "This account currently has no significant trust or safety issues."
        : user.trustStatus === TrustStatus.POTENTIAL_FRAUD
          ? "This account has been flagged for additional review."
          : "This account has been restricted by platform administration.";
    return { status: user.trustStatus, message };
  }

  static async getPublicBadge(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { trustStatus: true },
    });
    if (!user) throw error("User not found", 404);
    return {
      badge:
        user.trustStatus === TrustStatus.GOOD
          ? "In good standing"
          : user.trustStatus === TrustStatus.POTENTIAL_FRAUD
            ? "Account under review"
            : "Account restricted",
    };
  }

  private static async cancelOpenClaimsForUser(
    tx: Prisma.TransactionClient,
    userId: string,
  ) {
    const claims = await tx.claim.findMany({
      where: {
        OR: [{ claimantId: userId }, { finderId: userId }],
        status: { in: [ClaimStatus.PENDING, ClaimStatus.UNDER_REVIEW] },
      },
      include: {
        match: { select: { lostReportId: true, foundReportId: true } },
      },
    });

    for (const claim of claims) {
      const cancelled = await tx.claim.updateMany({
        where: {
          id: claim.id,
          status: { in: [ClaimStatus.PENDING, ClaimStatus.UNDER_REVIEW] },
        },
        data: {
          status: ClaimStatus.CANCELLED,
          reviewNotes: "Cancelled by platform administration.",
        },
      });
      if (cancelled.count !== 1) {
        throw error("Claim was modified, please refresh", 409);
      }

      const reportIds = new Set([
        claim.match.lostReportId,
        claim.match.foundReportId,
      ]);
      for (const reportId of reportIds) {
        const remaining = await tx.claim.count({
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
              OR: [{ lostReportId: reportId }, { foundReportId: reportId }],
            },
          },
        });
        if (remaining === 0) {
          await tx.itemReport.update({
            where: { id: reportId },
            data: { status: ReportStatus.MATCH_FOUND },
          });
        }
      }

      const counterpartyId =
        claim.claimantId === userId ? claim.finderId : claim.claimantId;
      await tx.notification.create({
        data: {
          userId: counterpartyId,
          type: NotificationType.CLAIM_CANCELLED,
          title: "Claim cancelled",
          message: "An ownership claim was cancelled by the platform.",
          link: `/claims/${claim.id}`,
        },
      });
    }
  }

  static async setStatusByStaff(
    actor: TrustActor,
    userId: string,
    status: TrustStatus,
    reason: string,
  ) {
    if (actor.role !== UserRole.ADMIN) throw error("Only administrators can change trust status", 403);
    if (!reason.trim()) throw error("Reason is required");

    return prisma.$transaction(async (tx) => {
      if (actor.id === userId) {
        throw error("Staff cannot review or resolve their own account", 403);
      }
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user) throw error("User not found", 404);
      const previousStatus = user.trustStatus;
      const previousScore = user.trustScore;
      const newScore =
        status === TrustStatus.FRAUD
          ? clampTrustScore(Math.min(previousScore, 20))
          : status === TrustStatus.GOOD
            ? clampTrustScore(Math.max(previousScore, 85))
            : previousScore;
      const updated = await tx.user.update({
        where: { id: userId },
        data: { trustStatus: status, trustScore: newScore, trustStatusUpdatedAt: new Date() },
        select: { id: true, trustStatus: true, trustScore: true },
      });
      if (previousStatus !== status || previousScore !== newScore) {
        await tx.userTrustHistory.create({
          data: {
            userId,
            previousStatus,
            newStatus: status,
            previousScore,
            newScore,
            reason: reason.trim(),
            changedBy: actor.id,
          },
        });
      }
      if (status === TrustStatus.FRAUD) {
        await this.cancelOpenClaimsForUser(tx, userId);
      }
      await AuditService.log({
        actorId: actor.id,
        action: "TRUST_STATUS_CHANGED",
        targetType: "USER",
        targetId: userId,
        description: reason.trim(),
        metadata: { previousStatus, newStatus: status, previousScore, newScore },
      }, tx);
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  static async resolveActivity(
    actor: TrustActor,
    activityId: string,
    decision: TrustActivityDecision,
    reason: string,
  ) {
    if (decision === "CONFIRM_FRAUD" && actor.role !== UserRole.ADMIN) {
      throw error("Only administrators can confirm fraud", 403);
    }
    if (actor.role !== UserRole.MODERATOR && actor.role !== UserRole.ADMIN) {
      throw error("Only staff can resolve suspicious activity", 403);
    }
    if (decision !== "start_review" && !reason.trim()) {
      throw error("Reason is required");
    }

    return prisma.$transaction(async (tx) => {
      const activity = await tx.suspiciousActivity.findUnique({ where: { id: activityId } });
      if (!activity) throw error("Suspicious activity not found", 404);
      if (activity.userId === actor.id) {
        throw error(
          "Staff cannot review or resolve activity about their own account",
          403,
        );
      }

      if (
        activity.status === SuspiciousActivityStatus.CLEARED ||
        activity.status === SuspiciousActivityStatus.DISMISSED ||
        activity.status === SuspiciousActivityStatus.CONFIRMED
      ) {
        throw error(
          `Cannot review suspicious activity with terminal status ${activity.status}`,
          400,
        );
      }

      if (activity.status === SuspiciousActivityStatus.ESCALATED) {
        if (actor.role !== UserRole.ADMIN) {
          throw error(
            "Only administrators can review or resolve an ESCALATED activity",
            403,
          );
        }
        if (
          decision !== "CONFIRM_FRAUD" &&
          decision !== "CLEAR" &&
          decision !== "clear"
        ) {
          throw error(
            `Invalid action ${decision} for an ESCALATED activity`,
            400,
          );
        }
      }

      if (
        activity.status === SuspiciousActivityStatus.UNDER_REVIEW &&
        decision === "start_review"
      ) {
        throw error(
          "Invalid action start_review for an activity already UNDER_REVIEW",
          400,
        );
      }

      const user = await tx.user.findUniqueOrThrow({
        where: { id: activity.userId },
      });
      if (
        (decision === "CLEAR" || decision === "clear") &&
        user.trustStatus === TrustStatus.FRAUD
      ) {
        throw error(
          "Fraud restrictions can only be reversed with an administrator trust status change",
          403,
        );
      }

      if (
        decision === "start_review" ||
        decision === "escalate" ||
        decision === "dismiss"
      ) {
        const status =
          decision === "start_review"
            ? SuspiciousActivityStatus.UNDER_REVIEW
            : decision === "escalate"
              ? SuspiciousActivityStatus.ESCALATED
              : SuspiciousActivityStatus.DISMISSED;
        const updated = await tx.suspiciousActivity.update({
          where: { id: activityId },
          data: {
            status,
            reviewedBy: actor.id,
            reviewNotes: reason.trim() || null,
          },
        });
        if (
          decision === "escalate" &&
          user.trustStatus !== TrustStatus.FRAUD &&
          user.trustStatus !== TrustStatus.POTENTIAL_FRAUD
        ) {
          await tx.user.update({
            where: { id: user.id },
            data: {
              trustStatus: TrustStatus.POTENTIAL_FRAUD,
              trustStatusUpdatedAt: new Date(),
            },
          });
          await tx.userTrustHistory.create({
            data: {
              userId: user.id,
              previousStatus: user.trustStatus,
              newStatus: TrustStatus.POTENTIAL_FRAUD,
              previousScore: user.trustScore,
              newScore: user.trustScore,
              reason: reason.trim(),
              changedBy: actor.id,
            },
          });
        }
        await AuditService.log({
          actorId: actor.id,
          action: "SUSPICIOUS_ACTIVITY_REVIEWED",
          targetType: "SUSPICIOUS_ACTIVITY",
          targetId: activityId,
          description: `${decision}: ${reason.trim() || "review started"}`,
          metadata: { action: decision },
        }, tx);
        return updated;
      }

      if (decision === "CLEAR" || decision === "clear") {
        const otherOpen = await tx.suspiciousActivity.count({
          where: {
            userId: activity.userId,
            id: { not: activityId },
            status: { in: [SuspiciousActivityStatus.OPEN, SuspiciousActivityStatus.UNDER_REVIEW, SuspiciousActivityStatus.ESCALATED] },
          },
        });
        const status = otherOpen === 0 ? TrustStatus.GOOD : TrustStatus.POTENTIAL_FRAUD;
        const newScore = status === TrustStatus.GOOD ? clampTrustScore(Math.max(user.trustScore, 85)) : user.trustScore;
        await tx.user.update({
          where: { id: activity.userId },
          data: { trustStatus: status, trustScore: newScore, trustStatusUpdatedAt: new Date() },
        });
        await tx.userTrustHistory.create({
          data: {
            userId: activity.userId,
            previousStatus: user.trustStatus,
            newStatus: status,
            previousScore: user.trustScore,
            newScore,
            reason,
            changedBy: actor.id,
          },
        });
        await tx.suspiciousActivity.update({
          where: { id: activityId },
          data: { status: SuspiciousActivityStatus.CLEARED, reviewedBy: actor.id, reviewNotes: reason },
        });
        await tx.notification.create({
          data: {
            userId: activity.userId,
            type: NotificationType.TRUST_REVIEW_RESOLVED,
            title: "Trust review completed",
            message: "A review of your account has been completed.",
          },
        });
      } else {
        const newScore = clampTrustScore(Math.min(user.trustScore, 20));
        await tx.user.update({
          where: { id: activity.userId },
          data: { trustStatus: TrustStatus.FRAUD, trustScore: newScore, trustStatusUpdatedAt: new Date() },
        });
        await tx.userTrustHistory.create({
          data: {
            userId: activity.userId,
            previousStatus: user.trustStatus,
            newStatus: TrustStatus.FRAUD,
            previousScore: user.trustScore,
            newScore,
            reason,
            changedBy: actor.id,
          },
        });
        await tx.suspiciousActivity.update({
          where: { id: activityId },
          data: { status: SuspiciousActivityStatus.CONFIRMED, reviewedBy: actor.id, reviewNotes: reason },
        });
        await this.cancelOpenClaimsForUser(tx, activity.userId);
      }

      await AuditService.log({
        actorId: actor.id,
        action: "TRUST_STATUS_CHANGED",
        targetType: "SUSPICIOUS_ACTIVITY",
        targetId: activityId,
        description: reason,
        metadata: { decision },
      }, tx);

      return { activityId, decision };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}
