import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountStatus, UserRole } from "@prisma/client";

const { tx, transaction, isCommitted } = vi.hoisted(() => {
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
  let committed = false;
  const transaction = vi.fn(async (callback: (client: typeof tx) => unknown) => {
    committed = false;
    const result = await callback(tx);
    committed = true;
    return result;
  });
  return { tx, transaction, isCommitted: () => committed };
});

vi.mock("../src/prisma", () => ({ prisma: { $transaction: transaction } }));

import { AdminService } from "../src/services/admin.service";

beforeEach(() => {
  vi.clearAllMocks();
  tx.user.findUnique.mockResolvedValue({
    id: "target-1",
    role: UserRole.USER,
    accountStatus: AccountStatus.ACTIVE,
  });
  tx.user.count.mockResolvedValue(2);
  tx.user.update.mockResolvedValue({
    id: "target-1",
    name: "Target",
    role: UserRole.USER,
    accountStatus: AccountStatus.SUSPENDED,
  });
  tx.refreshToken.deleteMany.mockResolvedValue({ count: 2 });
  tx.notification.create.mockResolvedValue({ id: "notification-1" });
  tx.auditLog.create.mockResolvedValue({ id: "audit-1" });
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
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(isCommitted()).toBe(false);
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
