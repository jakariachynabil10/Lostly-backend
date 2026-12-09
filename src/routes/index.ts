import { Router } from "express";
import authRoutes from "./auth.routes";
import categoryRoutes from "./category.routes";
import reportRoutes from "./report.routes";
import matchRoutes from "./match.routes";
import dashboardRoutes from "./dashboard.routes";
import notificationRoutes from "./notification.routes";
import claimRoutes from "./claim.routes";
import verificationRoutes from "./verification.routes";
import auditRoutes from "./audit.routes";
import adminRoutes from "./admin.routes";
import trustRoutes from "./trust.routes";
import userRoutes from "./user.routes";
import contactRoutes from "./contact.routes";
import publicRoutes from "./public.routes";

const router = Router();

router.use("/auth", authRoutes);
router.use("/contact", contactRoutes);
router.use("/public", publicRoutes);
router.use("/users", userRoutes);
router.use("/categories", categoryRoutes);
router.use("/reports", reportRoutes);
router.use("/matches", matchRoutes);
router.use("/dashboard", dashboardRoutes);
router.use("/notifications", notificationRoutes);
router.use("/claims", claimRoutes);
router.use("/verification", verificationRoutes);
router.use("/admin/audit-logs", auditRoutes);
router.use("/admin", adminRoutes);
router.use("/", trustRoutes);

export default router;
