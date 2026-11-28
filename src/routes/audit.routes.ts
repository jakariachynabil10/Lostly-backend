import { Router } from "express";
import { UserRole } from "@prisma/client";
import { AuditController } from "../controllers/audit.controller";
import { authMiddleware, requireRole } from "../middleware/auth.middleware";
import { validateRequest } from "../middleware/validate.middleware";
import { auditLogsQuerySchema } from "../validators/audit.validator";

const router = Router();

router.use(authMiddleware, requireRole(UserRole.ADMIN));
router.get(
  "/",
  validateRequest(auditLogsQuerySchema, "query"),
  AuditController.getAuditLogs,
);

export default router;
