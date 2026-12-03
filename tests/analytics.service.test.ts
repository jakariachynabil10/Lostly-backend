import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ClaimStatus,
  ReportType,
  SuspiciousActivityRisk,
  TrustStatus,
} from "@prisma/client";

const mocks = vi.hoisted(() => ({
  prisma: {
    $queryRaw: vi.fn(),
    itemReport: { count: vi.fn() },
    claim: { groupBy: vi.fn(), count: vi.fn() },
    user: { groupBy: vi.fn() },
  },
}));

vi.mock("../src/prisma", () => ({ prisma: mocks.prisma }));

import { AnalyticsService } from "../src/services/analytics.service";
import { analyticsQuerySchema } from "../src/validators/analytics.validator";

beforeEach(() => {
  vi.clearAllMocks();
  const month = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  mocks.prisma.$queryRaw
    .mockResolvedValueOnce([
      { month, type: ReportType.LOST, count: 2n },
      { month, type: ReportType.FOUND, count: 1n },
    ])
    .mockResolvedValueOnce([{ month, count: 1n }])
    .mockResolvedValueOnce([{ name: "Wallets", count: 3n }])
    .mockResolvedValueOnce([{ location: "central park", count: 2n }])
    .mockResolvedValueOnce([
      { week: month, risk: SuspiciousActivityRisk.HIGH, count: 2n },
    ])
    .mockResolvedValueOnce([{ averageHours: 4.5 }]);
  mocks.prisma.claim.groupBy.mockResolvedValue([
    { status: ClaimStatus.COMPLETED, _count: { _all: 2 } },
    { status: ClaimStatus.REJECTED, _count: { _all: 1 } },
    { status: ClaimStatus.PENDING, _count: { _all: 1 } },
  ]);
  mocks.prisma.user.groupBy.mockResolvedValue([
    { trustStatus: TrustStatus.GOOD, _count: { _all: 4 } },
  ]);
  mocks.prisma.itemReport.count.mockResolvedValue(3);
  mocks.prisma.claim.count
    .mockResolvedValueOnce(4)
    .mockResolvedValueOnce(1);
});

describe("admin analytics", () => {
  it("accepts only supported ranges", () => {
    expect(analyticsQuerySchema.safeParse({ range: "30d" }).success).toBe(true);
    expect(analyticsQuerySchema.safeParse({ range: "7d" }).success).toBe(false);
  });

  it("aggregates range metrics and caches results for 60 seconds", async () => {
    const first = await AnalyticsService.get("90d");
    const second = await AnalyticsService.get("90d");

    expect(first.totals).toEqual({ reports: 3, claims: 4, recoveries: 1 });
    expect(first.reportsPerMonth.some((row) => row.lost === 2 && row.found === 1)).toBe(true);
    expect(first.recoveriesPerMonth.some((row) => row.recoveries === 1)).toBe(true);
    expect(first.topCategories).toEqual([{ name: "Wallets", count: 3 }]);
    expect(first.topLocations).toEqual([{ location: "central park", count: 2 }]);
    expect(first.claimStats).toMatchObject({
      approvalRate: 66.7,
      averageHoursToCompletion: 4.5,
    });
    expect(first.suspiciousActivityTrend).toHaveLength(1);
    expect(second).toBe(first);
    expect(mocks.prisma.$queryRaw).toHaveBeenCalledTimes(6);
  });
});
