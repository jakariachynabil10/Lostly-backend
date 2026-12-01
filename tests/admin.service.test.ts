import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountStatus, UserRole } from "@prisma/client";

const { tx, transaction, transactionState } = vi.hoisted(() => {
  const transactionState = {
    committed: false,
    attemptedEffects: [] as string[],
    persistedEffects: [] as string[],
    pendingEffects: [] as string[],
  };
  const tx = {
    user: {
      findUnique: vi.fn(),
      count: vi.fn(),
      update: vi.fn(),
    },
    refreshToken: { deleteMany: vi.fn() },
    notification: { create: vi.fn() },
    auditLog: { create: vi.fn() },
  };
  const transaction = vi.fn(async (callback: (client: typeof tx) => unknown) => {
    transactionState.committed = false;
    transactionState.pendingEffects = [];
    try {
      const result = await callback(tx);
      transactionState.persistedEffects.push(...transactionState.pendingEffects);
      transactionState.committed = true;
      return result;
    } finally {
      transactionState.pendingEffects = [];
    }
  });
  return { tx, transaction, transactionState };
});

vi.mock("../src/prisma", () => ({ prisma: { $transaction: transaction } }));

import { AdminService } from "../src/services/admin.service";

beforeEach(() => {
  vi.clearAllMocks();
  transactionState.committed = false;
  transactionState.attemptedEffects = [];
  transactionState.persistedEffects = [];
  transactionState.pendingEffects = [];
  tx.user.update.mockImplementation(async () => {
    transactionState.attemptedEffects.push("user");
    transactionState.pendingEffects.push("user");
    return {
      id: "target-1",
      name: "Target",
      role: UserRole.USER,
      accountStatus: AccountStatus.SUSPENDED,
    };
  });
  tx.notification.create.mockImplementation(async () => {
    transactionState.attemptedEffects.push("notification");
    transactionState.pendingEffects.push("notification");
    return { id: "notification-1" };
  });
  tx.refreshToken.deleteMany.mockImplementation(async () => {
    transactionState.attemptedEffects.push("refreshTokens");
    transactionState.pendingEffects.push("refreshTokens");
    return { count: 2 };
  });
  tx.auditLog.create.mockImplementation(async () => {
    transactionState.attemptedEffects.push("audit");
    transactionState.pendingEffects.push("audit");
    return { id: "audit-1" };
  });
  tx.user.findUnique.mockResolvedValue({
    id: "target-1",
    role: UserRole.USER,
    accountStatus: AccountStatus.ACTIVE,
  });
  tx.user.count.mockResolvedValue(2);
});

describe("AdminService account status", () => {
  it.each([
    [AccountStatus.SUSPENDED, "USER_SUSPENDED"],
    [AccountStatus.BANNED, "USER_BANNED"],
  ])("revokes tokens and audits %s in the status transaction", async (status, action) => {
    tx.user.update.mockResolvedValue({
      id: "target-1",
      name: "Target",
      role: UserRole.USER,
      accountStatus: status,
    });

    await AdminService.updateAccountStatus(
      "admin-1",
      "target-1",
      status,
      "Repeated policy violations",
    );

    expect(tx.refreshToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: "target-1" },
    });
    expect(tx.notification.create).toHaveBeenCalled();
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action }),
      }),
    );
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it("prevents suspending yourself and restricting the last active admin", async () => {
    await expect(
      AdminService.updateAccountStatus(
        "target-1",
        "target-1",
        AccountStatus.BANNED,
        "Repeated policy violations",
      ),
    ).rejects.toMatchObject({ statusCode: 400 });

    tx.user.findUnique.mockResolvedValue({
      id: "target-1",
      role: UserRole.ADMIN,
      accountStatus: AccountStatus.ACTIVE,
    });
    tx.user.count.mockResolvedValue(1);

    await expect(
      AdminService.updateAccountStatus(
        "admin-2",
        "target-1",
        AccountStatus.SUSPENDED,
        "Repeated policy violations",
      ),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it("does not commit an action when its audit write fails", async () => {
    tx.auditLog.create.mockRejectedValue(new Error("audit database unavailable"));

    await expect(
      AdminService.updateAccountStatus(
        "admin-1",
        "target-1",
        AccountStatus.SUSPENDED,
        "Repeated policy violations",
      ),
    ).rejects.toThrow("audit database unavailable");

    expect(tx.user.update).toHaveBeenCalled();
    expect(tx.notification.create).toHaveBeenCalled();
    expect(transactionState.attemptedEffects).toContain("user");
    expect(transactionState.attemptedEffects).toContain("notification");
    expect(transactionState.attemptedEffects).toContain("refreshTokens");
    expect(transactionState.persistedEffects).toEqual([]);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transactionState.committed).toBe(false);
  });
});

describe("AdminService role changes", () => {
  it("writes ROLE_CHANGED in the same transaction", async () => {
    tx.user.update.mockResolvedValue({
      id: "target-1",
      name: "Target",
      role: UserRole.MODERATOR,
      accountStatus: AccountStatus.ACTIVE,
    });

    await AdminService.updateRole(
      "admin-1",
      "target-1",
      UserRole.MODERATOR,
      "Policy review",
    );

    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "ROLE_CHANGED" }),
      }),
    );
  });

  it("rolls back a role change when its audit write fails", async () => {
    tx.user.findUnique.mockResolvedValue({
      id: "target-1",
      role: UserRole.USER,
    });
    tx.auditLog.create.mockRejectedValue(
      new Error("audit database unavailable"),
    );

    await expect(
      AdminService.updateRole(
        "admin-1",
        "target-1",
        UserRole.MODERATOR,
        "Policy review",
      ),
    ).rejects.toThrow("audit database unavailable");

    expect(tx.user.update).toHaveBeenCalled();
    expect(tx.auditLog.create).toHaveBeenCalled();
    expect(transactionState.attemptedEffects).toContain("user");
    expect(transactionState.persistedEffects).toEqual([]);
    expect(transactionState.committed).toBe(false);
  });

  it("prevents self role changes and demoting the last admin", async () => {
    await expect(
      AdminService.updateRole("target-1", "target-1", UserRole.MODERATOR, "Policy review"),
    ).rejects.toMatchObject({ statusCode: 400 });

    tx.user.findUnique.mockResolvedValue({ id: "target-1", role: UserRole.ADMIN });
    tx.user.count.mockResolvedValue(1);
    await expect(
      AdminService.updateRole("admin-2", "target-1", UserRole.MODERATOR, "Policy review"),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(tx.user.update).not.toHaveBeenCalled();
  });
});
