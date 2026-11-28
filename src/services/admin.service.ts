import { AccountStatus, Prisma, UserRole } from "@prisma/client";
import { prisma } from "../prisma";
import { AppError } from "../middleware/error.middleware";
import { AuditService } from "./audit.service";

function createAdminError(message: string, statusCode: number): AppError {
  const error: AppError = new Error(message);
  error.statusCode = statusCode;
  return error;
}

export class AdminService {
  static async updateAccountStatus(
    actorId: string,
    targetId: string,
    accountStatus: AccountStatus,
    reason: string,
    ip?: string,
  ) {
    return prisma.$transaction(
      async (tx) => {
        const target = await tx.user.findUnique({
          where: { id: targetId },
          select: { id: true, role: true, accountStatus: true },
        });
        if (!target) {
          throw createAdminError("User not found", 404);
        }
        if (target.accountStatus === accountStatus) {
          throw createAdminError("User already has this account status", 409);
        }
        if (
          actorId === targetId &&
          (accountStatus === AccountStatus.SUSPENDED ||
            accountStatus === AccountStatus.BANNED)
        ) {
          throw createAdminError("You cannot suspend or ban your own account", 400);
        }
        if (
          target.role === UserRole.ADMIN &&
          accountStatus !== AccountStatus.ACTIVE
        ) {
          const activeAdminCount = await tx.user.count({
            where: {
              role: UserRole.ADMIN,
              accountStatus: AccountStatus.ACTIVE,
            },
          });
          if (activeAdminCount <= 1) {
            throw createAdminError("Cannot restrict the last active admin", 400);
          }
        }

        const updated = await tx.user.update({
          where: { id: targetId },
          data: { accountStatus },
          select: {
            id: true,
            name: true,
            role: true,
            accountStatus: true,
          },
        });

        if (accountStatus !== AccountStatus.ACTIVE) {
          await tx.refreshToken.deleteMany({ where: { userId: targetId } });
        }

        await tx.notification.create({
          data: {
            userId: targetId,
            type: "ACCOUNT_STATUS_CHANGED",
            title: "Account status updated",
            message:
              "Your Lostly account status has been updated. Please contact support if you have questions.",
          },
        });

        const action =
          accountStatus === AccountStatus.SUSPENDED
            ? "USER_SUSPENDED"
            : accountStatus === AccountStatus.BANNED
              ? "USER_BANNED"
              : accountStatus === AccountStatus.ACTIVE
                ? "USER_RESTORED"
                : "ADMIN_ACTION";
        await AuditService.log(
          {
            actorId,
            action,
            targetType: "USER",
            targetId,
            description: reason.trim(),
            metadata: {
              previousStatus: target.accountStatus,
              accountStatus,
            },
            ip,
          },
          tx,
        );

        return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  static async updateRole(
    actorId: string,
    targetId: string,
    role: UserRole,
    reason: string,
    ip?: string,
  ) {
    return prisma.$transaction(
      async (tx) => {
        if (actorId === targetId) {
          throw createAdminError("You cannot change your own role", 400);
        }
        const target = await tx.user.findUnique({
          where: { id: targetId },
          select: { id: true, role: true },
        });
        if (!target) {
          throw createAdminError("User not found", 404);
        }
        if (target.role === role) {
          throw createAdminError("User already has this role", 409);
        }
        if (target.role === UserRole.ADMIN && role !== UserRole.ADMIN) {
          const adminCount = await tx.user.count({
            where: { role: UserRole.ADMIN },
          });
          if (adminCount <= 1) {
            throw createAdminError("Cannot demote the last admin", 400);
          }
        }

        const updated = await tx.user.update({
          where: { id: targetId },
          data: { role },
          select: {
            id: true,
            name: true,
            role: true,
            accountStatus: true,
          },
        });
        await AuditService.log(
          {
            actorId,
            action: "ROLE_CHANGED",
            targetType: "USER",
            targetId,
            description: reason.trim(),
            metadata: { previousRole: target.role, role },
            ip,
          },
          tx,
        );
        return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}
