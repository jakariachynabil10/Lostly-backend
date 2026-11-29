import { NextFunction, Response } from "express";
import { AuthenticatedRequest } from "../types";
import { AuditService } from "../services/audit.service";
import { auditLogsQuerySchema } from "../validators/audit.validator";

export class AuditController {
  static async getAuditLogs(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const query = auditLogsQuerySchema.parse(req.query);
      const result = await AuditService.getAuditLogs(query);
      res.json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }
}
