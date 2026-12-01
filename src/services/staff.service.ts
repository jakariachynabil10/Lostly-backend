import {
  AccountStatus,
  ClaimStatus,
  MatchStatus,
  ReportType,
  SuspiciousActivityRisk,
  SuspiciousActivityStatus,
  SuspiciousActivityType,
  TrustStatus,
  UserRole,
  Prisma,
} from "@prisma/client";
import { prisma } from "../prisma";
import { AppError } from "../middleware/error.middleware";
import { getPagination, getTotalPages } from "../utils/pagination";
import { maskEmail } from "../utils/mask-email";

const activeActivityStatuses = [
  SuspiciousActivityStatus.OPEN,
  SuspiciousActivityStatus.UNDER_REVIEW,
  SuspiciousActivityStatus.ESCALATED,
];

export class StaffService {
  static async getOverview() {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [
      openActivities,
      highRiskActivities,
      flaggedClaims,
      reportsLast24h,
      pendingClaims,
    ] = await Promise.all([
      prisma.suspiciousActivity.count({
        where: { status: { in: activeActivityStatuses } },
      }),
      prisma.suspiciousActivity.count({
        where: {
          riskLevel: SuspiciousActivityRisk.HIGH,
          status: { in: activeActivityStatuses },
        },
      }),
      prisma.suspiciousActivity.count({
        where: {
          type: SuspiciousActivityType.CLAIM_FLAGGED,
          status: { in: activeActivityStatuses },
        },
      }),
      prisma.itemReport.count({ where: { createdAt: { gte: since } } }),
      prisma.claim.count({ where: { status: ClaimStatus.PENDING } }),
    ]);

    return {
      openActivities,
      highRiskActivities,
      flaggedClaims,
      reportsLast24h,
      pendingClaims,
    };
  }

  static async getAdminStats() {
    const [
      totalUsers,
      activeUsers,
      lostReports,
      foundReports,
      possibleMatches,
      pendingClaims,
      successfulRecoveries,
      potentialFraudUsers,
      confirmedFraudUsers,
      openSuspiciousActivities,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { accountStatus: AccountStatus.ACTIVE } }),
      prisma.itemReport.count({ where: { type: ReportType.LOST } }),
      prisma.itemReport.count({ where: { type: ReportType.FOUND } }),
      prisma.match.count({ where: { status: MatchStatus.ACTIVE } }),
      prisma.claim.count({ where: { status: ClaimStatus.PENDING } }),
      prisma.claim.count({ where: { status: ClaimStatus.COMPLETED } }),
      prisma.user.count({ where: { trustStatus: TrustStatus.POTENTIAL_FRAUD } }),
      prisma.user.count({ where: { trustStatus: TrustStatus.FRAUD } }),
      prisma.suspiciousActivity.count({
        where: { status: { in: activeActivityStatuses } },
      }),
    ]);

    return {
      totalUsers,
      activeUsers,
      lostReports,
      foundReports,
      possibleMatches,
      pendingClaims,
      successfulRecoveries,
      potentialFraudUsers,
      confirmedFraudUsers,
      openSuspiciousActivities,
    };
  }

  static async listUsers(
    filters: {
      search?: string;
      role?: UserRole;
      accountStatus?: AccountStatus;
      trustStatus?: TrustStatus;
      page: number;
      pageSize: number;
      sortBy: "name" | "email" | "createdAt" | "trustScore";
      sortOrder: "asc" | "desc";
    },
    viewerRole: UserRole,
  ) {
    const pagination = getPagination(filters);
    const where: Prisma.UserWhereInput = {
      ...(filters.role ? { role: filters.role } : {}),
      ...(filters.accountStatus ? { accountStatus: filters.accountStatus } : {}),
      ...(filters.trustStatus ? { trustStatus: filters.trustStatus } : {}),
      ...(filters.search
        ? {
            OR: [
              { name: { contains: filters.search, mode: "insensitive" } },
              { email: { contains: filters.search, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          accountStatus: true,
          trustStatus: true,
          trustScore: true,
          createdAt: true,
        },
        orderBy: { [filters.sortBy]: filters.sortOrder },
        skip: pagination.skip,
        take: pagination.take,
      }),
      prisma.user.count({ where }),
    ]);

    return {
      users: users.map((user) => ({
        ...user,
        email: viewerRole === UserRole.ADMIN ? user.email : maskEmail(user.email),
      })),
      total,
      page: pagination.page,
      pageSize: pagination.pageSize,
      totalPages: getTotalPages(total, pagination.pageSize),
    };
  }

  static async getUser(
    userId: string,
    page: number,
    pageSize: number,
    viewerRole: UserRole,
  ) {
    const target = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        accountStatus: true,
        trustStatus: true,
        trustScore: true,
        createdAt: true,
        _count: {
          select: {
            reports: true,
            claimantClaims: true,
            finderClaims: true,
          },
        },
      },
    });
    if (!target) {
      const error: AppError = new Error("User not found");
      error.statusCode = 404;
      throw error;
    }

    const pagination = getPagination({ page, pageSize });
    const activeStatuses = [
      SuspiciousActivityStatus.OPEN,
      SuspiciousActivityStatus.UNDER_REVIEW,
      SuspiciousActivityStatus.ESCALATED,
    ];
    const [history, historyTotal, activities, auditEntries, notes] =
      await Promise.all([
        prisma.userTrustHistory.findMany({
          where: { userId },
          orderBy: { createdAt: "desc" },
          skip: pagination.skip,
          take: pagination.take,
        }),
        prisma.userTrustHistory.count({ where: { userId } }),
        prisma.suspiciousActivity.findMany({
          where: { userId, status: { in: activeStatuses } },
          orderBy: { createdAt: "desc" },
          take: 25,
          select: {
            id: true,
            type: true,
            riskLevel: true,
            status: true,
            description: true,
            createdAt: true,
          },
        }),
        prisma.auditLog.findMany({
          where: { targetType: "USER", targetId: userId },
          orderBy: { createdAt: "desc" },
          take: 25,
          select: {
            id: true,
            action: true,
            description: true,
            metadata: true,
            createdAt: true,
            actor: { select: { id: true, name: true } },
          },
        }),
        prisma.staffNote.findMany({
          where: { targetType: "USER", targetId: userId },
          orderBy: { createdAt: "desc" },
          take: 50,
          include: { author: { select: { id: true, name: true } } },
        }),
      ]);
    const { _count, ...user } = target;

    return {
      user: {
        ...user,
        email:
          viewerRole === UserRole.ADMIN ? target.email : maskEmail(target.email),
        reportCount: _count.reports,
        claimCount: _count.claimantClaims + _count.finderClaims,
      },
      trustHistory: {
        items: history,
        total: historyTotal,
        page: pagination.page,
        pageSize: pagination.pageSize,
        totalPages: getTotalPages(historyTotal, pagination.pageSize),
      },
      activeActivities: activities,
      recentAuditEntries: auditEntries,
      staffNotes: notes,
    };
  }

  static async getTrustOverview(
    filters: {
      search?: string;
      trustStatus?: "POTENTIAL_FRAUD" | "FRAUD";
      page: number;
      pageSize: number;
      sortBy: "name" | "email" | "createdAt" | "trustScore";
      sortOrder: "asc" | "desc";
    },
    viewerRole: UserRole,
  ) {
    const pagination = getPagination(filters);
    const where: Prisma.UserWhereInput = {
      trustStatus: filters.trustStatus
        ? filters.trustStatus
        : { in: [TrustStatus.POTENTIAL_FRAUD, TrustStatus.FRAUD] },
      ...(filters.search
        ? {
            OR: [
              { name: { contains: filters.search, mode: "insensitive" } },
              { email: { contains: filters.search, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    const [good, potentialFraud, fraud, users, total] = await Promise.all([
      prisma.user.count({ where: { trustStatus: TrustStatus.GOOD } }),
      prisma.user.count({ where: { trustStatus: TrustStatus.POTENTIAL_FRAUD } }),
      prisma.user.count({ where: { trustStatus: TrustStatus.FRAUD } }),
      prisma.user.findMany({
        where,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          accountStatus: true,
          trustStatus: true,
          trustScore: true,
          createdAt: true,
        },
        orderBy: { [filters.sortBy]: filters.sortOrder },
        skip: pagination.skip,
        take: pagination.take,
      }),
      prisma.user.count({ where }),
    ]);
    return {
      counts: {
        GOOD: good,
        POTENTIAL_FRAUD: potentialFraud,
        FRAUD: fraud,
      },
      users: users.map((user) => ({
        ...user,
        email: viewerRole === UserRole.ADMIN ? user.email : maskEmail(user.email),
      })),
      total,
      page: pagination.page,
      pageSize: pagination.pageSize,
      totalPages: getTotalPages(total, pagination.pageSize),
    };
  }
}
