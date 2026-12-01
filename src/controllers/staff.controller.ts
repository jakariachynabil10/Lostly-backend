import { NextFunction, Response } from "express";
import { AuthenticatedRequest } from "../types";
import { StaffService } from "../services/staff.service";

export class StaffController {
  static async getOverview(
    _req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const data = await StaffService.getOverview();
      res.json({ success: true, message: "Staff overview loaded", data });
    } catch (error) {
      next(error);
    }
  }

  static async getAdminStats(
    _req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const data = await StaffService.getAdminStats();
      res.json({ success: true, message: "Admin statistics loaded", data });
    } catch (error) {
      next(error);
    }
  }
}
