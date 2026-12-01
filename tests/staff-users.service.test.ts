import { beforeEach, describe, expect, it, vi } from "vitest";
import { UserRole } from "@prisma/client";

const mocks = vi.hoisted(() => ({
  userFindMany: vi.fn(),
  userCount: vi.fn(),
  userFindUnique: vi.fn(),
  historyFindMany: vi.fn(),
  historyCount: vi.fn(),
  activityFindMany: vi.fn(),
  auditFindMany: vi.fn(),
  noteFindMany: vi.fn(),
}));

vi.mock("../src/prisma", () => ({
  prisma: {
    user: {
      findMany: mocks.userFindMany,
      count: mocks.userCount,
      findUnique: mocks.userFindUnique,
    },
    userTrustHistory: {
      findMany: mocks.historyFindMany,
      count: mocks.historyCount,
    },
    suspiciousActivity: { findMany: mocks.activityFindMany },
    auditLog: { findMany: mocks.auditFindMany },
    staffNote: { findMany: mocks.noteFindMany },
  },
}));

import { StaffService } from "../src/services/staff.service";

const user = {
  id: "target",
  name: "Target User",
  email: "target@example.test",
  role: UserRole.USER,
  accountStatus: "ACTIVE",
  trustStatus: "GOOD",
  trustScore: 90,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.userFindMany.mockResolvedValue([user]);
  mocks.userCount.mockResolvedValue(1);
  mocks.userFindUnique.mockResolvedValue({
    ...user,
    _count: { reports: 2, claimantClaims: 3, finderClaims: 4 },
  });
  mocks.historyFindMany.mockResolvedValue([]);
  mocks.historyCount.mockResolvedValue(0);
  mocks.activityFindMany.mockResolvedValue([]);
  mocks.auditFindMany.mockResolvedValue([]);
  mocks.noteFindMany.mockResolvedValue([]);
});

describe("staff user access", () => {
  it("masks list emails for moderators and shows full emails for admins", async () => {
    const moderatorResults = await StaffService.listUsers(
      {
        page: 1,
        pageSize: 25,
        sortBy: "createdAt",
        sortOrder: "desc",
      },
      UserRole.MODERATOR,
    );
    const adminResults = await StaffService.listUsers(
      {
        page: 1,
        pageSize: 25,
        sortBy: "createdAt",
        sortOrder: "desc",
      },
      UserRole.ADMIN,
    );

    expect(moderatorResults.users[0].email).toBe("t***@example.test");
    expect(adminResults.users[0].email).toBe("target@example.test");
  });

  it("returns counts and masks details for moderators", async () => {
    const details = await StaffService.getUser(
      "target",
      1,
      25,
      UserRole.MODERATOR,
    );

    expect(details.user).toMatchObject({
      email: "t***@example.test",
      reportCount: 2,
      claimCount: 7,
    });
    expect(details).toMatchObject({
      trustHistory: { total: 0 },
      activeActivities: [],
      recentAuditEntries: [],
      staffNotes: [],
    });
  });

  it("returns trust-state totals and only flagged users", async () => {
    const data = await StaffService.getTrustOverview(
      {
        page: 1,
        pageSize: 25,
        sortBy: "createdAt",
        sortOrder: "desc",
      },
      UserRole.MODERATOR,
    );

    expect(data.counts).toEqual({
      GOOD: 1,
      POTENTIAL_FRAUD: 1,
      FRAUD: 1,
    });
    expect(data.users[0].email).toBe("t***@example.test");
    expect(mocks.userFindMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          trustStatus: { in: ["POTENTIAL_FRAUD", "FRAUD"] },
        },
      }),
    );
  });
});
