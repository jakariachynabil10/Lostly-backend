import { NextFunction, Response } from "express";
import { AuthenticatedRequest } from "../types";
import { TrustService } from "../services/trust.service";
import { SuspiciousActivityService } from "../services/suspicious-activity.service";
import { prisma } from "../prisma";
import { AppError } from "../middleware/error.middleware";
import { AuditService } from "../services/audit.service";
import { SuspiciousActivityStatus, SuspiciousActivityRisk, SuspiciousActivityType, TrustStatus } from "@prisma/client";

export class TrustController {
  static async getMe(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const result = await TrustService.getOwnerStatus(req.user!.id);
      res.json({ success: true, data: result });
    } catch (error) { next(error); }
  }

  static async getUser(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.params.userId;
      if (req.user!.id === userId) {
        const result = await TrustService.getOwnerStatus(userId);
        res.json({ success: true, data: result });
        return;
      }

      if (req.user!.role === "MODERATOR" || req.user!.role === "ADMIN") {
        const [user, active] = await Promise.all([
          prisma.user.findUnique({
            where: { id: userId },
            select: { trustStatus: true, trustScore: true },
          }),
          prisma.suspiciousActivity.count({
            where: {
              userId,
              status: {
                in: [
                  SuspiciousActivityStatus.OPEN,
                  SuspiciousActivityStatus.UNDER_REVIEW,
                  SuspiciousActivityStatus.ESCALATED,
                ],
              },
            },
          }),
        ]);
        if (!user) {
          const err: AppError = new Error("User not found");
          err.statusCode = 404;
          throw err;
        }
        res.json({
          success: true,
          data: {
            status: user.trustStatus,
            score: user.trustScore,
            activeActivityCount: active,
          },
        });
        return;
      }

      const sharedClaim = await prisma.claim.findFirst({
        where: {
          OR: [
            { claimantId: req.user!.id, finderId: userId },
            { finderId: req.user!.id, claimantId: userId },
          ],
        },
        select: { id: true },
      });
      if (!sharedClaim) {
        const err: AppError = new Error("Forbidden");
        err.statusCode = 403;
        throw err;
      }
      const badge = await TrustService.getPublicBadge(userId);
      res.json({ success: true, data: badge });
    } catch (error) { next(error); }
  }

  static async getHistory(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      if (req.user!.id === req.params.userId) {
        const err: AppError = new Error("Staff cannot access trust history for their own account");
        err.statusCode = 403;
        throw err;
      }
      const page = Number(req.query.page) || 1;
      const limit = Number(req.query.limit) || 25;
      const [items, total] = await Promise.all([
        prisma.userTrustHistory.findMany({
          where: { userId: req.params.userId },
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * limit,
          take: limit,
        }),
        prisma.userTrustHistory.count({ where: { userId: req.params.userId } }),
      ]);
      res.json({ success: true, data: { items, total, page, limit, totalPages: Math.ceil(total / limit) } });
    } catch (error) { next(error); }
  }

  static async reportUser(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { claimId, reason, details } = req.body;
      if (req.user!.trustStatus === TrustStatus.FRAUD) {
        const err: AppError = new Error("Restricted accounts cannot create reports");
        err.statusCode = 403;
        throw err;
      }
      const claim = await prisma.claim.findUnique({
        where: { id: claimId },
        select: { claimantId: true, finderId: true },
      });
      if (!claim) {
        const err: AppError = new Error("Claim not found");
        err.statusCode = 404;
        throw err;
      }
      if (req.user!.id !== claim.claimantId && req.user!.id !== claim.finderId) {
        const err: AppError = new Error("Only claim participants can report a user");
        err.statusCode = 403;
        throw err;
      }
      const reportedUserId =
        req.user!.id === claim.claimantId ? claim.finderId : claim.claimantId;
      if (reportedUserId === req.params.id) {
        const existingReport = await prisma.userReport.findFirst({
          where: {
            reporterId: req.user!.id,
            reportedUserId,
            claimId,
          },
          select: { id: true },
        });
        if (existingReport) {
          const err: AppError = new Error(
            "You have already reported this user for this claim.",
          );
          err.statusCode = 409;
          throw err;
        }
        await prisma.$transaction(async (tx) => {
          await tx.userReport.create({
            data: {
              reporterId: req.user!.id,
              reportedUserId,
              claimId,
              reason,
              details,
            },
          });
          await AuditService.log({
            actorId: req.user!.id,
            action: "USER_REPORTED",
            targetType: "USER",
            targetId: reportedUserId,
            description: reason,
            metadata: { claimId },
          }, tx);
        });
        try {
          await SuspiciousActivityService.afterUserReported(
            reportedUserId,
            claimId,
            req.user!.id,
          );
        } catch (error) {
          console.warn("[TrustController] User report detection failed:", error);
        }
        res.status(201).json({ success: true, data: { reported: true } });
      } else {
        const err: AppError = new Error("The reported user is not a participant in this claim");
        err.statusCode = 400;
        throw err;
      }
    } catch (error) { next(error); }
  }

  static async listActivities(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const result = await SuspiciousActivityService.list({
        status: req.query.status as SuspiciousActivityStatus | undefined,
        risk: req.query.risk as SuspiciousActivityRisk | undefined,
        type: req.query.type as SuspiciousActivityType | undefined,
        userId: req.query.userId as string | undefined,
        page: Number(req.query.page) || 1,
        limit: Number(req.query.limit) || 25,
        excludeUserId: req.user!.id,
      });
      res.json({ success: true, data: result });
    } catch (error) { next(error); }
  }

  static async getActivity(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const activity = await SuspiciousActivityService.getById(
        req.params.id,
        req.user!.id,
      );
      res.json({ success: true, data: activity });
    } catch (error) { next(error); }
  }

  static async reviewActivity(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const result = await SuspiciousActivityService.review(
        req.user!,
        req.params.id,
        req.body.action,
        req.body.notes,
      );
      res.json({ success: true, data: result });
    } catch (error) { next(error); }
  }

  static async adminReview(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const result = await TrustService.resolveActivity(
        req.user!,
        req.body.activityId,
        req.body.decision,
        req.body.reason,
      );
      res.json({ success: true, data: result });
    } catch (error) { next(error); }
  }

  static async adminSetStatus(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const result = await TrustService.setStatusByStaff(
        req.user!,
        req.params.userId,
        req.body.status as TrustStatus,
        req.body.reason,
      );
      res.json({ success: true, data: result });
    } catch (error) { next(error); }
  }
}
