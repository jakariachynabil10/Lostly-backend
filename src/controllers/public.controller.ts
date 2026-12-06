import { NextFunction, Request, Response } from "express";
import { PublicService } from "../services/public.service";

export class PublicController {
  static async getStats(_req: Request, res: Response, next: NextFunction) {
    try {
      const stats = await PublicService.getStats();
      res.set("Cache-Control", "public, max-age=60");
      res.json({
        success: true,
        data: stats,
      });
    } catch (error) {
      next(error);
    }
  }
}
