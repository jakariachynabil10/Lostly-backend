import { Router } from "express";
import { UserRole } from "@prisma/client";
import { AdminController } from "../controllers/admin.controller";
import { StaffController } from "../controllers/staff.controller";
import { authMiddleware, requireRole } from "../middleware/auth.middleware";
import { validateRequest } from "../middleware/validate.middleware";
import {
  accountStatusSchema,
  adminUserParamsSchema,
  userRoleSchema,
} from "../validators/admin.validator";

const router = Router();

router.use(authMiddleware, requireRole(UserRole.ADMIN));
router.get("/stats", StaffController.getAdminStats);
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
