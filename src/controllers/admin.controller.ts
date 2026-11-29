import { AccountStatus, UserRole } from "@prisma/client";
import { NextFunction, Response } from "express";
import { AuthenticatedRequest } from "../types";
import { AdminService } from "../services/admin.service";

export class AdminController {
  static async updateAccountStatus(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const updated = await AdminService.updateAccountStatus(
        req.user!.id,
        req.params.id,
        req.body.accountStatus as AccountStatus,
        req.body.reason,
        req.ip,
      );
      res.json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }

  static async updateRole(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const updated = await AdminService.updateRole(
        req.user!.id,
        req.params.id,
        req.body.role as UserRole,
        req.body.reason,
        req.ip,
      );
      res.json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }
}
