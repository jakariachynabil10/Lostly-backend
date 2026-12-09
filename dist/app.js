"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.app = void 0;
exports.getAllowedCorsOrigins = getAllowedCorsOrigins;
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const helmet_1 = __importDefault(require("helmet"));
const path_1 = __importDefault(require("path"));
const routes_1 = __importDefault(require("./routes"));
const error_middleware_1 = require("./middleware/error.middleware");
const env_1 = require("./config/env");
const prisma_1 = require("./prisma");
const request_logger_middleware_1 = require("./middleware/request-logger.middleware");
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
exports.app = (0, express_1.default)();
function parseTrustProxy(value) {
    const trimmed = value.trim();
    if (!trimmed || trimmed.toLowerCase() === "false")
        return false;
    if (trimmed.toLowerCase() === "true")
        return true;
    if (/^\d+$/.test(trimmed))
        return Number.parseInt(trimmed, 10);
    return trimmed;
}
function getAllowedCorsOrigins(frontendUrl = env_1.ENV.FRONTEND_URL, corsOrigins = env_1.ENV.CORS_ORIGINS, nodeEnv = process.env.NODE_ENV) {
    const configured = [
        frontendUrl,
        ...corsOrigins.split(","),
        ...(nodeEnv !== "production"
            ? ["http://localhost:3000", "http://127.0.0.1:3000"]
            : []),
    ]
        .map((origin) => origin.trim())
        .filter((origin) => Boolean(origin) && origin !== "*");
    return Array.from(new Set(configured));
}
exports.app.set("trust proxy", parseTrustProxy(env_1.ENV.TRUST_PROXY));
// Security headers
exports.app.use((0, helmet_1.default)({
    crossOriginResourcePolicy: { policy: "cross-origin" },
}));
// CORS configuration
exports.app.use((0, cors_1.default)({
    origin: (origin, callback) => {
        // Allow requests with no origin (same-origin, curl, server-to-server)
        if (!origin)
            return callback(null, true);
        const allowedOrigins = getAllowedCorsOrigins();
        if (allowedOrigins.includes(origin)) {
            return callback(null, true);
        }
        return callback(null, false);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Refresh-Token"],
}));
// Body parser
exports.app.use(express_1.default.json({ limit: "1mb" }));
exports.app.use(express_1.default.urlencoded({ extended: true, limit: "1mb" }));
const writeLimiter = (0, express_rate_limit_1.default)({
    windowMs: 15 * 60 * 1000,
    limit: 100,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: (req) => !["POST", "PUT", "PATCH", "DELETE"].includes(req.method),
    message: {
        success: false,
        message: "Too many write requests. Please try again later.",
        errors: [],
    },
});
exports.app.use(writeLimiter);
exports.app.use(request_logger_middleware_1.productionRequestLogger);
// Static uploads serving
const uploadsDir = path_1.default.resolve(__dirname, "../uploads");
exports.app.use("/uploads", express_1.default.static(uploadsDir));
// Health check
exports.app.get("/api/health", (_req, res) => {
    res.json({
        status: "healthy",
        timestamp: new Date().toISOString(),
        version: "1.0.0",
    });
});
exports.app.get("/api/ready", async (_req, res) => {
    try {
        await prisma_1.prisma.$queryRaw `SELECT 1`;
        res.json({ status: "ready", database: "connected" });
    }
    catch {
        res.status(503).json({ status: "not_ready", database: "disconnected" });
    }
});
// Mount API routes
exports.app.use("/api", routes_1.default);
// 404 handler
exports.app.use((_req, res) => {
    res.status(404).json({
        success: false,
        message: "Endpoint not found",
        errors: [],
    });
});
// Centralized error handler
exports.app.use(error_middleware_1.errorHandler);
