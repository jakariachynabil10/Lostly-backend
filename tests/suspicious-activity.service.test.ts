import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, trustMock } = vi.hoisted(() => ({
  prismaMock: {
    claim: { findMany: vi.fn() },
    failedVerificationAttempt: { findMany: vi.fn() },
    userReport: { findMany: vi.fn() },
    user: { findUnique: vi.fn(), findMany: vi.fn() },
    suspiciousActivity: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    notification: { create: vi.fn() },
    systemSetting: { findMany: vi.fn().mockResolvedValue([]) },
  },
  trustMock: { applyEvent: vi.fn().mockResolvedValue({}) },
}));

vi.mock("../src/prisma", () => ({ prisma: prismaMock }));
vi.mock("../src/services/trust.service", () => ({
  TrustService: trustMock,
}));

import { SuspiciousActivityService } from "../src/services/suspicious-activity.service";
import { SUSPICIOUS_DETECTION_CONFIG } from "../src/config/suspicious-detection.config";
import { SettingsService } from "../src/services/settings.service";

describe("SuspiciousActivityService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.systemSetting.findMany.mockResolvedValue([]);
    SettingsService.invalidateCache();
    prismaMock.claim.findMany.mockResolvedValue([]);
    prismaMock.failedVerificationAttempt.findMany.mockResolvedValue([]);
    prismaMock.userReport.findMany.mockResolvedValue([]);
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.user.findMany.mockResolvedValue([]);
    prismaMock.suspiciousActivity.findFirst.mockResolvedValue(null);
    prismaMock.suspiciousActivity.create.mockResolvedValue({
      id: "activity-1",
      riskLevel: "MEDIUM",
    });
    trustMock.applyEvent.mockResolvedValue({});
  });

  it("maps documented threshold values", () => {
    expect(SUSPICIOUS_DETECTION_CONFIG.claimBurst24h).toEqual({ medium: 5, high: 8 });
    expect(SUSPICIOUS_DETECTION_CONFIG.repeatedRejections7d).toEqual({ medium: 3, high: 5 });
    expect(SUSPICIOUS_DETECTION_CONFIG.repeatedFailedVerification7d).toEqual({ medium: 4, high: 8 });
  });

  it("counts all claims made during a new account's first 48 hours", async () => {
    const accountCreatedAt = new Date(Date.now() - 30 * 60 * 60 * 1000);
    prismaMock.user.findUnique.mockResolvedValue({ createdAt: accountCreatedAt });
    prismaMock.claim.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { id: "claim-1" },
        { id: "claim-2" },
        { id: "claim-3" },
      ])
      .mockResolvedValueOnce([]);

    await SuspiciousActivityService.afterClaimCreated(
      "user-1",
      "claim-3",
      "report-1",
    );

    expect(prismaMock.claim.findMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: {
          claimantId: "user-1",
          createdAt: { gte: accountCreatedAt },
        },
      }),
    );
    expect(prismaMock.suspiciousActivity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: "NEW_ACCOUNT_CLAIMS",
          evidence: expect.objectContaining({ count: 3 }),
        }),
      }),
    );
  });

  it("creates one deduplicated medium activity for repeated rejections", async () => {
    prismaMock.claim.findMany.mockResolvedValue([
      { id: "claim-1" }, { id: "claim-2" }, { id: "claim-3" },
    ]);
    await SuspiciousActivityService.afterClaimRejected("user-1");
    expect(prismaMock.suspiciousActivity.findFirst).toHaveBeenCalledTimes(2);
    expect(prismaMock.suspiciousActivity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: "user-1",
          type: "REPEATED_REJECTIONS",
          riskLevel: "MEDIUM",
        }),
      }),
    );
  });

  it("uses configured suspicious-activity thresholds", async () => {
    prismaMock.systemSetting.findMany.mockResolvedValue([
      { key: "SUSPICIOUS_REJECTIONS_7D_MEDIUM", value: 2 },
      { key: "SUSPICIOUS_REJECTIONS_7D_HIGH", value: 5 },
    ]);
    SettingsService.invalidateCache();
    prismaMock.claim.findMany.mockResolvedValue([
      { id: "claim-1" },
      { id: "claim-2" },
    ]);

    await SuspiciousActivityService.afterClaimRejected("user-1");

    expect(prismaMock.suspiciousActivity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: "REPEATED_REJECTIONS",
          riskLevel: "MEDIUM",
        }),
      }),
    );
  });

  it("escalates an existing open activity instead of creating another", async () => {
    prismaMock.claim.findMany.mockResolvedValue([
      { id: "claim-1" }, { id: "claim-2" }, { id: "claim-3" },
      { id: "claim-4" }, { id: "claim-5" },
    ]);
    prismaMock.suspiciousActivity.findFirst.mockImplementation(
      async (args: { where: { status?: unknown } }) =>
        args.where.status === "CLEARED"
          ? null
          : {
              id: "activity-1",
              riskLevel: "MEDIUM",
              evidence: { count: 3 },
            },
    );
    prismaMock.suspiciousActivity.update.mockResolvedValue({
      id: "activity-1",
      riskLevel: "HIGH",
    });
    await SuspiciousActivityService.afterClaimRejected("user-1");
    expect(prismaMock.suspiciousActivity.create).not.toHaveBeenCalled();
    expect(prismaMock.suspiciousActivity.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ riskLevel: "HIGH" }) }),
    );
  });

  it("does not count rejected claims already covered by a cleared activity", async () => {
    const clearedAt = new Date("2026-11-29T08:00:00.000Z");
    prismaMock.suspiciousActivity.findFirst.mockResolvedValue({
      updatedAt: clearedAt,
    });
    await SuspiciousActivityService.afterClaimRejected("user-1");
    const call = prismaMock.claim.findMany.mock.calls[0]?.[0];
    expect(call).toBeDefined();
    const lowerBound = call.where.updatedAt.gte as Date;
    expect(lowerBound.getTime()).toBeGreaterThanOrEqual(clearedAt.getTime());
    expect(prismaMock.suspiciousActivity.create).not.toHaveBeenCalled();
  });

  it("counts failed verification reviews without retaining answer content", async () => {
    prismaMock.failedVerificationAttempt.findMany.mockResolvedValue([
      { claimId: "claim-1" },
      { claimId: "claim-1" },
      { claimId: "claim-2" },
      { claimId: "claim-3" },
    ]);

    await SuspiciousActivityService.afterAnswerRejected("user-1");

    expect(prismaMock.failedVerificationAttempt.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: "user-1" }),
        select: { claimId: true },
      }),
    );
    expect(prismaMock.suspiciousActivity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: "REPEATED_FAILED_VERIFICATION",
          riskLevel: "MEDIUM",
          evidence: expect.objectContaining({
            count: 4,
            claimIds: ["claim-1", "claim-2", "claim-3"],
          }),
        }),
      }),
    );
  });

  it("does not change trust score for participant claim flags", async () => {
    await SuspiciousActivityService.afterClaimFlagged(
      "reported-user",
      "claim-1",
      "reporter-1",
    );
    expect(prismaMock.suspiciousActivity.create).toHaveBeenCalled();
    expect(trustMock.applyEvent).not.toHaveBeenCalled();
  });
});
