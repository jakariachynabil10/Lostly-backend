import { Request, Response, NextFunction } from "express";
import { AuthenticatedRequest } from "../types";
import { CategoryService } from "../services/category.service";
import {
  categoryListQuerySchema,
  createCategorySchema,
  updateCategorySchema,
} from "../validators/category.validator";

export class CategoryController {
  static async getAll(_req: Request, res: Response, next: NextFunction) {
    try {
      const categories = await CategoryService.getAll();
      res.json({ success: true, data: categories });
    } catch (error) {
      next(error);
    }
  }

  static async listAdmin(req: Request, res: Response, next: NextFunction) {
    try {
      const filters = categoryListQuerySchema.parse(req.query);
      const data = await CategoryService.listAdmin(filters);
      res.json({ success: true, message: "Categories loaded", data });
    } catch (error) {
      next(error);
    }
  }

  static async create(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const body = createCategorySchema.parse(req.body);
      const data = await CategoryService.create(
        req.user!.id,
        body.name,
        body.reason,
        req.ip,
      );
      res.status(201).json({ success: true, message: "Category created", data });
    } catch (error) {
      next(error);
    }
  }

  static async update(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const body = updateCategorySchema.parse(req.body);
      const data = await CategoryService.update(
        req.user!.id,
        req.params.id,
        { name: body.name, isActive: body.isActive },
        body.reason,
        req.ip,
      );
      res.json({ success: true, message: "Category updated", data });
    } catch (error) {
      next(error);
    }
  }
}
