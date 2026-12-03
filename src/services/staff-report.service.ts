import {
  ClaimStatus,
  MatchStatus,
  NotificationType,
  Prisma,
  ReportStatus,
  UserRole,
} from "@prisma/client";
import { prisma } from "../prisma";
import { AppError } from "../middleware/error.middleware";
import { AuditService } from "./audit.service";
import { TrustService } from "./trust.service";
import { MatchingService } from "./matching.service";
import { SettingsService } from "./settings.service";
import { maskEmail } from "../utils/mask-email";

const openClaimStatuses = [
  ClaimStatus.PENDING,
  ClaimStatus.UNDER_REVIEW,
  ClaimStatus.APPROVED,
];

export class StaffReportService {
  static async list(filters: {
    page: number;
    pageSize: number;
    search?: string;
    type?: "LOST" | "FOUND";
    categoryId?: string;
    status?: ReportStatus;
    startDate?: Date;
    endDate?: Date;
    sortBy: "createdAt" | "itemName" | "date" | "status";
    sortOrder: "asc" | "desc";
  }, viewerRole: UserRole) {
    const where: Prisma.ItemReportWhereInput = {
      ...(filters.type ? { type: filters.type } : {}),
      ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...((filters.startDate || filters.endDate) ? {
        date: {
          ...(filters.startDate ? { gte: filters.startDate } : {}),
          ...(filters.endDate ? { lte: filters.endDate } : {}),
        },
      } : {}),
      ...(filters.search ? {
        OR: [
          { itemName: { contains: filters.search, mode: "insensitive" } },
          { brand: { contains: filters.search, mode: "insensitive" } },
          { description: { contains: filters.search, mode: "insensitive" } },
          { location: { contains: filters.search, mode: "insensitive" } },
          { category: { name: { contains: filters.search, mode: "insensitive" } } },
          { user: { name: { contains: filters.search, mode: "insensitive" } } },
          { user: { email: { contains: filters.search, mode: "insensitive" } } },
        ],
      } : {}),
    };
    const skip = (filters.page - 1) * filters.pageSize;
    const [reports, total] = await Promise.all([
      prisma.itemReport.findMany({
        where,
        include: {
          category: { select: { id: true, name: true } },
          user: { select: { id: true, name: true, email: true } },
        },
        orderBy: { [filters.sortBy]: filters.sortOrder },
        skip,
        take: filters.pageSize,
      }),
      prisma.itemReport.count({ where }),
    ]);
    return {
      reports: reports.map((report) => ({
        ...report,
        user: {
          ...report.user,
          email: viewerRole === UserRole.ADMIN
            ? report.user.email
            : maskEmail(report.user.email),
        },
      })),
      total,
      page: filters.page,
      pageSize: filters.pageSize,
      totalPages: Math.ceil(total / filters.pageSize),
    };
  }

  static async getById(id: string, viewerRole: UserRole) {
    const report = await prisma.itemReport.findUnique({
      where: { id },
      include: {
        category: true,
        user: { select: { id: true, name: true, email: true } },
        lostMatches: {
          include: {
            foundReport: { select: { id: true, itemName: true, status: true } },
          },
        },
        foundMatches: {
          include: {
            lostReport: { select: { id: true, itemName: true, status: true } },
          },
        },
      },
    });
    if (!report) {
      const error: AppError = new Error("Report not found");
      error.statusCode = 404;
      throw error;
    }
    return {
      ...report,
      user: {
        ...report.user,
        email: viewerRole === UserRole.ADMIN
          ? report.user.email
          : maskEmail(report.user.email),
      },
    };
  }

  static async update(
    actorId: string,
    actorRole: UserRole,
    reportId: string,
    input: { action: "reject" | "remove" | "restore" | "close" | "resolve"; reason: string; markFalseReport?: boolean },
    ip?: string,
  ) {
    if (input.markFalseReport && actorRole !== UserRole.ADMIN) {
      const error: AppError = new Error("Only administrators can mark a false report");
      error.statusCode = 403;
      throw error;
    }

    const result = await prisma.$transaction(async (tx) => {
      const report = await tx.itemReport.findUnique({
        where: { id: reportId },
        select: { id: true, userId: true, status: true },
      });
      if (!report) {
        const error: AppError = new Error("Report not found");
        error.statusCode = 404;
        throw error;
      }

      const status = input.action === "reject" || input.action === "remove"
        ? ReportStatus.REJECTED
        : input.action === "restore"
          ? ReportStatus.ACTIVE
          : input.action === "resolve"
            ? ReportStatus.RESOLVED
            : ReportStatus.CLOSED;
      const updated = await tx.itemReport.update({
        where: { id: reportId },
        data: { status },
      });

      let affectedUserIds = new Set<string>();
      if (input.action === "reject" || input.action === "remove") {
        const claims = await tx.claim.findMany({
          where: {
            status: { in: openClaimStatuses },
            match: { OR: [{ lostReportId: reportId }, { foundReportId: reportId }] },
          },
          select: { id: true, claimantId: true, finderId: true },
        });
        affectedUserIds = new Set(
          claims.flatMap((claim) => [claim.claimantId, claim.finderId]),
        );
        await tx.claim.updateMany({
          where: { id: { in: claims.map((claim) => claim.id) } },
          data: { status: ClaimStatus.CANCELLED, reviewedAt: new Date() },
        });
        await tx.match.updateMany({
          where: {
            status: MatchStatus.ACTIVE,
            OR: [{ lostReportId: reportId }, { foundReportId: reportId }],
          },
          data: { status: MatchStatus.DISMISSED },
        });
      } else if (input.action === "resolve") {
        const claims = await tx.claim.findMany({
          where: {
            status: { in: openClaimStatuses },
            match: { OR: [{ lostReportId: reportId }, { foundReportId: reportId }] },
          },
          select: { id: true, claimantId: true, finderId: true },
        });
        affectedUserIds = new Set(
          claims.flatMap((claim) => [claim.claimantId, claim.finderId]),
        );
        await tx.claim.updateMany({
          where: { id: { in: claims.map((claim) => claim.id) } },
          data: { status: ClaimStatus.CANCELLED, reviewedAt: new Date() },
        });
      }

      await AuditService.log({
        actorId,
        action: `STAFF_REPORT_${input.action.toUpperCase()}`,
        targetType: "REPORT",
        targetId: reportId,
        description: `Staff ${input.action} report`,
        metadata: { reason: input.reason, markFalseReport: input.markFalseReport ?? false },
        ip,
      }, tx);
      await tx.staffNote.create({
        data: {
          authorId: actorId,
          targetType: "REPORT",
          targetId: reportId,
          body: input.reason,
        },
      });

      const ownerMessage = input.action === "reject" || input.action === "remove"
        ? `Your report was removed by the platform. Reason: ${input.reason}`
        : `Your report status was updated to ${status.toLowerCase().replace("_", " ")}.`;
      await tx.notification.create({
        data: {
          userId: report.userId,
          type: NotificationType.STAFF_REVIEW_NEEDED,
          title: "Report status updated",
          message: ownerMessage,
          link: `/my-reports`,
        },
      });
      for (const userId of affectedUserIds) {
        if (userId === report.userId) continue;
        await tx.notification.create({
          data: {
            userId,
            type: NotificationType.CLAIM_CANCELLED,
            title: "Claim cancelled",
            message: "A claim was cancelled by the platform.",
            link: "/my-claims",
          },
        });
      }
      return { report: updated, ownerId: report.userId };
    });

    if (input.markFalseReport) {
      await TrustService.applyEvent(result.ownerId, "STAFF_CONFIRMED_FALSE_REPORT", {
        reportId,
      });
    }
    if (input.action === "restore") {
      const settings = await SettingsService.getSettings();
      await MatchingService.runMatchingForReport(
        reportId,
        settings.MIN_MATCH_SCORE_TO_STORE,
      );
    }
    return result.report;
  }
}
