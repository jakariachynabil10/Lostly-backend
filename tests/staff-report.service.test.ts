import { beforeEach, describe, expect, it, vi } from "vitest";
import { UserRole } from "@prisma/client";

const mocks = vi.hoisted(() => {
  const tx = {
    itemReport: {
      findUnique: vi.fn(),
      update: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
    },
    claim: { findMany: vi.fn(), updateMany: vi.fn() },
    match: { updateMany: vi.fn() },
    auditLog: { create: vi.fn() },
    staffNote: { create: vi.fn() },
    notification: { create: vi.fn() },
  };
  return {
    tx,
    prisma: {
      itemReport: { findMany: vi.fn(), count: vi.fn(), findUnique: vi.fn() },
      systemSetting: { findMany: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn(),
    },
    applyEvent: vi.fn(),
    committed: false,
  };
});

vi.mock("../src/prisma", () => ({ prisma: mocks.prisma }));
vi.mock("../src/services/trust.service", () => ({
  TrustService: { applyEvent: mocks.applyEvent },
}));

import { StaffReportService } from "../src/services/staff-report.service";
import {
  staffReportActionSchema,
  staffReportListSchema,
} from "../src/validators/staff-report.validator";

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
  mocks.tx.itemReport.findUnique.mockResolvedValue({
    id: "report-1",
    userId: "owner-1",
    status: "ACTIVE",
  });
  mocks.tx.itemReport.update.mockResolvedValue({
    id: "report-1",
    status: "REJECTED",
  });
  mocks.tx.claim.findMany.mockResolvedValue([
    { id: "claim-1", claimantId: "owner-1", finderId: "counterparty-1" },
  ]);
  mocks.tx.claim.updateMany.mockResolvedValue({ count: 1 });
  mocks.tx.match.updateMany.mockResolvedValue({ count: 1 });
  mocks.tx.auditLog.create.mockResolvedValue({ id: "audit-1" });
  mocks.tx.staffNote.create.mockResolvedValue({ id: "note-1" });
  mocks.tx.notification.create.mockResolvedValue({ id: "notification-1" });
});

describe("staff report management", () => {
  it("validates filters, action names, and minimum reason length", () => {
    expect(staffReportListSchema.safeParse({ page: "1", pageSize: "100" }).success).toBe(true);
    expect(staffReportListSchema.safeParse({ pageSize: "101" }).success).toBe(false);
    expect(staffReportActionSchema.safeParse({ action: "delete", reason: "long enough reason" }).success).toBe(false);
    expect(staffReportActionSchema.safeParse({ action: "remove", reason: "too short" }).success).toBe(false);
  });

  it("cancels claims and dismisses active matches in the audited transaction", async () => {
    await StaffReportService.update(
      "staff-1",
      UserRole.MODERATOR,
      "report-1",
      { action: "remove", reason: "This report violates the rules." },
      "127.0.0.1",
    );

    expect(mocks.tx.claim.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "CANCELLED", reviewedAt: expect.any(Date) } }),
    );
    expect(mocks.tx.match.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "DISMISSED" } }),
    );
    expect(mocks.tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "STAFF_REPORT_REMOVE",
          metadata: { reason: "This report violates the rules.", markFalseReport: false },
        }),
      }),
    );
    expect(mocks.tx.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          message: "Your report was removed by the platform. Reason: This report violates the rules.",
        }),
      }),
    );
    expect(mocks.tx.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          message: "A claim was cancelled by the platform.",
        }),
      }),
    );
    expect(mocks.committed).toBe(true);
  });

  it("rolls back the report action when audit creation fails", async () => {
    mocks.tx.auditLog.create.mockRejectedValue(new Error("audit unavailable"));

    await expect(
      StaffReportService.update("staff-1", UserRole.MODERATOR, "report-1", {
        action: "reject",
        reason: "This report violates the rules.",
      }),
    ).rejects.toThrow("audit unavailable");

    expect(mocks.tx.itemReport.update).toHaveBeenCalled();
    expect(mocks.committed).toBe(false);
  });

  it("reserves false-report trust actions for administrators", async () => {
    await expect(
      StaffReportService.update("staff-1", UserRole.MODERATOR, "report-1", {
        action: "reject",
        reason: "This report violates the rules.",
        markFalseReport: true,
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
  });
});
