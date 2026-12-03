import { NextFunction, Response } from "express";
import { AuthenticatedRequest } from "../types";
import { StaffReportService } from "../services/staff-report.service";
import {
  staffReportActionSchema,
  staffReportListSchema,
} from "../validators/staff-report.validator";

export class StaffReportController {
  static async list(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const filters = staffReportListSchema.parse(req.query);
      const data = await StaffReportService.list(filters, req.user!.role);
      res.json({ success: true, message: "Reports loaded", data });
    } catch (error) {
      next(error);
    }
  }

  static async getById(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const data = await StaffReportService.getById(req.params.id, req.user!.role);
      res.json({ success: true, message: "Report loaded", data });
    } catch (error) {
      next(error);
    }
  }

  static async update(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const input = staffReportActionSchema.parse(req.body);
      const data = await StaffReportService.update(
        req.user!.id,
        req.user!.role,
        req.params.id,
        input,
        req.ip,
      );
      res.json({ success: true, message: "Report updated", data });
    } catch (error) {
      next(error);
    }
  }
}
