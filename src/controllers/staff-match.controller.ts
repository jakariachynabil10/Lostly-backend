import { NextFunction, Response } from "express";
import { AuthenticatedRequest } from "../types";
import { StaffMatchService } from "../services/staff-match.service";
import {
  adminMatchActionSchema,
  recomputeMatchesSchema,
  staffMatchListSchema,
} from "../validators/staff-match.validator";

export class StaffMatchController {
  static async list(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const filters = staffMatchListSchema.parse(req.query);
      const data = await StaffMatchService.list(filters, req.user!.role);
      res.json({ success: true, message: "Matches loaded", data });
    } catch (error) {
      next(error);
    }
  }

  static async update(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const body = adminMatchActionSchema.parse(req.body);
      const data = await StaffMatchService.update(
        req.user!.id,
        req.params.id,
        body,
        req.ip,
      );
      res.json({ success: true, message: "Match updated", data });
    } catch (error) {
      next(error);
    }
  }

  static async recompute(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const body = recomputeMatchesSchema.parse(req.body);
      const data = await StaffMatchService.recompute(
        req.user!.id,
        req.params.id,
        body.reason,
        req.ip,
      );
      res.json({ success: true, message: "Matches recomputed", data });
    } catch (error) {
      next(error);
    }
  }
}
