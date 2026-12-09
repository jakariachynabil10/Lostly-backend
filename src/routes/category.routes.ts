import { Router } from "express";
import { CategoryController } from "../controllers/category.controller";

const router = Router();

router.get("/", (_req, res, next) => {
 res.set("Cache-Control", "public, max-age=300");
 next();
}, CategoryController.getAll);

export default router;
