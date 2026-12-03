import { beforeEach, describe, expect, it, vi } from "vitest";
import { MatchStatus, ReportStatus, UserRole } from "@prisma/client";

const mocks = vi.hoisted(() => {
  const tx = {
    match: { findUnique: vi.fn(), update: vi.fn(), upsert: vi.fn() },
    itemReport: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    auditLog: { create: vi.fn() },
    notification: { create: vi.fn() },
  };
  return {
    tx,
    prisma: {
      match: { findMany: vi.fn(), count: vi.fn() },
      systemSetting: { findMany: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn(),
    },
    calculateSimilarity: vi.fn(),
    committed: false,
  };
});

vi.mock("../src/prisma", () => ({ prisma: mocks.prisma }));
vi.mock("../src/utils/similarity", () => ({
  calculateReportSimilarity: mocks.calculateSimilarity,
}));

import { StaffMatchService } from "../src/services/staff-match.service";
import {
  adminMatchActionSchema,
  recomputeMatchesSchema,
  staffMatchListSchema,
} from "../src/validators/staff-match.validator";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.committed = false;
  mocks.prisma.$transaction.mockImplementation(
    async (operation: (transaction: typeof mocks.tx) => Promise<unknown>) => {
      const result = await operation(mocks.tx);
      mocks.committed = true;
      return result;
    },
  );
  mocks.tx.match.findUnique.mockResolvedValue({
    id: "match-1",
    status: MatchStatus.ACTIVE,
    lostReport: { userId: "owner-1" },
    foundReport: { userId: "finder-1" },
  });
  mocks.tx.match.update.mockResolvedValue({
    id: "match-1",
    status: MatchStatus.DISMISSED,
  });
  mocks.tx.match.upsert.mockResolvedValue({ id: "match-1" });
  mocks.tx.itemReport.findUnique.mockResolvedValue({
    id: "report-1",
    status: ReportStatus.ACTIVE,
    type: "LOST",
    itemName: "Lost bag",
    categoryId: "category-1",
    category: { name: "Bags" },
    brand: null,
    color: "blue",
    description: "Blue bag",
    identifyingFeatures: null,
    location: "Park",
    date: new Date("2026-01-01"),
    imageUrl: null,
  });
  mocks.tx.itemReport.findMany.mockResolvedValue([{
    id: "report-2",
    status: ReportStatus.ACTIVE,
    type: "FOUND",
    itemName: "Blue bag",
    categoryId: "category-1",
    category: { name: "Bags" },
    brand: null,
    color: "blue",
    description: "Blue bag found",
    identifyingFeatures: null,
    location: "Park",
    date: new Date("2026-01-01"),
    imageUrl: null,
  }]);
  mocks.tx.itemReport.update.mockResolvedValue({});
  mocks.tx.auditLog.create.mockResolvedValue({ id: "audit-1" });
  mocks.tx.notification.create.mockResolvedValue({ id: "notification-1" });
  mocks.calculateSimilarity.mockReturnValue({
    similarityScore: 80,
    matchingFactors: [{ factor: "Item Name", weight: 15, score: 1, earned: 15, matched: true, details: "same" }],
    tier: "STRONG_POSSIBLE",
  });
});

describe("staff match management", () => {
  it("validates score ranges and requires action reasons", () => {
    expect(staffMatchListSchema.safeParse({ minScore: "20", maxScore: "90" }).success).toBe(true);
    expect(staffMatchListSchema.safeParse({ minScore: "90", maxScore: "20" }).success).toBe(false);
    expect(adminMatchActionSchema.safeParse({ action: "dismiss", reason: "too short" }).success).toBe(false);
    expect(recomputeMatchesSchema.safeParse({ reason: "Reason for recomputing matches" }).success).toBe(true);
  });

  it("audits match dismissal in the action transaction and notifies both owners", async () => {
    await StaffMatchService.update(
      "admin-1",
      "match-1",
      { action: "dismiss", reason: "This match needs staff review." },
    );

    expect(mocks.tx.match.update).toHaveBeenCalledWith({
      where: { id: "match-1" },
      data: { status: MatchStatus.DISMISSED },
    });
    expect(mocks.tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "ADMIN_MATCH_DISMISS",
          metadata: expect.objectContaining({ reason: "This match needs staff review." }),
        }),
      }),
    );
    expect(mocks.tx.notification.create).toHaveBeenCalledTimes(2);
    expect(mocks.committed).toBe(true);
  });

  it("rolls back a match status change when audit logging fails", async () => {
    mocks.tx.auditLog.create.mockRejectedValue(new Error("audit unavailable"));
    await expect(
      StaffMatchService.update("admin-1", "match-1", {
        action: "dismiss",
        reason: "This match needs staff review.",
      }),
    ).rejects.toThrow("audit unavailable");
    expect(mocks.tx.match.update).toHaveBeenCalled();
    expect(mocks.committed).toBe(false);
  });

  it("recomputes through the shared scoring function without duplicates or notifications", async () => {
    mocks.tx.match.findUnique.mockResolvedValue({ id: "match-1" });
    const result = await StaffMatchService.recompute(
      "admin-1",
      "report-1",
      "Refresh candidate matches after data review.",
    );

    expect(mocks.calculateSimilarity).toHaveBeenCalledTimes(1);
    expect(mocks.tx.match.upsert).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ reportId: "report-1", matchesCount: 1 });
    expect(mocks.tx.notification.create).not.toHaveBeenCalled();
    expect(mocks.tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "ADMIN_REPORT_MATCHES_RECOMPUTED",
          metadata: expect.objectContaining({
            reason: "Refresh candidate matches after data review.",
          }),
        }),
      }),
    );
    expect(mocks.committed).toBe(true);
  });

  it("does not recompute reports that are rejected", async () => {
    mocks.tx.itemReport.findUnique.mockResolvedValue({
      id: "report-1",
      status: ReportStatus.REJECTED,
      type: "LOST",
    });
    await expect(
      StaffMatchService.recompute("admin-1", "report-1", "Refresh candidate matches after data review."),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.calculateSimilarity).not.toHaveBeenCalled();
  });
});
