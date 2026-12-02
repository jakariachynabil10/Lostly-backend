import { Router } from "express";
import { UserController } from "../controllers/user.controller";
import { authMiddleware } from "../middleware/auth.middleware";
import { validateRequest } from "../middleware/validate.middleware";
import { changePasswordSchema } from "../validators/auth.validator";

const router = Router();

router.patch(
  "/me/password",
  authMiddleware,
  validateRequest(changePasswordSchema),
  UserController.changePassword,
);

export default router;
