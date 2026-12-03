import { NextFunction, Request, Response } from "express";
import { AnalyticsService } from "../services/analytics.service";
import { analyticsQuerySchema } from "../validators/analytics.validator";

export class AnalyticsController {
  static async get(req: Request, res: Response, next: NextFunction) {
    try {
      const { range } = analyticsQuerySchema.parse(req.query);
      const data = await AnalyticsService.get(range);
      res.json({ success: true, message: "Analytics loaded", data });
    } catch (error) {
      next(error);
    }
  }
}
