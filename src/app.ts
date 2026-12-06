import express from "express";
import cors from "cors";
import helmet from "helmet";
import path from "path";
import apiRoutes from "./routes";
import { errorHandler } from "./middleware/error.middleware";
import { ENV } from "./config/env";
import { prisma } from "./prisma";
import { productionRequestLogger } from "./middleware/request-logger.middleware";
import rateLimit from "express-rate-limit";

export const app = express();

function parseTrustProxy(value: string): boolean | number | string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.toLowerCase() === "false") return false;
  if (trimmed.toLowerCase() === "true") return true;
  if (/^\d+$/.test(trimmed)) return Number.parseInt(trimmed, 10);
  return trimmed;
}

export function getAllowedCorsOrigins(
  frontendUrl: string = ENV.FRONTEND_URL,
  corsOrigins: string = ENV.CORS_ORIGINS,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): string[] {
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

app.set("trust proxy", parseTrustProxy(ENV.TRUST_PROXY));

// Security headers
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  }),
);

// CORS configuration
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (same-origin, curl, server-to-server)
      if (!origin) return callback(null, true);
      const allowedOrigins = getAllowedCorsOrigins();
      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Refresh-Token"],
  }),
);

// Body parser
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

const writeLimiter = rateLimit({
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
app.use(writeLimiter);

app.use(productionRequestLogger);

// Static uploads serving
const uploadsDir = path.resolve(__dirname, "../uploads");
app.use("/uploads", express.static(uploadsDir));

// Health check
app.get("/api/health", (_req, res) => {
  res.json({
    status: "healthy",
    timestamp: new Date().toISOString(),
    version: "1.0.0",
  });
});

app.get("/api/ready", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "ready", database: "connected" });
  } catch {
    res.status(503).json({ status: "not_ready", database: "disconnected" });
  }
});

// Mount API routes
app.use("/api", apiRoutes);

// 404 handler
app.use((_req, res) => {
  res.status(404).json({
    success: false,
    message: "Endpoint not found",
    errors: [],
  });
});

// Centralized error handler
app.use(errorHandler);
