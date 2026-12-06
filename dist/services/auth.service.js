"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthService = void 0;
const node_crypto_1 = require("node:crypto");
const prisma_1 = require("../prisma");
const password_1 = require("../utils/password");
const jwt_1 = require("../utils/jwt");
const audit_service_1 = require("./audit.service");
const client_1 = require("@prisma/client");
const email_verification_service_1 = require("./email-verification.service");
const env_1 = require("../config/env");
const email_1 = require("../utils/email");
const passwordResetMessage = "If an account exists for that email, a password reset link has been sent.";
function invalidResetTokenError() {
    const error = new Error("Invalid or expired password reset link.");
    error.statusCode = 400;
    return error;
}
function normalizeEmail(email) {
    return email.trim().toLowerCase();
}
function hashRefreshToken(token) {
    return (0, node_crypto_1.createHash)("sha256").update(token).digest("hex");
}
class AuthService {
    static async requestPasswordReset(email) {
        const user = await prisma_1.prisma.user.findUnique({
            where: { email: normalizeEmail(email) },
            select: { id: true, email: true },
        });
        if (user) {
            const token = (0, node_crypto_1.randomBytes)(32).toString("hex");
            const tokenHash = (0, node_crypto_1.createHash)("sha256").update(token).digest("hex");
            const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
            await prisma_1.prisma.$transaction(async (tx) => {
                await tx.passwordResetToken.updateMany({
                    where: { userId: user.id, usedAt: null },
                    data: { usedAt: new Date() },
                });
                await tx.passwordResetToken.create({
                    data: { userId: user.id, tokenHash, expiresAt },
                });
            });
            const resetUrl = `${env_1.ENV.FRONTEND_URL}/reset-password?token=${encodeURIComponent(token)}`;
            try {
                await (0, email_1.sendEmailSafely)({
                    to: user.email,
                    subject: "Reset your Lostly password",
                    text: `Use this link to reset your password. It expires in 60 minutes:\n${resetUrl}`,
                });
            }
            catch (error) {
                console.error("[AuthService] Password reset email delivery failed.", error instanceof Error ? error.name : "UnknownError");
            }
        }
        return {
            success: true,
            message: passwordResetMessage,
            data: {},
        };
    }
    static async resetPassword(data) {
        const tokenHash = (0, node_crypto_1.createHash)("sha256").update(data.token).digest("hex");
        const storedToken = await prisma_1.prisma.passwordResetToken.findUnique({
            where: { tokenHash },
        });
        const suppliedHash = Buffer.from(tokenHash, "hex");
        const storedHash = storedToken
            ? Buffer.from(storedToken.tokenHash, "hex")
            : Buffer.alloc(suppliedHash.length);
        const hashesMatch = storedHash.length === suppliedHash.length &&
            (0, node_crypto_1.timingSafeEqual)(storedHash, suppliedHash);
        if (!storedToken ||
            !hashesMatch ||
            storedToken.usedAt !== null ||
            storedToken.expiresAt <= new Date()) {
            throw invalidResetTokenError();
        }
        const password = await (0, password_1.hashPassword)(data.newPassword);
        const now = new Date();
        await prisma_1.prisma.$transaction(async (tx) => {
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
            await audit_service_1.AuditService.log({
                actorId: null,
                action: "PASSWORD_RESET",
                targetType: "USER",
                targetId: storedToken.userId,
                description: "User password reset",
            }, tx);
        });
        return { success: true, message: "Password reset successfully." };
    }
    static async changePassword(userId, data, currentRefreshToken, ip) {
        const user = await prisma_1.prisma.user.findUnique({
            where: { id: userId },
            select: { password: true },
        });
        if (!user || !(await (0, password_1.comparePassword)(data.currentPassword, user.password))) {
            const error = new Error("Current password is incorrect.");
            error.statusCode = 400;
            throw error;
        }
        if (await (0, password_1.comparePassword)(data.newPassword, user.password)) {
            const error = new Error("New password must be different from the current password.");
            error.statusCode = 400;
            throw error;
        }
        const password = await (0, password_1.hashPassword)(data.newPassword);
        const retainedToken = currentRefreshToken
            ? await prisma_1.prisma.refreshToken.findFirst({
                where: {
                    token: hashRefreshToken(currentRefreshToken),
                    userId,
                    expiresAt: { gt: new Date() },
                },
                select: { id: true },
            })
            : null;
        await prisma_1.prisma.$transaction(async (tx) => {
            await tx.user.update({ where: { id: userId }, data: { password } });
            await tx.refreshToken.deleteMany({
                where: {
                    userId,
                    ...(retainedToken ? { id: { not: retainedToken.id } } : {}),
                },
            });
            await audit_service_1.AuditService.log({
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
    static async issueTokenSet(user) {
        const accessToken = (0, jwt_1.signAccessToken)({ userId: user.id, email: user.email });
        const refreshToken = (0, jwt_1.signRefreshToken)({ userId: user.id, email: user.email });
        const expiresAt = new Date();
        expiresAt.setDate(expiresAt.getDate() + 7);
        await prisma_1.prisma.refreshToken.create({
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
    static async register(data, ip) {
        const normalizedEmail = normalizeEmail(data.email);
        const existing = await prisma_1.prisma.user.findUnique({
            where: { email: normalizedEmail },
        });
        if (existing) {
            if (existing.emailVerifiedAt === null) {
                const hashedPassword = await (0, password_1.hashPassword)(data.password);
                const updated = await prisma_1.prisma.user.update({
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
                await email_verification_service_1.EmailVerificationService.sendCodeForUser(updated.id, updated.email);
                return { email: updated.email, requiresVerification: true };
            }
            const error = new Error("An account with this email already exists");
            error.statusCode = 400;
            throw error;
        }
        const hashedPassword = await (0, password_1.hashPassword)(data.password);
        const createdUser = await prisma_1.prisma.user.create({
            data: {
                name: data.name.trim(),
                email: normalizedEmail,
                password: hashedPassword,
                role: client_1.UserRole.USER,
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
            await email_verification_service_1.EmailVerificationService.sendCodeForUser(createdUser.id, createdUser.email);
        }
        catch (error) {
            await prisma_1.prisma.user.delete({ where: { id: createdUser.id } });
            if (error instanceof Error &&
                "statusCode" in error &&
                error.statusCode === 503) {
                const deliveryError = new Error("Email delivery is unavailable. Please try again later.");
                deliveryError.statusCode = 503;
                deliveryError.code = "EMAIL_DELIVERY_UNAVAILABLE";
                throw deliveryError;
            }
            throw error;
        }
        await audit_service_1.AuditService.logSafely({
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
    static async verifyEmail(data) {
        const normalizedEmail = normalizeEmail(data.email);
        const user = await email_verification_service_1.EmailVerificationService.verifyAndMarkEmail(normalizedEmail, data.code);
        return this.issueTokenSet(user);
    }
    static async resendVerification(email) {
        await email_verification_service_1.EmailVerificationService.resendVerification(email);
        return {
            success: true,
            message: "If an account exists, a verification code has been sent.",
        };
    }
    static async login(data) {
        const user = await prisma_1.prisma.user.findUnique({
            where: { email: normalizeEmail(data.email) },
        });
        if (!user) {
            const error = new Error("Invalid email or password");
            error.statusCode = 401;
            throw error;
        }
        const isMatch = await (0, password_1.comparePassword)(data.password, user.password);
        if (!isMatch) {
            const error = new Error("Invalid email or password");
            error.statusCode = 401;
            throw error;
        }
        if (user.accountStatus !== "ACTIVE") {
            const error = new Error("This account cannot sign in");
            error.statusCode = 403;
            error.responseCode = "ACCOUNT_RESTRICTED";
            throw error;
        }
        if (user.emailVerifiedAt === null) {
            try {
                await email_verification_service_1.EmailVerificationService.sendCodeForUser(user.id, user.email);
            }
            catch (error) {
                if (!(error instanceof Error) ||
                    !("statusCode" in error) ||
                    error.statusCode !== 429) {
                    throw error;
                }
            }
            const error = new Error("Email not verified");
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
    static async refreshToken(oldToken) {
        let payload;
        try {
            payload = (0, jwt_1.verifyRefreshToken)(oldToken);
        }
        catch {
            const error = new Error("Invalid or expired refresh token");
            error.statusCode = 401;
            throw error;
        }
        const storedToken = await prisma_1.prisma.refreshToken.findUnique({
            where: { token: hashRefreshToken(oldToken) },
        });
        const user = await prisma_1.prisma.user.findUnique({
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
            const error = new Error("User no longer exists");
            error.statusCode = 401;
            throw error;
        }
        if (user.accountStatus !== "ACTIVE") {
            await prisma_1.prisma.refreshToken.deleteMany({ where: { userId: user.id } });
            const error = new Error("This account cannot sign in");
            error.statusCode = 403;
            error.responseCode = "ACCOUNT_RESTRICTED";
            throw error;
        }
        if (!storedToken || storedToken.expiresAt < new Date()) {
            if (storedToken) {
                await prisma_1.prisma.refreshToken.delete({ where: { id: storedToken.id } });
            }
            const error = new Error("Refresh token expired or revoked");
            error.statusCode = 401;
            throw error;
        }
        await prisma_1.prisma.refreshToken.delete({
            where: { id: storedToken.id },
        });
        const newAccessToken = (0, jwt_1.signAccessToken)({ userId: user.id, email: user.email });
        const newRefreshToken = (0, jwt_1.signRefreshToken)({ userId: user.id, email: user.email });
        const expiresAt = new Date();
        expiresAt.setDate(expiresAt.getDate() + 7);
        await prisma_1.prisma.refreshToken.create({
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
    static async logout(token) {
        if (token) {
            await prisma_1.prisma.refreshToken.deleteMany({
                where: { token: hashRefreshToken(token) },
            });
        }
        return { success: true };
    }
    static async getProfile(userId) {
        const user = await prisma_1.prisma.user.findUnique({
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
            const error = new Error("User not found");
            error.statusCode = 404;
            throw error;
        }
        return user;
    }
    static async updateProfile(userId, data) {
        const user = await prisma_1.prisma.user.update({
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
exports.AuthService = AuthService;
