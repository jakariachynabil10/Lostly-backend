import { NextFunction, Response } from "express";
import { AuthenticatedRequest } from "../types";
import { StaffClaimService } from "../services/staff-claim.service";
import {
  staffClaimActionSchema,
  staffClaimListSchema,
} from "../validators/staff-claim.validator";

export class StaffClaimController {
  static async list(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const filters = staffClaimListSchema.parse(req.query);
      const data = await StaffClaimService.list(filters, req.user!.role);
      res.json({ success: true, message: "Claims loaded", data });
    } catch (error) {
      next(error);
    }
  }

  static async getById(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const data = await StaffClaimService.getById(
        req.params.id,
        req.user!.id,
        req.user!.role,
        req.ip,
      );
      res.json({ success: true, message: "Claim loaded", data });
    } catch (error) {
      next(error);
    }
  }

  static async update(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const body = staffClaimActionSchema.parse(req.body);
      const data = await StaffClaimService.forceCancel(
        req.user!.id,
        req.params.id,
        body.reason,
        req.ip,
      );
      res.json({ success: true, message: "Claim cancelled", data });
    } catch (error) {
      next(error);
    }
  }
}
