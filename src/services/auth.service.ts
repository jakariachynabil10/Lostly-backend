import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "../prisma";
import { hashPassword, comparePassword } from "../utils/password";
import { signAccessToken, signRefreshToken, verifyRefreshToken } from "../utils/jwt";
import { AppError } from "../middleware/error.middleware";
import { AuditService } from "./audit.service";
import { UserRole } from "@prisma/client";
import { EmailVerificationService } from "./email-verification.service";
import { ENV } from "../config/env";
import { sendEmailSafely } from "../utils/email";

const passwordResetMessage = "If an account exists for that email, a password reset link has been sent.";

function invalidResetTokenError(): AppError {
  const error: AppError = new Error("Invalid or expired password reset link.");
  error.statusCode = 400;
  return error;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export class AuthService {
  static async requestPasswordReset(email: string) {
    const user = await prisma.user.findUnique({
      where: { email: normalizeEmail(email) },
      select: { id: true, email: true },
    });

    if (user) {
      const token = randomBytes(32).toString("hex");
      const tokenHash = createHash("sha256").update(token).digest("hex");
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

      await prisma.$transaction(async (tx) => {
        await tx.passwordResetToken.updateMany({
          where: { userId: user.id, usedAt: null },
          data: { usedAt: new Date() },
        });
        await tx.passwordResetToken.create({
          data: { userId: user.id, tokenHash, expiresAt },
        });
      });

      const resetUrl = `${ENV.FRONTEND_URL}/reset-password?token=${encodeURIComponent(token)}`;
      try {
        await sendEmailSafely({
          to: user.email,
          subject: "Reset your Lostly password",
          text: `Use this link to reset your password. It expires in 60 minutes:\n${resetUrl}`,
        });
      } catch (error: unknown) {
        console.error(
          "[AuthService] Password reset email delivery failed.",
          error instanceof Error ? error.name : "UnknownError",
        );
      }
    }

    return {
      success: true,
      message: passwordResetMessage,
      data: {},
    };
  }

  static async resetPassword(data: { token: string; newPassword: string }) {
    const tokenHash = createHash("sha256").update(data.token).digest("hex");
    const storedToken = await prisma.passwordResetToken.findUnique({
      where: { tokenHash },
    });
    const suppliedHash = Buffer.from(tokenHash, "hex");
    const storedHash = storedToken
      ? Buffer.from(storedToken.tokenHash, "hex")
      : Buffer.alloc(suppliedHash.length);
    const hashesMatch =
      storedHash.length === suppliedHash.length &&
      timingSafeEqual(storedHash, suppliedHash);

    if (
      !storedToken ||
      !hashesMatch ||
      storedToken.usedAt !== null ||
      storedToken.expiresAt <= new Date()
    ) {
      throw invalidResetTokenError();
    }

    const password = await hashPassword(data.newPassword);
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      const consumed = await tx.passwordResetToken.updateMany({
        where: {
          id: storedToken.id,
          usedAt: null,
          expiresAt: { gt: now },
        },
        data: { usedAt: now },
      });
      if (consumed.count !== 1) {
        throw invalidResetTokenError();
      }
      await tx.user.update({
        where: { id: storedToken.userId },
        data: { password },
      });
      await tx.refreshToken.deleteMany({
        where: { userId: storedToken.userId },
      });
      await AuditService.log({
        actorId: null,
        action: "PASSWORD_RESET",
        targetType: "USER",
        targetId: storedToken.userId,
        description: "User password reset",
      }, tx);
    });

    return { success: true, message: "Password reset successfully." };
  }

  static async changePassword(
    userId: string,
    data: { currentPassword: string; newPassword: string },
    currentRefreshToken?: string,
    ip?: string,
  ) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { password: true },
    });
    if (!user || !(await comparePassword(data.currentPassword, user.password))) {
      const error: AppError = new Error("Current password is incorrect.");
      error.statusCode = 400;
      throw error;
    }
    if (await comparePassword(data.newPassword, user.password)) {
      const error: AppError = new Error("New password must be different from the current password.");
      error.statusCode = 400;
      throw error;
    }

    const password = await hashPassword(data.newPassword);
    const retainedToken = currentRefreshToken
      ? await prisma.refreshToken.findFirst({
          where: {
            token: hashRefreshToken(currentRefreshToken),
            userId,
            expiresAt: { gt: new Date() },
          },
          select: { id: true },
        })
      : null;

    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { password } });
      await tx.refreshToken.deleteMany({
        where: {
          userId,
          ...(retainedToken ? { id: { not: retainedToken.id } } : {}),
        },
      });
      await AuditService.log({
        actorId: userId,
        action: "PASSWORD_CHANGED",
        targetType: "USER",
        targetId: userId,
        description: "User changed password",
        ip,
      }, tx);
    });

    return { success: true, message: "Password changed successfully." };
  }

  static async issueTokenSet(user: { id: string; email: string; name: string; profileImage?: string | null; createdAt: Date }) {
    const accessToken = signAccessToken({ userId: user.id, email: user.email });
    const refreshToken = signRefreshToken({ userId: user.id, email: user.email });

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    await prisma.refreshToken.create({
      data: {
        token: hashRefreshToken(refreshToken),
        userId: user.id,
        expiresAt,
      },
    });

    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        profileImage: user.profileImage,
        createdAt: user.createdAt,
      },
      accessToken,
      refreshToken,
    };
  }

  static async register(
    data: { name: string; email: string; password: string },
    ip?: string,
  ) {
    const normalizedEmail = normalizeEmail(data.email);
    const existing = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (existing) {
      if (existing.emailVerifiedAt === null) {
        const hashedPassword = await hashPassword(data.password);
        const updated = await prisma.user.update({
          where: { id: existing.id },
          data: {
            name: data.name.trim(),
            password: hashedPassword,
          },
          select: {
            id: true,
            email: true,
            emailVerifiedAt: true,
          },
        });

        await EmailVerificationService.sendCodeForUser(updated.id, updated.email);
        return { email: updated.email, requiresVerification: true };
      }

      const error: AppError = new Error("An account with this email already exists");
      error.statusCode = 400;
      throw error;
    }

    const hashedPassword = await hashPassword(data.password);

    const createdUser = await prisma.user.create({
      data: {
        name: data.name.trim(),
        email: normalizedEmail,
        password: hashedPassword,
        role: UserRole.USER,
      },
      select: {
        id: true,
        name: true,
        email: true,
        profileImage: true,
        role: true,
        trustStatus: true,
        accountStatus: true,
        createdAt: true,
      },
    });

    try {
      await EmailVerificationService.sendCodeForUser(createdUser.id, createdUser.email);
    } catch (error) {
      await prisma.user.delete({ where: { id: createdUser.id } });
      if (
        error instanceof Error &&
        "statusCode" in error &&
        error.statusCode === 503
      ) {
        const deliveryError: AppError = new Error(
          "Email delivery is unavailable. Please try again later.",
        );
        deliveryError.statusCode = 503;
        deliveryError.code = "EMAIL_DELIVERY_UNAVAILABLE";
        throw deliveryError;
      }
      throw error;
    }

    await AuditService.logSafely({
      actorId: createdUser.id,
      action: "USER_REGISTERED",
      targetType: "USER",
      targetId: createdUser.id,
      description: "User registered",
      metadata: {},
      ip,
    });

    return { email: createdUser.email, requiresVerification: true };
  }

  static async verifyEmail(data: { email: string; code: string }) {
    const normalizedEmail = normalizeEmail(data.email);
    const user = await EmailVerificationService.verifyAndMarkEmail(
      normalizedEmail,
      data.code,
    );
    return this.issueTokenSet(user);
  }

  static async resendVerification(email: string) {
    await EmailVerificationService.resendVerification(email);
    return {
      success: true,
      message: "If an account exists, a verification code has been sent.",
    };
  }

  static async login(data: { email: string; password: string }) {
    const user = await prisma.user.findUnique({
      where: { email: normalizeEmail(data.email) },
    });

    if (!user) {
      const error: AppError = new Error("Invalid email or password");
      error.statusCode = 401;
      throw error;
    }

    const isMatch = await comparePassword(data.password, user.password);
    if (!isMatch) {
      const error: AppError = new Error("Invalid email or password");
      error.statusCode = 401;
      throw error;
    }

    if (user.accountStatus !== "ACTIVE") {
      const error: AppError = new Error("This account cannot sign in");
      error.statusCode = 403;
      error.responseCode = "ACCOUNT_RESTRICTED";
      throw error;
    }

    if (user.emailVerifiedAt === null) {
      try {
        await EmailVerificationService.sendCodeForUser(user.id, user.email);
      } catch (error) {
        if (
          !(error instanceof Error) ||
          !("statusCode" in error) ||
          error.statusCode !== 429
        ) {
          throw error;
        }
      }

      const error: AppError = new Error("Email not verified");
      error.statusCode = 403;
      error.code = "EMAIL_NOT_VERIFIED";
      throw error;
    }

    const tokenSet = await this.issueTokenSet(user);
    return {
      ...tokenSet,
      user: {
        ...tokenSet.user,
        role: user.role,
        trustStatus: user.trustStatus,
        accountStatus: user.accountStatus,
      },
    };
  }

  static async refreshToken(oldToken: string) {
    let payload;
    try {
      payload = verifyRefreshToken(oldToken);
    } catch {
      const error: AppError = new Error("Invalid or expired refresh token");
      error.statusCode = 401;
      throw error;
    }

    const storedToken = await prisma.refreshToken.findUnique({
      where: { token: hashRefreshToken(oldToken) },
    });

    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: {
        id: true,
        email: true,
        name: true,
        profileImage: true,
        role: true,
        trustStatus: true,
        accountStatus: true,
      },
    });

    if (!user) {
      const error: AppError = new Error("User no longer exists");
      error.statusCode = 401;
      throw error;
    }

    if (user.accountStatus !== "ACTIVE") {
      await prisma.refreshToken.deleteMany({ where: { userId: user.id } });
      const error: AppError = new Error("This account cannot sign in");
      error.statusCode = 403;
      error.responseCode = "ACCOUNT_RESTRICTED";
      throw error;
    }

    if (!storedToken || storedToken.expiresAt < new Date()) {
      if (storedToken) {
        await prisma.refreshToken.delete({ where: { id: storedToken.id } });
      }
      const error: AppError = new Error("Refresh token expired or revoked");
      error.statusCode = 401;
      throw error;
    }

    await prisma.refreshToken.delete({
      where: { id: storedToken.id },
    });

    const newAccessToken = signAccessToken({ userId: user.id, email: user.email });
    const newRefreshToken = signRefreshToken({ userId: user.id, email: user.email });

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    await prisma.refreshToken.create({
      data: {
        token: hashRefreshToken(newRefreshToken),
        userId: user.id,
        expiresAt,
      },
    });

    return {
      user,
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
    };
   }

  static async logout(token?: string) {
    if (token) {
      await prisma.refreshToken.deleteMany({
        where: { token: hashRefreshToken(token) },
      });
    }
    return { success: true };
  }

  static async getProfile(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        profileImage: true,
        role: true,
        trustStatus: true,
        accountStatus: true,
        createdAt: true,
        _count: {
          select: {
            reports: true,
          },
        },
      },
    });

    if (!user) {
      const error: AppError = new Error("User not found");
      error.statusCode = 404;
      throw error;
    }

    return user;
  }

  static async updateProfile(userId: string, data: { name?: string; profileImage?: string | null }) {
    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(data.name && { name: data.name.trim() }),
        ...(data.profileImage !== undefined && { profileImage: data.profileImage }),
      },
      select: {
        id: true,
        name: true,
        email: true,
        profileImage: true,
        role: true,
        trustStatus: true,
        accountStatus: true,
        createdAt: true,
      },
    });

    return user;
  }
}
