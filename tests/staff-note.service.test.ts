import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma, StaffNoteTargetType } from "@prisma/client";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  userFindUnique: vi.fn(),
  noteCreate: vi.fn(),
  notificationCreate: vi.fn(),
  auditCreate: vi.fn(),
}));

vi.mock("../src/prisma", () => ({
  prisma: {
    $transaction: mocks.transaction,
  },
}));

import { StaffNoteService } from "../src/services/staff-note.service";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.userFindUnique.mockResolvedValue({ id: "target-user" });
  mocks.noteCreate.mockResolvedValue({ id: "note-1" });
  mocks.notificationCreate.mockResolvedValue({ id: "notification-1" });
  mocks.auditCreate.mockRejectedValue(new Error("audit write failed"));
  const tx = {
    user: { findUnique: mocks.userFindUnique },
    staffNote: { create: mocks.noteCreate },
    notification: { create: mocks.notificationCreate },
    auditLog: { create: mocks.auditCreate },
  } as unknown as Prisma.TransactionClient;
  mocks.transaction.mockImplementation(
    async (
      operation: (client: Prisma.TransactionClient) => Promise<unknown>,
    ) => operation(tx),
  );
});

describe("staff note transaction behavior", () => {
  it("propagates audit failures so the surrounding transaction rolls back", async () => {
    await expect(
      StaffNoteService.add(
        "moderator-1",
        StaffNoteTargetType.USER,
        "target-user",
        "Reviewed account history.",
      ),
    ).rejects.toThrow("audit write failed");

    expect(mocks.transaction).toHaveBeenCalledOnce();
    expect(mocks.noteCreate).toHaveBeenCalledOnce();
    expect(mocks.auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "STAFF_NOTE_ADDED" }),
      }),
    );
  });
});
