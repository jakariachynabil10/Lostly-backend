import { beforeEach, describe, expect, it, vi } from "vitest";

const { count } = vi.hoisted(() => ({ count: vi.fn() }));

vi.mock("../src/prisma", () => ({
  prisma: {
    suspiciousActivity: { count },
    itemReport: { count },
    claim: { count },
    user: { count },
    match: { count },
  },
}));

import { StaffService } from "../src/services/staff.service";

beforeEach(() => {
  vi.clearAllMocks();
  count.mockResolvedValue(1);
});

describe("staff dashboards", () => {
  it("returns all requested staff overview counts", async () => {
    await expect(StaffService.getOverview()).resolves.toEqual({
      openActivities: 1,
      highRiskActivities: 1,
      flaggedClaims: 1,
      reportsLast24h: 1,
      pendingClaims: 1,
    });
    expect(count).toHaveBeenCalledTimes(5);
  });

  it("returns all requested admin dashboard counts", async () => {
    await expect(StaffService.getAdminStats()).resolves.toEqual({
      totalUsers: 1,
      activeUsers: 1,
      lostReports: 1,
      foundReports: 1,
      possibleMatches: 1,
      pendingClaims: 1,
      successfulRecoveries: 1,
      potentialFraudUsers: 1,
      confirmedFraudUsers: 1,
      openSuspiciousActivities: 1,
    });
    expect(count).toHaveBeenCalledTimes(10);
  });
});
