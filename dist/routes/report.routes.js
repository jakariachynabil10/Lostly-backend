"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const report_controller_1 = require("../controllers/report.controller");
const auth_middleware_1 = require("../middleware/auth.middleware");
const validate_middleware_1 = require("../middleware/validate.middleware");
const upload_middleware_1 = require("../middleware/upload.middleware");
const report_validator_1 = require("../validators/report.validator");
const router = (0, express_1.Router)();
const reportWriteLimiter = (0, express_rate_limit_1.default)({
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
router.post("/upload", auth_middleware_1.authMiddleware, reportWriteLimiter, upload_middleware_1.upload.single("image"), report_controller_1.ReportController.uploadImage);
// Get current user's reports (requires auth)
router.get("/my", auth_middleware_1.authMiddleware, report_controller_1.ReportController.getMyReports);
// Get all reports with filters (public / optional auth)
router.get("/", auth_middleware_1.optionalAuthMiddleware, report_controller_1.ReportController.getAll);
// Get single report by ID (public / optional auth)
router.get("/:id", auth_middleware_1.optionalAuthMiddleware, report_controller_1.ReportController.getById);
// Create report (requires auth)
router.post("/", auth_middleware_1.authMiddleware, reportWriteLimiter, (0, validate_middleware_1.validateRequest)(report_validator_1.createReportSchema), report_controller_1.ReportController.create);
// Update report (requires auth, owner checked in service)
router.put("/:id", auth_middleware_1.authMiddleware, reportWriteLimiter, (0, validate_middleware_1.validateRequest)(report_validator_1.updateReportSchema), report_controller_1.ReportController.update);
// Delete report (requires auth, owner checked in service)
router.delete("/:id", auth_middleware_1.authMiddleware, reportWriteLimiter, report_controller_1.ReportController.delete);
exports.default = router;
