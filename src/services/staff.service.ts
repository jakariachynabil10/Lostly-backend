import {
  AccountStatus,
  ClaimStatus,
  MatchStatus,
  ReportType,
  SuspiciousActivityRisk,
  SuspiciousActivityStatus,
  SuspiciousActivityType,
  TrustStatus,
} from "@prisma/client";
import { prisma } from "../prisma";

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
}
