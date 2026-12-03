import { beforeEach, describe, expect, it, vi } from "vitest";
import { ClaimStatus, UserRole } from "@prisma/client";

const mocks = vi.hoisted(() => {
  const tx = {
    claim: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
    auditLog: { findMany: vi.fn(), create: vi.fn() },
    staffNote: { findMany: vi.fn(), create: vi.fn() },
    notification: { create: vi.fn() },
    itemReport: { updateMany: vi.fn() },
  };
  return {
    tx,
    prisma: {
      claim: { findMany: vi.fn(), count: vi.fn() },
      suspiciousActivity: { findMany: vi.fn() },
      $transaction: vi.fn(),
    },
    committed: false,
  };
});

vi.mock("../src/prisma", () => ({ prisma: mocks.prisma }));

import { StaffClaimService } from "../src/services/staff-claim.service";
import {
  staffClaimActionSchema,
  staffClaimListSchema,
} from "../src/validators/staff-claim.validator";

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
  mocks.prisma.claim.findMany.mockResolvedValue([]);
  mocks.prisma.claim.count.mockResolvedValue(0);
  mocks.prisma.suspiciousActivity.findMany.mockResolvedValue([]);
  mocks.tx.claim.findUnique.mockResolvedValue({
    id: "claim-1",
    status: ClaimStatus.PENDING,
    claimantId: "claimant-1",
    finderId: "finder-1",
    match: { lostReportId: "lost-1", foundReportId: "found-1" },
  });
  mocks.tx.claim.findFirst.mockResolvedValue(null);
  mocks.tx.claim.updateMany.mockResolvedValue({ count: 1 });
  mocks.tx.itemReport.updateMany.mockResolvedValue({ count: 1 });
  mocks.tx.auditLog.findMany.mockResolvedValue([]);
  mocks.tx.auditLog.create.mockResolvedValue({ id: "audit-1" });
  mocks.tx.staffNote.findMany.mockResolvedValue([]);
  mocks.tx.staffNote.create.mockResolvedValue({ id: "note-1" });
  mocks.tx.notification.create.mockResolvedValue({ id: "notification-1" });
});

describe("staff claim management", () => {
  it("validates pagination, filters, and cancellation reasons", () => {
    expect(staffClaimListSchema.safeParse({ page: "1", pageSize: "100", flagged: "true" }).success).toBe(true);
    expect(staffClaimListSchema.safeParse({ pageSize: "101" }).success).toBe(false);
    expect(staffClaimActionSchema.safeParse({ action: "force_cancel", reason: "too short" }).success).toBe(false);
  });

  it("includes private answers only in audited detail results", async () => {
    mocks.tx.claim.findUnique.mockResolvedValue({
      id: "claim-1",
      status: ClaimStatus.PENDING,
      claimant: { id: "claimant-1", name: "Claimant", email: "claimant@example.test", trustStatus: "GOOD" },
      finder: { id: "finder-1", name: "Finder", email: "finder@example.test", trustStatus: "GOOD" },
      match: { lostReport: {}, foundReport: {} },
      questions: [{
        id: "question-1",
        question: "What is the hidden mark?",
        answers: [{ id: "answer-1", answer: "A private answer", reviewStatus: "PENDING" }],
      }],
    });

    const detail = await StaffClaimService.getById(
      "claim-1",
      "moderator-1",
      UserRole.MODERATOR,
    );

    expect(detail.questions[0].answers[0].answer).toBe("A private answer");
    expect(detail.claimant.email).not.toBe("claimant@example.test");
    expect(mocks.tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "STAFF_VIEWED_CLAIM_DETAIL" }),
      }),
    );
    expect(mocks.committed).toBe(true);
  });

  it("force-cancels under transaction, restores reports, and notifies without the reason", async () => {
    await StaffClaimService.forceCancel(
      "moderator-1",
      "claim-1",
      "The claim requires platform review.",
    );

    expect(mocks.tx.claim.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "claim-1", status: { in: activeStatusesForTest } },
        data: expect.objectContaining({ status: ClaimStatus.CANCELLED }),
      }),
    );
    expect(mocks.tx.itemReport.updateMany).toHaveBeenCalledTimes(2);
    expect(mocks.tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "STAFF_FORCE_CANCEL_CLAIM",
          metadata: { reason: "The claim requires platform review." },
        }),
      }),
    );
    expect(mocks.tx.notification.create).toHaveBeenCalledTimes(2);
    expect(mocks.tx.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          message: "This claim was cancelled by the platform.",
        }),
      }),
    );
    expect(mocks.committed).toBe(true);
  });

  it("rolls back cancellation when audit creation fails", async () => {
    mocks.tx.auditLog.create.mockRejectedValue(new Error("audit unavailable"));

    await expect(
      StaffClaimService.forceCancel(
        "moderator-1",
        "claim-1",
        "The claim requires platform review.",
      ),
    ).rejects.toThrow("audit unavailable");

    expect(mocks.tx.claim.updateMany).toHaveBeenCalled();
    expect(mocks.committed).toBe(false);
  });
});

const activeStatusesForTest = [
  ClaimStatus.PENDING,
  ClaimStatus.UNDER_REVIEW,
  ClaimStatus.APPROVED,
];
