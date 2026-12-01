import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";

type AuditDatabase = Pick<Prisma.TransactionClient, "auditLog">;

export interface AuditLogInput {
  actorId: string | null;
  action: string;
  targetType: string;
  targetId: string;
  description: string;
  metadata?: Prisma.InputJsonValue;
  ip?: string | null;
}

export class AuditService {
  static async log(input: AuditLogInput, db: AuditDatabase = prisma) {
    return db.auditLog.create({
      data: {
        actorId: input.actorId,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId,
        description: input.description,
        metadata: input.metadata ?? {},
        ip: input.ip ?? null,
      },
    });
  }

  static async logSafely(input: AuditLogInput) {
    try {
      await this.log(input);
    } catch (error) {
      console.error("[AuditService] Audit logging failed:", error);
    }
  }

  static async getAuditLogs(filters: {
    actorId?: string;
    action?: string;
    targetType?: string;
    startDate?: Date;
    endDate?: Date;
    page?: number;
    pageSize?: number;
  }) {
    const page = Math.max(1, Number(filters.page) || 1);
    const pageSize = Math.max(1, Math.min(100, Number(filters.pageSize) || 25));
    const where: Prisma.AuditLogWhereInput = {
      ...(filters.actorId && { actorId: filters.actorId }),
      ...(filters.action && { action: filters.action }),
      ...(filters.targetType && { targetType: filters.targetType }),
      ...((filters.startDate || filters.endDate) && {
        createdAt: {
          ...(filters.startDate && { gte: filters.startDate }),
          ...(filters.endDate && { lte: filters.endDate }),
        },
      }),
    };

    const [auditLogs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        include: {
          actor: { select: { id: true, name: true, email: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.auditLog.count({ where }),
    ]);

    return {
      auditLogs,
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    };
  }
}
