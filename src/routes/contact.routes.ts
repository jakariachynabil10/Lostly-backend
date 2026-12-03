import { Router } from "express";
import rateLimit from "express-rate-limit";
import { ContactController } from "../controllers/contact.controller";
import { validateRequest } from "../middleware/validate.middleware";
import { contactSchema } from "../validators/contact.validator";

const router = Router();

const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many contact requests. Please try again later.",
    errors: [],
  },
});

router.post("/", contactLimiter, validateRequest(contactSchema), ContactController.submit);

export default router;
