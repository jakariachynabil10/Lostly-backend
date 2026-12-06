"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthController = void 0;
const auth_service_1 = require("../services/auth.service");
class AuthController {
    static async register(req, res, next) {
        try {
            const result = await auth_service_1.AuthService.register(req.body, req.ip);
            res.status(201).json({
                success: true,
                message: "Verification code sent",
                data: result,
            });
        }
        catch (error) {
            next(error);
        }
    }
    static async verifyEmail(req, res, next) {
        try {
            const result = await auth_service_1.AuthService.verifyEmail(req.body);
            res.json({
                success: true,
                message: "Email verified successfully",
                data: result,
            });
        }
        catch (error) {
            next(error);
        }
    }
    static async resendVerification(req, res, next) {
        try {
            const result = await auth_service_1.AuthService.resendVerification(req.body.email);
            res.status(200).json({
                success: true,
                message: "If an account exists, a verification code has been sent.",
                data: result,
            });
        }
        catch (error) {
            if (error.statusCode === 429) {
                res.status(429).json({
                    success: false,
                    message: error.message || "Please wait before requesting a new code.",
                    code: error.code,
                    retryAfterSeconds: error.retryAfterSeconds ?? 60,
                    errors: [],
                });
                return;
            }
            next(error);
        }
    }
    static async login(req, res, next) {
        try {
            const result = await auth_service_1.AuthService.login(req.body);
            res.json({
                success: true,
                message: "Login successful",
                data: result,
            });
        }
        catch (error) {
            next(error);
        }
    }
    static async refresh(req, res, next) {
        try {
            const { refreshToken } = req.body;
            const result = await auth_service_1.AuthService.refreshToken(refreshToken);
            res.json({
                success: true,
                data: result,
            });
        }
        catch (error) {
            next(error);
        }
    }
    static async logout(req, res, next) {
        try {
            const { refreshToken } = req.body;
            await auth_service_1.AuthService.logout(refreshToken);
            res.json({
                success: true,
                message: "Logged out successfully",
            });
        }
        catch (error) {
            next(error);
        }
    }
    static async me(req, res, next) {
        try {
            if (!req.user) {
                res
                    .status(401)
                    .json({ success: false, message: "Unauthorized", errors: [] });
                return;
            }
            const user = await auth_service_1.AuthService.getProfile(req.user.id);
            res.json({
                success: true,
                data: user,
            });
        }
        catch (error) {
            next(error);
        }
    }
    static async updateProfile(req, res, next) {
        try {
            if (!req.user) {
                res
                    .status(401)
                    .json({ success: false, message: "Unauthorized", errors: [] });
                return;
            }
            const updated = await auth_service_1.AuthService.updateProfile(req.user.id, req.body);
            res.json({
                success: true,
                message: "Profile updated successfully",
                data: updated,
            });
        }
        catch (error) {
            next(error);
        }
    }
    static async forgotPassword(req, res, next) {
        try {
            const result = await auth_service_1.AuthService.requestPasswordReset(req.body.email);
            res.status(200).json(result);
        }
        catch (error) {
            next(error);
        }
    }
    static async resetPassword(req, res, next) {
        try {
            const result = await auth_service_1.AuthService.resetPassword(req.body);
            res.status(200).json({
                success: true,
                message: result.message,
                data: {},
            });
        }
        catch (error) {
            next(error);
        }
    }
}
exports.AuthController = AuthController;
