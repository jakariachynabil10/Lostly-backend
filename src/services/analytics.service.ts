import {
  ClaimStatus,
  ReportType,
  SuspiciousActivityRisk,
} from "@prisma/client";
import { prisma } from "../prisma";

type AnalyticsRange = "30d" | "90d" | "365d";
type CountValue = bigint | number;

interface MonthlyReportRow {
  month: Date;
  type: ReportType;
  count: CountValue;
}

interface MonthlyRecoveryRow {
  month: Date;
  count: CountValue;
}

interface LocationRow {
  location: string;
  count: CountValue;
}

interface AverageCompletionRow {
  averageHours: number | null;
}

interface SuspiciousTrendRow {
  week: Date;
  risk: SuspiciousActivityRisk;
  count: CountValue;
}

interface AnalyticsData {
  range: AnalyticsRange;
  totals: { reports: number; claims: number; recoveries: number };
  reportsPerMonth: Array<{ month: string; lost: number; found: number }>;
  recoveriesPerMonth: Array<{ month: string; recoveries: number }>;
  topCategories: Array<{ name: string; count: number }>;
  topLocations: Array<{ location: string; count: number }>;
  claimStats: {
    byStatus: Array<{ status: ClaimStatus; count: number }>;
    approvalRate: number;
    averageHoursToCompletion: number;
  };
  trustStatusDistribution: Array<{ status: string; count: number }>;
  suspiciousActivityTrend: Array<{ week: string; risk: SuspiciousActivityRisk; count: number }>;
}

const cache = new Map<AnalyticsRange, { expiresAt: number; data: AnalyticsData }>();
const rangeDays: Record<AnalyticsRange, number> = {
  "30d": 30,
  "90d": 90,
  "365d": 365,
};

function monthKey(date: Date): string {
  return date.toISOString().slice(0, 7);
}

function getMonths(startDate: Date, now: Date): string[] {
  const month = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const months: string[] = [];
  while (month <= end) {
    months.push(monthKey(month));
    month.setUTCMonth(month.getUTCMonth() + 1);
  }
  return months;
}

export class AnalyticsService {
  static async get(range: AnalyticsRange) {
    const now = new Date();
    const cached = cache.get(range);
    if (cached && cached.expiresAt > now.getTime()) {
      return cached.data;
    }

    const startDate = new Date(now.getTime() - rangeDays[range] * 24 * 60 * 60 * 1000);
    const [
      reportRows,
      recoveryRows,
      categoryRows,
      locationRows,
      claimGroups,
      trustGroups,
      suspiciousRows,
      averageRows,
      totalReports,
      totalClaims,
      totalRecoveries,
    ] = await Promise.all([
      prisma.$queryRaw<MonthlyReportRow[]>`
        SELECT date_trunc('month', "createdAt") AS month, type, COUNT(*) AS count
        FROM "ItemReport"
        WHERE "createdAt" >= ${startDate}
        GROUP BY 1, 2
        ORDER BY 1
      `,
      prisma.$queryRaw<MonthlyRecoveryRow[]>`
        SELECT date_trunc('month', "completedAt") AS month, COUNT(*) AS count
        FROM "Claim"
        WHERE status = 'COMPLETED' AND "completedAt" >= ${startDate}
        GROUP BY 1
        ORDER BY 1
      `,
      prisma.$queryRaw<Array<{ name: string; count: CountValue }>>`
        SELECT c.name, COUNT(r.id) AS count
        FROM "ItemReport" r
        JOIN "Category" c ON c.id = r."categoryId"
        WHERE r."createdAt" >= ${startDate}
        GROUP BY c.name
        ORDER BY count DESC
        LIMIT 10
      `,
      prisma.$queryRaw<LocationRow[]>`
        SELECT LOWER(BTRIM(location)) AS location, COUNT(*) AS count
        FROM "ItemReport"
        WHERE "createdAt" >= ${startDate} AND BTRIM(location) <> ''
        GROUP BY LOWER(BTRIM(location))
        ORDER BY count DESC
        LIMIT 10
      `,
      prisma.claim.groupBy({
        by: ["status"],
        where: { createdAt: { gte: startDate } },
        _count: { _all: true },
      }),
      prisma.user.groupBy({
        by: ["trustStatus"],
        _count: { _all: true },
      }),
      prisma.$queryRaw<SuspiciousTrendRow[]>`
        SELECT date_trunc('week', "createdAt") AS week, "riskLevel" AS risk, COUNT(*) AS count
        FROM "SuspiciousActivity"
        WHERE "createdAt" >= ${startDate}
        GROUP BY 1, 2
        ORDER BY 1
      `,
      prisma.$queryRaw<AverageCompletionRow[]>`
        SELECT COALESCE(
          AVG(EXTRACT(EPOCH FROM ("completedAt" - "createdAt")) / 3600),
          0
        )::float AS "averageHours"
        FROM "Claim"
        WHERE status = 'COMPLETED' AND "completedAt" >= ${startDate}
      `,
      prisma.itemReport.count({ where: { createdAt: { gte: startDate } } }),
      prisma.claim.count({ where: { createdAt: { gte: startDate } } }),
      prisma.claim.count({
        where: { status: ClaimStatus.COMPLETED, completedAt: { gte: startDate } },
      }),
    ]);

    const reportsByMonth = new Map(
      getMonths(startDate, now).map((month) => [month, { month, lost: 0, found: 0 }]),
    );
    for (const row of reportRows) {
      const month = reportsByMonth.get(monthKey(row.month));
      if (month) {
        if (row.type === ReportType.LOST) month.lost = Number(row.count);
        else month.found = Number(row.count);
      }
    }

    const recoveriesByMonth = new Map(
      getMonths(startDate, now).map((month) => [month, { month, recoveries: 0 }]),
    );
    for (const row of recoveryRows) {
      const month = recoveriesByMonth.get(monthKey(row.month));
      if (month) month.recoveries = Number(row.count);
    }

    const claimCounts = claimGroups.map((group) => ({
      status: group.status,
      count: group._count._all,
    }));
    const decidedStatuses: ClaimStatus[] = [
        ClaimStatus.APPROVED,
        ClaimStatus.COMPLETED,
        ClaimStatus.REJECTED,
      ];
    const approvedStatuses: ClaimStatus[] = [
      ClaimStatus.APPROVED,
      ClaimStatus.COMPLETED,
    ];
    const decidedClaims = claimCounts
      .filter((entry) => decidedStatuses.includes(entry.status))
      .reduce((total, entry) => total + entry.count, 0);
    const approvedClaims = claimCounts
      .filter((entry) => approvedStatuses.includes(entry.status))
      .reduce((total, entry) => total + entry.count, 0);

    const data: AnalyticsData = {
      range,
      totals: {
        reports: totalReports,
        claims: totalClaims,
        recoveries: totalRecoveries,
      },
      reportsPerMonth: [...reportsByMonth.values()],
      recoveriesPerMonth: [...recoveriesByMonth.values()],
      topCategories: categoryRows.map((row) => ({
        name: row.name,
        count: Number(row.count),
      })),
      topLocations: locationRows.map((row) => ({
        location: row.location,
        count: Number(row.count),
      })),
      claimStats: {
        byStatus: claimCounts,
        approvalRate: decidedClaims === 0
          ? 0
          : Math.round((approvedClaims / decidedClaims) * 1000) / 10,
        averageHoursToCompletion: averageRows[0]?.averageHours ?? 0,
      },
      trustStatusDistribution: trustGroups.map((group) => ({
        status: group.trustStatus,
        count: group._count._all,
      })),
      suspiciousActivityTrend: suspiciousRows.map((row) => ({
        week: row.week.toISOString().slice(0, 10),
        risk: row.risk,
        count: Number(row.count),
      })),
    };

    cache.set(range, { expiresAt: now.getTime() + 60_000, data });
    return data;
  }
}
