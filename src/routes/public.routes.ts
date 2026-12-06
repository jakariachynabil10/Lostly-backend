import { Router } from "express";
import rateLimit from "express-rate-limit";
import { PublicController } from "../controllers/public.controller";

const router = Router();

const publicStatsLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many requests. Please try again later.",
    errors: [],
  },
});

router.get("/stats", publicStatsLimiter, PublicController.getStats);

export default router;
