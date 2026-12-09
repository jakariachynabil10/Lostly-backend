"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.changePasswordSchema = exports.resetPasswordSchema = exports.forgotPasswordSchema = exports.updateProfileSchema = exports.refreshTokenSchema = exports.resendVerificationSchema = exports.verifyEmailSchema = exports.loginSchema = exports.registerSchema = void 0;
const zod_1 = require("zod");
const emailSchema = zod_1.z
    .string()
    .trim()
    .transform((value) => value.toLowerCase())
    .pipe(zod_1.z.string().email("Invalid email address"));
exports.registerSchema = zod_1.z.object({
    name: zod_1.z.string().trim().min(2, "Name must be at least 2 characters long").max(100),
    email: emailSchema,
    password: zod_1.z.string().min(6, "Password must be at least 6 characters long"),
}).strip();
exports.loginSchema = zod_1.z.object({
    email: emailSchema,
    password: zod_1.z.string().min(1, "Password is required"),
});
exports.verifyEmailSchema = zod_1.z.object({
    email: emailSchema,
    code: zod_1.z.string().regex(/^\d{6}$/, "Verification code must be 6 digits"),
});
exports.resendVerificationSchema = zod_1.z.object({
    email: emailSchema,
});
exports.refreshTokenSchema = zod_1.z.object({
    refreshToken: zod_1.z.string().min(10, "Valid refresh token required"),
});
exports.updateProfileSchema = zod_1.z.object({
    name: zod_1.z.string().min(2, "Name must be at least 2 characters long").optional(),
    profileImage: zod_1.z.string().url().nullable().optional(),
}).strip();
exports.forgotPasswordSchema = zod_1.z.object({
    email: emailSchema,
});
exports.resetPasswordSchema = zod_1.z.object({
    token: zod_1.z.string(),
    newPassword: zod_1.z.string().min(6, "Password must be at least 6 characters long"),
});
exports.changePasswordSchema = zod_1.z.object({
    currentPassword: zod_1.z.string().min(1, "Current password is required"),
    newPassword: zod_1.z.string().min(6, "Password must be at least 6 characters long"),
});
