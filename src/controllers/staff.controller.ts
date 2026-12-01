import { NextFunction, Response } from "express";
import { AuthenticatedRequest } from "../types";
import { StaffService } from "../services/staff.service";
import { staffUsersQuerySchema } from "../validators/trust.validator";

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

  static async listUsers(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const query = staffUsersQuerySchema.parse(req.query);
      const data = await StaffService.listUsers(
        query,
        req.user!.role,
      );
      res.json({ success: true, message: "Staff users loaded", data });
    } catch (error) {
      next(error);
    }
  }

  static async getUser(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const query = staffUsersQuerySchema
        .pick({ page: true, pageSize: true })
        .parse(req.query);
      const data = await StaffService.getUser(
        req.params.id,
        query.page,
        query.pageSize,
        req.user!.role,
      );
      res.json({ success: true, message: "Staff user loaded", data });
    } catch (error) {
      next(error);
    }
  }
}
