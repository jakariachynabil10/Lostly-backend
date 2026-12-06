"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.authMiddleware = authMiddleware;
exports.optionalAuthMiddleware = optionalAuthMiddleware;
exports.requireRole = requireRole;
const jwt_1 = require("../utils/jwt");
const prisma_1 = require("../prisma");
async function authMiddleware(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        res.status(401).json({
            success: false,
            message: "Authorization token missing or invalid format",
            errors: [],
        });
        return;
    }
    const token = authHeader.split(" ")[1];
    let payload;
    try {
        payload = (0, jwt_1.verifyAccessToken)(token);
    }
    catch (error) {
        if (error instanceof Error && error.name === "TokenExpiredError") {
            res.status(401).json({
                success: false,
                message: "Session token has expired. Please refresh token.",
                errors: [],
            });
            return;
        }
        res.status(401).json({
            success: false,
            message: "Invalid authentication token",
            errors: [],
        });
        return;
    }
    let user;
    try {
        user = await prisma_1.prisma.user.findUnique({
            where: { id: payload.userId },
            select: {
                id: true,
                email: true,
                name: true,
                profileImage: true,
                role: true,
                accountStatus: true,
                trustStatus: true,
            },
        });
    }
    catch (error) {
        next(error);
        return;
    }
    if (!user) {
        res.status(401).json({
            success: false,
            message: "User associated with this token no longer exists",
            errors: [],
        });
        return;
    }
    if (user.accountStatus !== "ACTIVE") {
        res.status(403).json({
            success: false,
            code: "ACCOUNT_RESTRICTED",
            message: "This account is currently unavailable. Please contact support.",
            errors: [],
        });
        return;
    }
    req.user = user;
    next();
}
async function optionalAuthMiddleware(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return next();
    }
    const token = authHeader.split(" ")[1];
    let payload;
    try {
        payload = (0, jwt_1.verifyAccessToken)(token);
    }
    catch {
        return next();
    }
    try {
        const user = await prisma_1.prisma.user.findUnique({
            where: { id: payload.userId },
            select: {
                id: true,
                email: true,
                name: true,
                profileImage: true,
                role: true,
                accountStatus: true,
                trustStatus: true,
            },
        });
        if (user) {
            if (user.accountStatus !== "ACTIVE") {
                res.status(403).json({
                    success: false,
                    code: "ACCOUNT_RESTRICTED",
                    message: "This account is currently unavailable. Please contact support.",
                    errors: [],
                });
                return;
            }
            req.user = user;
        }
    }
    catch (error) {
        next(error);
        return;
    }
    next();
}
function requireRole(...roles) {
    return (req, res, next) => {
        if (!req.user) {
            res.status(401).json({
                success: false,
                message: "Unauthorized",
                errors: [],
            });
            return;
        }
        if (!roles.includes(req.user.role)) {
            res.status(403).json({
                success: false,
                message: "You do not have permission to perform this action",
                errors: [],
            });
            return;
        }
        next();
    };
}
