import { NextFunction, Response } from "express";
import { AuthenticatedRequest } from "../types";
import { SettingsService } from "../services/settings.service";
import { updateSettingsSchema } from "../validators/settings.validator";

export class SettingsController {
  static async get(_req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const data = await SettingsService.getSettings();
      res.json({ success: true, message: "System settings loaded", data });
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
      const body = updateSettingsSchema.parse(req.body);
      const data = await SettingsService.update(
        req.user!.id,
        body.settings,
        body.reason,
        req.ip,
      );
      res.json({ success: true, message: "System settings updated", data });
    } catch (error) {
      next(error);
    }
  }
}
