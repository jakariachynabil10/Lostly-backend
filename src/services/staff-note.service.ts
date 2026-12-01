import { NotificationType, Prisma, StaffNoteTargetType } from "@prisma/client";
import { prisma } from "../prisma";
import { AppError } from "../middleware/error.middleware";
import { AuditService } from "./audit.service";
import { getPagination, getTotalPages } from "../utils/pagination";

function notFound(message: string): AppError {
  const error: AppError = new Error(message);
  error.statusCode = 404;
  return error;
}

export class StaffNoteService {
  static async add(
    authorId: string,
    targetType: StaffNoteTargetType,
    targetId: string,
    body: string,
    ip?: string,
  ) {
    return prisma.$transaction(async (tx) => {
      const affectedUserIds = await this.getAffectedUsers(tx, targetType, targetId);
      const note = await tx.staffNote.create({
        data: { authorId, targetType, targetId, body: body.trim() },
        include: { author: { select: { id: true, name: true } } },
      });

      for (const userId of new Set(affectedUserIds)) {
        if (userId === authorId) continue;
        await tx.notification.create({
          data: {
            userId,
            type: NotificationType.STAFF_REVIEW_NEEDED,
            title: "Lostly account review",
            message: "Lostly staff reviewed information related to your account.",
            link: "/notifications",
          },
        });
      }

      await AuditService.log(
        {
          actorId: authorId,
          action: "STAFF_NOTE_ADDED",
          targetType,
          targetId,
          description: "Staff note added",
          metadata: { noteId: note.id },
          ip,
        },
        tx,
      );
      return note;
    });
  }

  static async list(filters: {
    targetType: StaffNoteTargetType;
    targetId: string;
    search?: string;
    page: number;
    pageSize: number;
    sortOrder: "asc" | "desc";
  }) {
    const pagination = getPagination(filters);
    const where = {
      targetType: filters.targetType,
      targetId: filters.targetId,
      ...(filters.search
        ? { body: { contains: filters.search, mode: "insensitive" as const } }
        : {}),
    };
    const [items, total] = await Promise.all([
      prisma.staffNote.findMany({
        where,
        orderBy: { createdAt: filters.sortOrder },
        skip: pagination.skip,
        take: pagination.take,
        include: { author: { select: { id: true, name: true } } },
      }),
      prisma.staffNote.count({ where }),
    ]);
    return {
      items,
      total,
      page: pagination.page,
      pageSize: pagination.pageSize,
      totalPages: getTotalPages(total, pagination.pageSize),
    };
  }

  private static async getAffectedUsers(
    tx: Prisma.TransactionClient,
    targetType: StaffNoteTargetType,
    targetId: string,
  ): Promise<string[]> {
    if (targetType === StaffNoteTargetType.USER) {
      const user = await tx.user.findUnique({
        where: { id: targetId },
        select: { id: true },
      });
      if (!user) throw notFound("User not found");
      return [user.id];
    }

    if (targetType === StaffNoteTargetType.CLAIM) {
      const claim = await tx.claim.findUnique({
        where: { id: targetId },
        select: { claimantId: true, finderId: true },
      });
      if (!claim) throw notFound("Claim not found");
      return [claim.claimantId, claim.finderId];
    }

    if (targetType === StaffNoteTargetType.REPORT) {
      const report = await tx.itemReport.findUnique({
        where: { id: targetId },
        select: { userId: true },
      });
      if (!report) throw notFound("Report not found");
      return [report.userId];
    }

    const activity = await tx.suspiciousActivity.findUnique({
      where: { id: targetId },
      select: { userId: true },
    });
    if (!activity) throw notFound("Activity not found");
    return [activity.userId];
  }
}
