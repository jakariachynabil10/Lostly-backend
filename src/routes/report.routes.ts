import { Router } from "express";
import rateLimit from "express-rate-limit";
import { ReportController } from "../controllers/report.controller";
import { authMiddleware, optionalAuthMiddleware } from "../middleware/auth.middleware";
import { validateRequest } from "../middleware/validate.middleware";
import { upload } from "../middleware/upload.middleware";
import { createReportSchema, updateReportSchema } from "../validators/report.validator";

const router = Router();

const reportWriteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: {
    success: false,
    message: "Too many report submissions. Please try again later.",
    errors: [],
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// Upload image (requires auth)
router.post(
  "/upload",
  authMiddleware,
  reportWriteLimiter,
  upload.single("image"),
  ReportController.uploadImage
);

// Get current user's reports (requires auth)
router.get("/my", authMiddleware, ReportController.getMyReports);

// Get all reports with filters (public / optional auth)
router.get("/", optionalAuthMiddleware, ReportController.getAll);

// Get single report by ID (public / optional auth)
router.get("/:id", optionalAuthMiddleware, ReportController.getById);

// Create report (requires auth)
router.post(
  "/",
  authMiddleware,
  reportWriteLimiter,
  validateRequest(createReportSchema),
  ReportController.create
);

// Update report (requires auth, owner checked in service)
router.put(
  "/:id",
  authMiddleware,
  reportWriteLimiter,
  validateRequest(updateReportSchema),
  ReportController.update
);

// Delete report (requires auth, owner checked in service)
router.delete("/:id", authMiddleware, reportWriteLimiter, ReportController.delete);

export default router;
