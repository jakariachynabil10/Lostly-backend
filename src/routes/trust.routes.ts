import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { UserRole } from "@prisma/client";
import { authMiddleware, requireRole } from "../middleware/auth.middleware";
import { validateRequest } from "../middleware/validate.middleware";
import { TrustController } from "../controllers/trust.controller";
import { StaffController } from "../controllers/staff.controller";
import { StaffReportController } from "../controllers/staff-report.controller";
import { StaffClaimController } from "../controllers/staff-claim.controller";
import { StaffMatchController } from "../controllers/staff-match.controller";
import {
  adminTrustReviewSchema,
  adminTrustStatusSchema,
  createStaffNoteSchema,
  reportUserSchema,
  reportUserParamsSchema,
  suspiciousActivityParamsSchema,
  suspiciousActivityQuerySchema,
  suspiciousActivityReviewSchema,
  staffNotesQuerySchema,
  staffTrustOverviewQuerySchema,
  staffUserParamsSchema,
  staffUsersQuerySchema,
  trustHistoryQuerySchema,
  trustUserParamsSchema,
} from "../validators/trust.validator";
import {
  staffReportActionSchema,
  staffReportListSchema,
  staffReportParamsSchema,
} from "../validators/staff-report.validator";
import {
  staffClaimActionSchema,
  staffClaimListSchema,
  staffClaimParamsSchema,
} from "../validators/staff-claim.validator";
import { staffMatchListSchema } from "../validators/staff-match.validator";

const router = Router();
const reportLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
});

router.get(
  "/staff/reports",
  authMiddleware,
  requireRole(UserRole.MODERATOR, UserRole.ADMIN),
  validateRequest(staffReportListSchema, "query"),
  StaffReportController.list,
);
router.get(
  "/staff/reports/:id",
  authMiddleware,
  requireRole(UserRole.MODERATOR, UserRole.ADMIN),
  validateRequest(staffReportParamsSchema, "params"),
  StaffReportController.getById,
);
router.patch(
  "/staff/reports/:id",
  authMiddleware,
  requireRole(UserRole.MODERATOR, UserRole.ADMIN),
  validateRequest(staffReportParamsSchema, "params"),
  validateRequest(staffReportActionSchema),
  StaffReportController.update,
);
router.get(
  "/staff/claims",
  authMiddleware,
  requireRole(UserRole.MODERATOR, UserRole.ADMIN),
  validateRequest(staffClaimListSchema, "query"),
  StaffClaimController.list,
);
router.get(
  "/staff/claims/:id",
  authMiddleware,
  requireRole(UserRole.MODERATOR, UserRole.ADMIN),
  validateRequest(staffClaimParamsSchema, "params"),
  StaffClaimController.getById,
);
router.patch(
  "/staff/claims/:id",
  authMiddleware,
  requireRole(UserRole.MODERATOR, UserRole.ADMIN),
  validateRequest(staffClaimParamsSchema, "params"),
  validateRequest(staffClaimActionSchema),
  StaffClaimController.update,
);
router.get(
  "/staff/matches",
  authMiddleware,
  requireRole(UserRole.MODERATOR, UserRole.ADMIN),
  validateRequest(staffMatchListSchema, "query"),
  StaffMatchController.list,
);

router.get(
  "/staff/overview",
  authMiddleware,
  requireRole(UserRole.MODERATOR, UserRole.ADMIN),
  StaffController.getOverview,
);
router.get(
  "/staff/users",
  authMiddleware,
  requireRole(UserRole.MODERATOR, UserRole.ADMIN),
  validateRequest(staffUsersQuerySchema, "query"),
  StaffController.listUsers,
);
router.get(
  "/staff/trust-overview",
  authMiddleware,
  requireRole(UserRole.MODERATOR, UserRole.ADMIN),
  validateRequest(staffTrustOverviewQuerySchema, "query"),
  StaffController.getTrustOverview,
);
router.get(
  "/staff/users/:id",
  authMiddleware,
  requireRole(UserRole.MODERATOR, UserRole.ADMIN),
  validateRequest(staffUserParamsSchema, "params"),
  validateRequest(staffUsersQuerySchema.pick({ page: true, pageSize: true }), "query"),
  StaffController.getUser,
);
router.get(
  "/staff/notes",
  authMiddleware,
  requireRole(UserRole.MODERATOR, UserRole.ADMIN),
  validateRequest(staffNotesQuerySchema, "query"),
  StaffController.listNotes,
);
router.post(
  "/staff/notes",
  authMiddleware,
  requireRole(UserRole.MODERATOR, UserRole.ADMIN),
  validateRequest(createStaffNoteSchema),
  StaffController.addNote,
);

router.get("/trust/me", authMiddleware, TrustController.getMe);
router.get(
  "/trust/:userId/history",
  authMiddleware,
  requireRole(UserRole.MODERATOR, UserRole.ADMIN),
  validateRequest(trustUserParamsSchema, "params"),
  validateRequest(trustHistoryQuerySchema, "query"),
  TrustController.getHistory,
);
router.get(
  "/trust/:userId",
  authMiddleware,
  validateRequest(trustUserParamsSchema, "params"),
  TrustController.getUser,
);

router.post(
  "/users/:id/report",
  authMiddleware,
  reportLimiter,
  validateRequest(reportUserParamsSchema, "params"),
  validateRequest(reportUserSchema),
  TrustController.reportUser,
);

router.get(
  "/staff/suspicious-activities",
  authMiddleware,
  requireRole(UserRole.MODERATOR, UserRole.ADMIN),
  validateRequest(suspiciousActivityQuerySchema, "query"),
  TrustController.listActivities,
);
router.get(
  "/staff/suspicious-activities/:id",
  authMiddleware,
  requireRole(UserRole.MODERATOR, UserRole.ADMIN),
  validateRequest(suspiciousActivityParamsSchema, "params"),
  TrustController.getActivity,
);
router.post(
  "/staff/suspicious-activities/:id/review",
  authMiddleware,
  requireRole(UserRole.MODERATOR, UserRole.ADMIN),
  validateRequest(suspiciousActivityParamsSchema, "params"),
  validateRequest(suspiciousActivityReviewSchema),
  TrustController.reviewActivity,
);

router.post(
  "/admin/trust/review",
  authMiddleware,
  requireRole(UserRole.ADMIN),
  validateRequest(adminTrustReviewSchema),
  TrustController.adminReview,
);
router.patch(
  "/admin/trust/:userId",
  authMiddleware,
  requireRole(UserRole.ADMIN),
  validateRequest(trustUserParamsSchema, "params"),
  validateRequest(adminTrustStatusSchema),
  TrustController.adminSetStatus,
);

export default router;
