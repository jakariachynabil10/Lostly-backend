import { NextFunction, Response } from "express";
import { AuthenticatedRequest } from "../types";
import { StaffService } from "../services/staff.service";
import {
  createStaffNoteSchema,
  staffNotesQuerySchema,
  staffTrustOverviewQuerySchema,
  staffUsersQuerySchema,
} from "../validators/trust.validator";
import { StaffNoteService } from "../services/staff-note.service";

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

  static async listNotes(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const filters = staffNotesQuerySchema.parse(req.query);
      const data = await StaffNoteService.list(filters);
      res.json({ success: true, message: "Staff notes loaded", data });
    } catch (error) {
      next(error);
    }
  }

  static async getTrustOverview(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const filters = staffTrustOverviewQuerySchema.parse(req.query);
      const data = await StaffService.getTrustOverview(filters, req.user!.role);
      res.json({ success: true, message: "Trust overview loaded", data });
    } catch (error) {
      next(error);
    }
  }

  static async addNote(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const body = createStaffNoteSchema.parse(req.body);
      const note = await StaffNoteService.add(
        req.user!.id,
        body.targetType,
        body.targetId,
        body.body,
        req.ip,
      );
      res.status(201).json({
        success: true,
        message: "Staff note added",
        data: note,
      });
    } catch (error) {
      next(error);
    }
  }
}
