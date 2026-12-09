import { Router } from "express";
import rateLimit from "express-rate-limit";
import { UserController } from "../controllers/user.controller";
import { authMiddleware } from "../middleware/auth.middleware";
import { validateRequest } from "../middleware/validate.middleware";
import { changePasswordSchema } from "../validators/auth.validator";

const router = Router();

const passwordChangeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: {
    success: false,
    message: "Too many password change attempts. Please try again later.",
    errors: [],
  },
  standardHeaders: true,
  legacyHeaders: false,
});

router.patch(
  "/me/password",
  authMiddleware,
  passwordChangeLimiter,
  validateRequest(changePasswordSchema),
  UserController.changePassword,
);

export default router;
