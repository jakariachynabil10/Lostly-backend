import { NextFunction, Response } from "express";
import { AuthenticatedRequest } from "../types";
import { AuthService } from "../services/auth.service";

export class UserController {
  static async changePassword(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await AuthService.changePassword(
        req.user!.id,
        req.body,
        req.get("x-refresh-token"),
        req.ip,
      );
      res.json({
        success: true,
        message: result.message,
        data: {},
      });
    } catch (error) {
      next(error);
    }
  }
}
