import { Router } from "express";
import { UserRole } from "@prisma/client";
import { AdminController } from "../controllers/admin.controller";
import { CategoryController } from "../controllers/category.controller";
import { StaffController } from "../controllers/staff.controller";
import { StaffMatchController } from "../controllers/staff-match.controller";
import { authMiddleware, requireRole } from "../middleware/auth.middleware";
import { validateRequest } from "../middleware/validate.middleware";
import {
  accountStatusSchema,
  adminUserParamsSchema,
  userRoleSchema,
} from "../validators/admin.validator";
import {
  categoryListQuerySchema,
  categoryParamsSchema,
  createCategorySchema,
  updateCategorySchema,
} from "../validators/category.validator";
import {
  adminMatchActionSchema,
  recomputeMatchesSchema,
  staffMatchParamsSchema,
} from "../validators/staff-match.validator";
import { AnalyticsController } from "../controllers/analytics.controller";
import { analyticsQuerySchema } from "../validators/analytics.validator";
import { SettingsController } from "../controllers/settings.controller";
import { updateSettingsSchema } from "../validators/settings.validator";

const router = Router();

router.use(authMiddleware, requireRole(UserRole.ADMIN));
router.get("/stats", StaffController.getAdminStats);
router.get(
  "/analytics",
  validateRequest(analyticsQuerySchema, "query"),
  AnalyticsController.get,
);
router.get("/settings", SettingsController.get);
router.patch(
  "/settings",
  validateRequest(updateSettingsSchema),
  SettingsController.update,
);
router.patch(
  "/matches/:id",
  validateRequest(staffMatchParamsSchema, "params"),
  validateRequest(adminMatchActionSchema),
  StaffMatchController.update,
);
router.post(
  "/reports/:id/recompute-matches",
  validateRequest(staffMatchParamsSchema, "params"),
  validateRequest(recomputeMatchesSchema),
  StaffMatchController.recompute,
);
router.get("/categories", validateRequest(categoryListQuerySchema, "query"), CategoryController.listAdmin);
router.post("/categories", validateRequest(createCategorySchema), CategoryController.create);
router.patch(
  "/categories/:id",
  validateRequest(categoryParamsSchema, "params"),
  validateRequest(updateCategorySchema),
  CategoryController.update,
);
router.patch(
  "/users/:id/account-status",
  validateRequest(adminUserParamsSchema, "params"),
  validateRequest(accountStatusSchema),
  AdminController.updateAccountStatus,
);
router.patch(
  "/users/:id/role",
  validateRequest(adminUserParamsSchema, "params"),
  validateRequest(userRoleSchema),
  AdminController.updateRole,
);

export default router;
