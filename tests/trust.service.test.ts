import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  SuspiciousActivityStatus,
  TrustStatus,
  UserRole,
} from "@prisma/client";

const { tx, prismaMock, transactionState } = vi.hoisted(() => {
  const transactionState = {
    committed: false,
    attemptedEffects: [] as string[],
    persistedEffects: [] as string[],
    pendingEffects: [] as string[],
  };
  const tx = {
    user: {
      findUnique: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
    userTrustHistory: {
      create: vi.fn(),
      findFirst: vi.fn(),
      count: vi.fn(),
    },
    suspiciousActivity: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    claim: { findMany: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
    itemReport: { update: vi.fn() },
    notification: { create: vi.fn() },
    verificationAnswer: { count: vi.fn() },
    auditLog: { create: vi.fn() },
  };
  return {
    tx,
    transactionState,
    prismaMock: {
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => {
        transactionState.committed = false;
        transactionState.pendingEffects.length = 0;
        try {
          const result = await callback(tx);
          transactionState.persistedEffects.push(
            ...transactionState.pendingEffects,
          );
          transactionState.committed = true;
          return result;
        } finally {
          transactionState.pendingEffects.length = 0;
        }
      }),
      user: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn() },
    },
  };
});

vi.mock("../src/prisma", () => ({ prisma: prismaMock }));

import { TrustService } from "../src/services/trust.service";
import { clampTrustScore } from "../src/config/trust.config";

describe("TrustService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    transactionState.committed = false;
    transactionState.attemptedEffects.length = 0;
    transactionState.persistedEffects.length = 0;
    transactionState.pendingEffects.length = 0;
    const recordEffect = (effect: string) => {
      transactionState.attemptedEffects.push(effect);
      transactionState.pendingEffects.push(effect);
    };
    tx.user.update.mockImplementation(async () => {
      recordEffect("user");
      return {};
    });
    tx.userTrustHistory.create.mockImplementation(async () => {
      recordEffect("history");
      return {};
    });
    tx.suspiciousActivity.update.mockImplementation(async () => {
      recordEffect("activity");
      return {};
    });
    tx.notification.create.mockImplementation(async () => {
      recordEffect("notification");
      return {};
    });
    tx.claim.updateMany.mockImplementation(async () => {
      recordEffect("claim");
      return { count: 1 };
    });
    tx.itemReport.update.mockImplementation(async () => {
      recordEffect("report");
      return {};
    });
    tx.auditLog.create.mockImplementation(async () => {
      recordEffect("audit");
      return {};
    });
    tx.user.findUnique.mockResolvedValue({
      id: "user-1",
      trustScore: 90,
      trustStatus: TrustStatus.GOOD,
    });
    tx.user.findUniqueOrThrow.mockResolvedValue({
      id: "user-1",
      trustScore: 90,
      trustStatus: TrustStatus.GOOD,
    });
    tx.userTrustHistory.findFirst.mockResolvedValue(null);
    tx.userTrustHistory.count.mockResolvedValue(0);
    tx.suspiciousActivity.findFirst.mockResolvedValue(null);
    tx.verificationAnswer.count.mockResolvedValue(0);
    tx.user.findMany.mockResolvedValue([]);
    tx.suspiciousActivity.create.mockResolvedValue({ id: "new-activity" });
    tx.claim.findMany.mockResolvedValue([]);
    tx.claim.count.mockResolvedValue(0);
  });

  async function expectAuditRollback(
    operation: () => Promise<unknown>,
    expectedEffects: string[],
  ) {
    tx.auditLog.create.mockRejectedValue(
      new Error("audit database unavailable"),
    );

    await expect(operation()).rejects.toThrow("audit database unavailable");

    expect(tx.auditLog.create).toHaveBeenCalled();
    for (const effect of expectedEffects) {
      expect(transactionState.attemptedEffects).toContain(effect);
    }
    expect(transactionState.persistedEffects).toEqual([]);
    expect(transactionState.committed).toBe(false);
  }

  it("clamps scores between zero and 100", () => {
    expect(clampTrustScore(-4)).toBe(0);
    expect(clampTrustScore(104)).toBe(100);
  });

  it("never lets a moderator set status to FRAUD", async () => {
    await expect(
      TrustService.setStatusByStaff(
        { id: "moderator-1", role: UserRole.MODERATOR },
        "user-1",
        TrustStatus.FRAUD,
        "review",
      ),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it("requires an ADMIN actor for staff-confirmed fraud", async () => {
    tx.suspiciousActivity.findUnique.mockResolvedValue({
      id: "activity-1",
      userId: "user-1",
    });
    await expect(
      TrustService.resolveActivity(
        { id: "moderator-1", role: UserRole.MODERATOR },
        "activity-1",
        "CONFIRM_FRAUD",
        "confirmed",
      ),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it("writes a history row on status change", async () => {
    tx.user.findUnique.mockResolvedValue({
      id: "user-1",
      trustScore: 70,
      trustStatus: TrustStatus.POTENTIAL_FRAUD,
    });
    await TrustService.setStatusByStaff(
      { id: "admin-1", role: UserRole.ADMIN },
      "user-1",
      TrustStatus.GOOD,
      "restored",
    );
    expect(tx.userTrustHistory.create).toHaveBeenCalledTimes(1);
  });

  it("rolls back manual trust status and history when audit fails", async () => {
    tx.user.findUnique.mockResolvedValue({
      id: "user-1",
      trustScore: 70,
      trustStatus: TrustStatus.GOOD,
    });

    await expectAuditRollback(
      () =>
        TrustService.setStatusByStaff(
          { id: "admin-1", role: UserRole.ADMIN },
          "user-1",
          TrustStatus.POTENTIAL_FRAUD,
          "manual review",
        ),
      ["user", "history"],
    );
    expect(tx.user.update).toHaveBeenCalled();
    expect(tx.userTrustHistory.create).toHaveBeenCalled();
    expect(tx.notification.create).not.toHaveBeenCalled();
  });

  it("rolls back the moderator CLEAR action, history, and notification on audit failure", async () => {
    tx.suspiciousActivity.findUnique.mockResolvedValue({
      id: "activity-1",
      userId: "user-1",
      status: SuspiciousActivityStatus.OPEN,
    });
    tx.user.findUniqueOrThrow.mockResolvedValue({
      id: "user-1",
      trustScore: 70,
      trustStatus: TrustStatus.POTENTIAL_FRAUD,
    });
    tx.suspiciousActivity.count.mockResolvedValue(0);

    await expectAuditRollback(
      () =>
        TrustService.resolveActivity(
          { id: "moderator-1", role: UserRole.MODERATOR },
          "activity-1",
          "clear",
          "review completed",
        ),
      ["user", "history", "activity", "notification"],
    );
    expect(tx.notification.create).toHaveBeenCalled();
    expect(tx.suspiciousActivity.update).toHaveBeenCalled();
  });

  it.each([
    ["CONFIRM_FRAUD", UserRole.ADMIN, "CONFIRM_FRAUD", ["user", "history", "activity", "claim", "report", "notification"]],
    ["CLEAR", UserRole.ADMIN, "CLEAR", ["user", "history", "activity", "notification"]],
    ["escalate", UserRole.MODERATOR, "escalate", ["activity", "user", "history"]],
    ["dismiss", UserRole.MODERATOR, "dismiss", ["activity"]],
  ] as const)(
    "rolls back trust activity %s and dependent writes when audit fails",
    async (_label, role, decision, effects) => {
      tx.suspiciousActivity.findUnique.mockResolvedValue({
        id: "activity-1",
        userId: "user-1",
        status: SuspiciousActivityStatus.OPEN,
      });
      tx.user.findUniqueOrThrow.mockResolvedValue({
        id: "user-1",
        trustScore: 70,
        trustStatus: TrustStatus.GOOD,
      });
      tx.suspiciousActivity.count.mockResolvedValue(0);
      if (decision === "CONFIRM_FRAUD") {
        tx.claim.findMany.mockResolvedValue([
          {
            id: "claim-1",
            claimantId: "user-1",
            finderId: "finder-1",
            match: { lostReportId: "lost-1", foundReportId: "found-1" },
          },
        ]);
      }

      await expectAuditRollback(
        () =>
          TrustService.resolveActivity(
            { id: "staff-1", role },
            "activity-1",
            decision,
            "review decision",
          ),
        [...effects],
      );
      expect(tx.suspiciousActivity.update).toHaveBeenCalled();
      if (effects.includes("history")) {
        expect(tx.userTrustHistory.create).toHaveBeenCalled();
      }
      if (effects.includes("notification")) {
        expect(tx.notification.create).toHaveBeenCalled();
      }
    },
  );

  it("does not apply a rejection penalty unless the finder is GOOD", async () => {
    await TrustService.applyEvent(
      "user-1",
      "CLAIM_REJECTED_AFTER_FAILED_VERIFICATION",
      {
        claimId: "claim-1",
        rejectionWasFailedVerification: true,
        finderStatus: TrustStatus.POTENTIAL_FRAUD,
      },
    );
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(tx.userTrustHistory.create).not.toHaveBeenCalled();
  });

  it("records event identity and does not apply the same event twice", async () => {
    tx.userTrustHistory.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "history-1" });
    await TrustService.applyEvent("user-1", "CLAIM_COMPLETED_AS_FINDER", {
      claimId: "claim-1",
    });
    await TrustService.applyEvent("user-1", "CLAIM_COMPLETED_AS_FINDER", {
      claimId: "claim-1",
    });
    expect(tx.user.update).toHaveBeenCalledTimes(1);
    expect(tx.userTrustHistory.create).toHaveBeenCalledTimes(1);
  });

  it("counts accepted-answer history to enforce the per-claim cap", async () => {
    tx.userTrustHistory.count.mockResolvedValue(3);
    await TrustService.applyEvent("user-1", "ANSWER_ACCEPTED", {
      claimId: "claim-1",
      answerId: "answer-4",
    });
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(tx.userTrustHistory.create).not.toHaveBeenCalled();
  });

  it("clamps event score changes at 100", async () => {
    tx.user.findUnique.mockResolvedValue({
      id: "user-1",
      trustScore: 99,
      trustStatus: TrustStatus.GOOD,
    });
    await TrustService.applyEvent("user-1", "CLAIM_COMPLETED_AS_FINDER", {
      claimId: "claim-1",
    });
    expect(tx.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ trustScore: 100 }),
      }),
    );
  });

  it("escalates a sub-50 score to review without setting FRAUD", async () => {
    tx.user.findUnique.mockResolvedValue({
      id: "user-1",
      trustScore: 10,
      trustStatus: TrustStatus.GOOD,
    });
    await TrustService.applyEvent("user-1", "ACTIVITY_HIGH_CREATED", {
      activityId: "activity-1",
    });
    expect(tx.suspiciousActivity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: "SCORE_THRESHOLD",
          riskLevel: "HIGH",
        }),
      }),
    );
    expect(tx.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          trustStatus: TrustStatus.POTENTIAL_FRAUD,
          trustScore: 0,
        }),
      }),
    );
  });

  it("blocks moderators from resolving their own activity", async () => {
    tx.suspiciousActivity.findUnique.mockResolvedValue({
      id: "activity-1",
      userId: "moderator-1",
    });
    await expect(
      TrustService.resolveActivity(
        { id: "moderator-1", role: UserRole.MODERATOR },
        "activity-1",
        "clear",
        "reviewed",
      ),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it("cancels the confirmed user's claims and notifies the counterparty", async () => {
    tx.suspiciousActivity.findUnique.mockResolvedValue({
      id: "activity-1",
      userId: "user-1",
      status: SuspiciousActivityStatus.ESCALATED,
    });
    tx.user.findUniqueOrThrow.mockResolvedValue({
      id: "user-1",
      trustScore: 80,
      trustStatus: TrustStatus.POTENTIAL_FRAUD,
    });
    tx.claim.findMany.mockResolvedValue([
      {
        id: "claim-1",
        claimantId: "user-1",
        finderId: "finder-1",
        match: { lostReportId: "lost-1", foundReportId: "found-1" },
      },
    ]);

    await TrustService.resolveActivity(
      { id: "admin-1", role: UserRole.ADMIN },
      "activity-1",
      "CONFIRM_FRAUD",
      "staff confirmed",
    );

    expect(tx.claim.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "claim-1" }),
        data: expect.objectContaining({ status: "CANCELLED" }),
      }),
    );
    expect(tx.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: "finder-1",
          message: "An ownership claim was cancelled by the platform.",
        }),
      }),
    );
  });

  it("allows valid transitions from OPEN and UNDER_REVIEW", async () => {
    tx.user.findUniqueOrThrow.mockResolvedValue({
      id: "user-1",
      trustScore: 80,
      trustStatus: TrustStatus.POTENTIAL_FRAUD,
    });
    tx.suspiciousActivity.count.mockResolvedValue(0);
    tx.suspiciousActivity.update.mockResolvedValue({ id: "activity-1" });

    for (const decision of ["start_review", "clear", "escalate", "dismiss"] as const) {
      tx.suspiciousActivity.findUnique.mockResolvedValueOnce({
        id: "activity-1",
        userId: "user-1",
        status: SuspiciousActivityStatus.OPEN,
      });
      await expect(
        TrustService.resolveActivity(
          { id: "moderator-1", role: UserRole.MODERATOR },
          "activity-1",
          decision,
          decision === "start_review" ? "" : "Valid review note",
        ),
      ).resolves.toBeDefined();
    }

    for (const decision of ["clear", "escalate", "dismiss"] as const) {
      tx.suspiciousActivity.findUnique.mockResolvedValueOnce({
        id: "activity-1",
        userId: "user-1",
        status: SuspiciousActivityStatus.UNDER_REVIEW,
      });
      await expect(
        TrustService.resolveActivity(
          { id: "moderator-1", role: UserRole.MODERATOR },
          "activity-1",
          decision,
          "Valid review note",
        ),
      ).resolves.toBeDefined();
    }
  });

  it("rejects start_review on UNDER_REVIEW and all actions on terminal statuses", async () => {
    tx.user.findUniqueOrThrow.mockResolvedValue({
      id: "user-1",
      trustScore: 80,
      trustStatus: TrustStatus.GOOD,
    });

    tx.suspiciousActivity.findUnique.mockResolvedValueOnce({
      id: "activity-1",
      userId: "user-1",
      status: SuspiciousActivityStatus.UNDER_REVIEW,
    });
    await expect(
      TrustService.resolveActivity(
        { id: "moderator-1", role: UserRole.MODERATOR },
        "activity-1",
        "start_review",
        "",
      ),
    ).rejects.toMatchObject({ statusCode: 400 });

    for (const status of [
      SuspiciousActivityStatus.CLEARED,
      SuspiciousActivityStatus.DISMISSED,
      SuspiciousActivityStatus.CONFIRMED,
    ]) {
      for (const decision of [
        "start_review",
        "clear",
        "escalate",
        "dismiss",
        "CLEAR",
        "CONFIRM_FRAUD",
      ] as const) {
        tx.suspiciousActivity.findUnique.mockResolvedValueOnce({
          id: "activity-1",
          userId: "user-1",
          status,
        });
        await expect(
          TrustService.resolveActivity(
            { id: "admin-1", role: UserRole.ADMIN },
            "activity-1",
            decision,
            "Attempt on terminal",
          ),
        ).rejects.toMatchObject({ statusCode: 400 });
      }
    }
  });

  it("blocks moderators on ESCALATED and allows only ADMIN CONFIRM_FRAUD or CLEAR", async () => {
    tx.user.findUniqueOrThrow.mockResolvedValue({
      id: "user-1",
      trustScore: 80,
      trustStatus: TrustStatus.POTENTIAL_FRAUD,
    });
    tx.suspiciousActivity.count.mockResolvedValue(0);
    tx.suspiciousActivity.update.mockResolvedValue({ id: "activity-1" });

    for (const decision of ["start_review", "clear", "escalate", "dismiss"] as const) {
      tx.suspiciousActivity.findUnique.mockResolvedValueOnce({
        id: "activity-1",
        userId: "user-1",
        status: SuspiciousActivityStatus.ESCALATED,
      });
      await expect(
        TrustService.resolveActivity(
          { id: "moderator-1", role: UserRole.MODERATOR },
          "activity-1",
          decision,
          "Mod attempt",
        ),
      ).rejects.toMatchObject({ statusCode: 403 });
    }

    for (const decision of ["start_review", "escalate", "dismiss"] as const) {
      tx.suspiciousActivity.findUnique.mockResolvedValueOnce({
        id: "activity-1",
        userId: "user-1",
        status: SuspiciousActivityStatus.ESCALATED,
      });
      await expect(
        TrustService.resolveActivity(
          { id: "admin-1", role: UserRole.ADMIN },
          "activity-1",
          decision,
          "Invalid admin transition",
        ),
      ).rejects.toMatchObject({ statusCode: 400 });
    }

    tx.suspiciousActivity.findUnique.mockResolvedValueOnce({
      id: "activity-1",
      userId: "user-1",
      status: SuspiciousActivityStatus.ESCALATED,
    });
    await expect(
      TrustService.resolveActivity(
        { id: "admin-1", role: UserRole.ADMIN },
        "activity-1",
        "CLEAR",
        "Cleared by admin",
      ),
    ).resolves.toBeDefined();
  });
});
