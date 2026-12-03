import {
  ClaimStatus,
  NotificationType,
  Prisma,
  ReportStatus,
  SuspiciousActivityStatus,
  SuspiciousActivityType,
  UserRole,
} from "@prisma/client";
import { prisma } from "../prisma";
import { AppError } from "../middleware/error.middleware";
import { AuditService } from "./audit.service";
import { maskEmail } from "../utils/mask-email";

const activeStatuses: ClaimStatus[] = [
  ClaimStatus.PENDING,
  ClaimStatus.UNDER_REVIEW,
  ClaimStatus.APPROVED,
];

function getFlaggedClaimIds(evidence: Prisma.JsonValue): string[] {
  if (!evidence || typeof evidence !== "object" || Array.isArray(evidence)) {
    return [];
  }
  const claimIds = (evidence as Prisma.JsonObject).claimIds;
  return Array.isArray(claimIds)
    ? claimIds.filter((claimId): claimId is string => typeof claimId === "string")
    : [];
}

export class StaffClaimService {
  static async list(filters: {
    page: number;
    pageSize: number;
    search?: string;
    status?: ClaimStatus;
    flagged?: boolean;
    startDate?: Date;
    endDate?: Date;
    sortBy: "createdAt" | "updatedAt" | "status";
    sortOrder: "asc" | "desc";
  }, viewerRole: UserRole) {
    const flaggedRows = filters.flagged === undefined
      ? []
      : await prisma.suspiciousActivity.findMany({
          where: {
            type: SuspiciousActivityType.CLAIM_FLAGGED,
            status: {
              in: [
                SuspiciousActivityStatus.OPEN,
                SuspiciousActivityStatus.UNDER_REVIEW,
                SuspiciousActivityStatus.ESCALATED,
              ],
            },
          },
          select: { evidence: true },
        });
    const flaggedIds = [...new Set(flaggedRows.flatMap((row) => getFlaggedClaimIds(row.evidence)))];
    const where: Prisma.ClaimWhereInput = {
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.flagged === true ? { id: { in: flaggedIds } } : {}),
      ...(filters.flagged === false && flaggedIds.length > 0
        ? { id: { notIn: flaggedIds } }
        : {}),
      ...((filters.startDate || filters.endDate) ? {
        createdAt: {
          ...(filters.startDate ? { gte: filters.startDate } : {}),
          ...(filters.endDate ? { lte: filters.endDate } : {}),
        },
      } : {}),
      ...(filters.search ? {
        OR: [
          { claimant: { name: { contains: filters.search, mode: "insensitive" } } },
          { finder: { name: { contains: filters.search, mode: "insensitive" } } },
          { match: { lostReport: { itemName: { contains: filters.search, mode: "insensitive" } } } },
          { match: { foundReport: { itemName: { contains: filters.search, mode: "insensitive" } } } },
        ],
      } : {}),
    };
    const skip = (filters.page - 1) * filters.pageSize;
    const [claims, total] = await Promise.all([
      prisma.claim.findMany({
        where,
        select: {
          id: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          claimant: { select: { id: true, name: true, email: true, trustStatus: true } },
          finder: { select: { id: true, name: true, email: true, trustStatus: true } },
          match: {
            select: {
              id: true,
              similarityScore: true,
              status: true,
              lostReport: { select: { id: true, itemName: true, status: true } },
              foundReport: { select: { id: true, itemName: true, status: true } },
            },
          },
          _count: { select: { questions: true } },
        },
        orderBy: { [filters.sortBy]: filters.sortOrder },
        skip,
        take: filters.pageSize,
      }),
      prisma.claim.count({ where }),
    ]);
    return {
      claims: claims.map((claim) => ({
        ...claim,
        claimant: {
          ...claim.claimant,
          email: viewerRole === UserRole.ADMIN
            ? claim.claimant.email
            : maskEmail(claim.claimant.email),
        },
        finder: {
          ...claim.finder,
          email: viewerRole === UserRole.ADMIN
            ? claim.finder.email
            : maskEmail(claim.finder.email),
        },
        flagged: flaggedIds.includes(claim.id),
      })),
      total,
      page: filters.page,
      pageSize: filters.pageSize,
      totalPages: Math.ceil(total / filters.pageSize),
    };
  }

  static async getById(claimId: string, actorId: string, viewerRole: UserRole, ip?: string) {
    return prisma.$transaction(async (tx) => {
      const claim = await tx.claim.findUnique({
        where: { id: claimId },
        select: {
          id: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          reviewedAt: true,
          completedAt: true,
          claimant: {
            select: { id: true, name: true, email: true, trustStatus: true },
          },
          finder: {
            select: { id: true, name: true, email: true, trustStatus: true },
          },
          match: {
            include: {
              lostReport: { include: { category: true } },
              foundReport: { include: { category: true } },
            },
          },
          questions: {
            orderBy: { createdAt: "asc" },
            include: {
              answers: {
                orderBy: { createdAt: "asc" },
                select: {
                  id: true,
                  claimantId: true,
                  answer: true,
                  reviewStatus: true,
                  createdAt: true,
                },
              },
            },
          },
          _count: { select: { questions: true } },
        },
      });
      if (!claim) {
        const error: AppError = new Error("Claim not found");
        error.statusCode = 404;
        throw error;
      }

      const [history, staffNotes] = await Promise.all([
        tx.auditLog.findMany({
          where: { targetType: "CLAIM", targetId: claimId },
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            action: true,
            description: true,
            metadata: true,
            createdAt: true,
            actor: { select: { id: true, name: true } },
          },
        }),
        tx.staffNote.findMany({
          where: { targetType: "CLAIM", targetId: claimId },
          orderBy: { createdAt: "desc" },
          include: { author: { select: { id: true, name: true } } },
        }),
      ]);
      await AuditService.log({
        actorId,
        action: "STAFF_VIEWED_CLAIM_DETAIL",
        targetType: "CLAIM",
        targetId: claimId,
        description: "Staff viewed claim detail",
        metadata: {},
        ip,
      }, tx);

      return {
        ...claim,
        claimant: {
          ...claim.claimant,
          email: viewerRole === UserRole.ADMIN
            ? claim.claimant.email
            : maskEmail(claim.claimant.email),
        },
        finder: {
          ...claim.finder,
          email: viewerRole === UserRole.ADMIN
            ? claim.finder.email
            : maskEmail(claim.finder.email),
        },
        history,
        staffNotes,
      };
    });
  }

  static async forceCancel(
    actorId: string,
    claimId: string,
    reason: string,
    ip?: string,
  ) {
    return prisma.$transaction(async (tx) => {
      const claim = await tx.claim.findUnique({
        where: { id: claimId },
        select: {
          id: true,
          status: true,
          claimantId: true,
          finderId: true,
          match: {
            select: {
              lostReportId: true,
              foundReportId: true,
            },
          },
        },
      });
      if (!claim) {
        const error: AppError = new Error("Claim not found");
        error.statusCode = 404;
        throw error;
      }
      if (!activeStatuses.includes(claim.status)) {
        const error: AppError = new Error("Only an active claim can be cancelled");
        error.statusCode = 400;
        throw error;
      }

      const updated = await tx.claim.updateMany({
        where: { id: claimId, status: { in: activeStatuses } },
        data: { status: ClaimStatus.CANCELLED, reviewedAt: new Date() },
      });
      if (updated.count !== 1) {
        const error: AppError = new Error("Claim was modified, please refresh");
        error.statusCode = 409;
        throw error;
      }

      for (const reportId of [claim.match.lostReportId, claim.match.foundReportId]) {
        const otherActiveClaim = await tx.claim.findFirst({
          where: {
            id: { not: claimId },
            status: { in: activeStatuses },
            match: { OR: [{ lostReportId: reportId }, { foundReportId: reportId }] },
          },
          select: { id: true },
        });
        if (!otherActiveClaim) {
          await tx.itemReport.updateMany({
            where: { id: reportId, status: ReportStatus.CLAIM_PENDING },
            data: { status: ReportStatus.MATCH_FOUND },
          });
        }
      }

      await AuditService.log({
        actorId,
        action: "STAFF_FORCE_CANCEL_CLAIM",
        targetType: "CLAIM",
        targetId: claimId,
        description: "Staff cancelled claim",
        metadata: { reason },
        ip,
      }, tx);
      await tx.staffNote.create({
        data: { authorId: actorId, targetType: "CLAIM", targetId: claimId, body: reason },
      });
      for (const userId of new Set([claim.claimantId, claim.finderId])) {
        await tx.notification.create({
          data: {
            userId,
            type: NotificationType.CLAIM_CANCELLED,
            title: "Claim cancelled",
            message: "This claim was cancelled by the platform.",
            link: `/claims/${claimId}`,
          },
        });
      }
      return { id: claimId, status: ClaimStatus.CANCELLED };
    });
  }
}
