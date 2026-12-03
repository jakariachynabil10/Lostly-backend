import {
  MatchStatus,
  NotificationType,
  Prisma,
  ReportStatus,
  ReportType,
  UserRole,
} from "@prisma/client";
import { prisma } from "../prisma";
import { AppError } from "../middleware/error.middleware";
import { AuditService } from "./audit.service";
import { maskEmail } from "../utils/mask-email";
import { calculateReportSimilarity } from "../utils/similarity";
import { SettingsService } from "./settings.service";

const nonMatchableReportStatuses: ReportStatus[] = [
  ReportStatus.REJECTED,
  ReportStatus.RESOLVED,
  ReportStatus.CLOSED,
];

export class StaffMatchService {
  static async list(filters: {
    page: number;
    pageSize: number;
    search?: string;
    minScore?: number;
    maxScore?: number;
    status?: MatchStatus;
    sortBy: "similarityScore" | "createdAt" | "status";
    sortOrder: "asc" | "desc";
  }, viewerRole: UserRole) {
    const where: Prisma.MatchWhereInput = {
      ...(filters.status ? { status: filters.status } : {}),
      ...((filters.minScore !== undefined || filters.maxScore !== undefined) ? {
        similarityScore: {
          ...(filters.minScore !== undefined ? { gte: filters.minScore } : {}),
          ...(filters.maxScore !== undefined ? { lte: filters.maxScore } : {}),
        },
      } : {}),
      ...(filters.search ? {
        OR: [
          { lostReport: { itemName: { contains: filters.search, mode: "insensitive" } } },
          { foundReport: { itemName: { contains: filters.search, mode: "insensitive" } } },
          { lostReport: { user: { name: { contains: filters.search, mode: "insensitive" } } } },
          { foundReport: { user: { name: { contains: filters.search, mode: "insensitive" } } } },
        ],
      } : {}),
    };
    const skip = (filters.page - 1) * filters.pageSize;
    const [matches, total] = await Promise.all([
      prisma.match.findMany({
        where,
        include: {
          lostReport: {
            include: { category: true, user: { select: { id: true, name: true, email: true } } },
          },
          foundReport: {
            include: { category: true, user: { select: { id: true, name: true, email: true } } },
          },
        },
        orderBy: { [filters.sortBy]: filters.sortOrder },
        skip,
        take: filters.pageSize,
      }),
      prisma.match.count({ where }),
    ]);
    return {
      matches: matches.map((match) => ({
        ...match,
        lostReport: {
          ...match.lostReport,
          user: {
            ...match.lostReport.user,
            email: viewerRole === UserRole.ADMIN
              ? match.lostReport.user.email
              : maskEmail(match.lostReport.user.email),
          },
        },
        foundReport: {
          ...match.foundReport,
          user: {
            ...match.foundReport.user,
            email: viewerRole === UserRole.ADMIN
              ? match.foundReport.user.email
              : maskEmail(match.foundReport.user.email),
          },
        },
      })),
      total,
      page: filters.page,
      pageSize: filters.pageSize,
      totalPages: Math.ceil(total / filters.pageSize),
    };
  }

  static async update(
    actorId: string,
    matchId: string,
    input: { action: "dismiss" | "restore"; reason: string },
    ip?: string,
  ) {
    return prisma.$transaction(async (tx) => {
      const match = await tx.match.findUnique({
        where: { id: matchId },
        select: {
          id: true,
          status: true,
          lostReport: { select: { userId: true } },
          foundReport: { select: { userId: true } },
        },
      });
      if (!match) {
        const error: AppError = new Error("Match not found");
        error.statusCode = 404;
        throw error;
      }

      const status = input.action === "dismiss"
        ? MatchStatus.DISMISSED
        : MatchStatus.ACTIVE;
      const updated = await tx.match.update({
        where: { id: matchId },
        data: { status },
      });
      await AuditService.log({
        actorId,
        action: `ADMIN_MATCH_${input.action.toUpperCase()}`,
        targetType: "MATCH",
        targetId: matchId,
        description: `Administrator ${input.action} match`,
        metadata: { reason: input.reason, previousStatus: match.status, status },
        ip,
      }, tx);

      for (const userId of new Set([
        match.lostReport.userId,
        match.foundReport.userId,
      ])) {
        await tx.notification.create({
          data: {
            userId,
            type: NotificationType.STAFF_REVIEW_NEEDED,
            title: "Match status updated",
            message: "A potential match was updated by the platform.",
            link: "/my-matches",
          },
        });
      }
      return updated;
    });
  }

  static async recompute(
    actorId: string,
    reportId: string,
    reason: string,
    ip?: string,
  ) {
    const settings = await SettingsService.getSettings();
    return prisma.$transaction(async (tx) => {
      const report = await tx.itemReport.findUnique({
        where: { id: reportId },
        include: { category: true },
      });
      if (!report || nonMatchableReportStatuses.includes(report.status)) {
        const error: AppError = new Error("This report cannot be rematched");
        error.statusCode = report ? 400 : 404;
        throw error;
      }

      const oppositeType =
        report.type === ReportType.LOST ? ReportType.FOUND : ReportType.LOST;
      const candidates = await tx.itemReport.findMany({
        where: {
          type: oppositeType,
          status: { in: [ReportStatus.ACTIVE, ReportStatus.MATCH_FOUND] },
        },
        include: { category: true },
      });
      let matchesCount = 0;
      for (const candidate of candidates) {
        const lostReport = report.type === ReportType.LOST ? report : candidate;
        const foundReport = report.type === ReportType.FOUND ? report : candidate;
        const result = calculateReportSimilarity(
          {
            itemName: lostReport.itemName,
            categoryId: lostReport.categoryId,
            categoryName: lostReport.category.name,
            brand: lostReport.brand,
            color: lostReport.color,
            description: lostReport.description,
            identifyingFeatures: lostReport.identifyingFeatures,
            location: lostReport.location,
            date: lostReport.date,
            imageUrl: lostReport.imageUrl,
          },
          {
            itemName: foundReport.itemName,
            categoryId: foundReport.categoryId,
            categoryName: foundReport.category.name,
            brand: foundReport.brand,
            color: foundReport.color,
            description: foundReport.description,
            identifyingFeatures: foundReport.identifyingFeatures,
            location: foundReport.location,
            date: foundReport.date,
            imageUrl: foundReport.imageUrl,
          },
        );
        if (result.similarityScore < settings.MIN_MATCH_SCORE_TO_STORE) continue;

        const matchingFactors: Prisma.InputJsonArray =
          result.matchingFactors.map((factor): Prisma.InputJsonObject => ({
            factor: factor.factor,
            weight: factor.weight,
            score: factor.score,
            earned: factor.earned,
            matched: factor.matched,
            details: factor.details,
          }));
        const existing = await tx.match.findUnique({
          where: {
            lostReportId_foundReportId: {
              lostReportId: lostReport.id,
              foundReportId: foundReport.id,
            },
          },
          select: { id: true },
        });
        const saved = await tx.match.upsert({
          where: {
            lostReportId_foundReportId: {
              lostReportId: lostReport.id,
              foundReportId: foundReport.id,
            },
          },
          update: {
            similarityScore: result.similarityScore,
            matchingFactors,
          },
          create: {
            lostReportId: lostReport.id,
            foundReportId: foundReport.id,
            similarityScore: result.similarityScore,
            matchingFactors,
          },
        });
        if (!existing) {
          await AuditService.log({
            actorId,
            action: "MATCH_CREATED",
            targetType: "MATCH",
            targetId: saved.id,
            description: "Match created during administrator recompute",
            metadata: {
              lostReportId: lostReport.id,
              foundReportId: foundReport.id,
            },
            ip,
          }, tx);
        }
        if (lostReport.status === ReportStatus.ACTIVE) {
          await tx.itemReport.update({
            where: { id: lostReport.id },
            data: { status: ReportStatus.MATCH_FOUND },
          });
        }
        if (foundReport.status === ReportStatus.ACTIVE) {
          await tx.itemReport.update({
            where: { id: foundReport.id },
            data: { status: ReportStatus.MATCH_FOUND },
          });
        }
        matchesCount += 1;
      }

      await AuditService.log({
        actorId,
        action: "ADMIN_REPORT_MATCHES_RECOMPUTED",
        targetType: "REPORT",
        targetId: report.id,
        description: "Administrator recomputed report matches",
        metadata: {
          reason,
          reportType: report.type,
          matchedPairs: matchesCount,
        },
        ip,
      }, tx);
      return { reportId: report.id, matchesCount };
    });
  }
}
