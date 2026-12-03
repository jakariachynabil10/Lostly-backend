import {
  ClaimStatus,
  Prisma,
  SuspiciousActivityRisk,
  SuspiciousActivityStatus,
  SuspiciousActivityType,
  UserRole,
} from "@prisma/client";
import { prisma } from "../prisma";
import { TrustService } from "./trust.service";
import { AppError } from "../middleware/error.middleware";
import { TrustActivityDecision, TrustActor } from "./trust.service";
import { SettingsService } from "./settings.service";

const riskRank: Record<SuspiciousActivityRisk, number> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
};
  


function maxDate(first: Date, second?: Date) {
  return second && second > first ? second : first;
}

function isPrismaJsonObject(
  value: Prisma.JsonValue,
): value is Prisma.JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export class SuspiciousActivityService {
  private static async upsert(
    userId: string,
    type: SuspiciousActivityType,
    riskLevel: SuspiciousActivityRisk,
    description: string,
    evidence: Prisma.InputJsonObject,
    reportId?: string,
  ) {
    const existing = await prisma.suspiciousActivity.findFirst({
      where: {
        userId,
        type,
        status: { in: [SuspiciousActivityStatus.OPEN, SuspiciousActivityStatus.UNDER_REVIEW] },
      },
      orderBy: { createdAt: "desc" },
    });

    if (existing) {
      const previousEvidence = isPrismaJsonObject(existing.evidence)
        ? existing.evidence
        : {};
      const previousClaimIds = Array.isArray(previousEvidence.claimIds)
        ? previousEvidence.claimIds.filter(
            (claimId): claimId is string => typeof claimId === "string",
          )
        : [];
      const nextClaimIds = Array.isArray(evidence.claimIds)
        ? evidence.claimIds.filter(
            (claimId): claimId is string => typeof claimId === "string",
          )
        : [];
      const merged: Prisma.InputJsonObject = {
        ...previousEvidence,
        ...evidence,
        ...(previousClaimIds.length > 0 || nextClaimIds.length > 0
          ? { claimIds: [...new Set([...previousClaimIds, ...nextClaimIds])] }
          : {}),
      };
      const escalated = riskRank[riskLevel] > riskRank[existing.riskLevel];
      const activity = await prisma.suspiciousActivity.update({
        where: { id: existing.id },
        data: {
          reportId: reportId ?? existing.reportId,
          riskLevel: escalated ? riskLevel : existing.riskLevel,
          description,
          evidence: merged,
        },
      });
      if (
        type !== SuspiciousActivityType.CLAIM_FLAGGED &&
        riskLevel === "MEDIUM" &&
        existing.riskLevel === "LOW"
      ) {
        await TrustService.applyEvent(userId, "ACTIVITY_MEDIUM_CREATED", {
          activityRisk: "MEDIUM",
          activityId: activity.id,
        });
      }
      if (
        type !== SuspiciousActivityType.CLAIM_FLAGGED &&
        riskLevel === "HIGH" &&
        existing.riskLevel !== "HIGH"
      ) {
        await TrustService.applyEvent(userId, "ACTIVITY_HIGH_CREATED", {
          activityRisk: "HIGH",
          activityId: activity.id,
        });
      }
      if (escalated && riskLevel === "HIGH") await this.notifyHigh(activity.id);
      return activity;
    }

    const activity = await prisma.suspiciousActivity.create({
      data: { userId, reportId, type, riskLevel, description, evidence },
    });
    if (type !== SuspiciousActivityType.CLAIM_FLAGGED && riskLevel === "MEDIUM") {
      await TrustService.applyEvent(userId, "ACTIVITY_MEDIUM_CREATED", {
        activityRisk: "MEDIUM",
        activityId: activity.id,
      });
    }
    if (type !== SuspiciousActivityType.CLAIM_FLAGGED && riskLevel === "HIGH") {
      await TrustService.applyEvent(userId, "ACTIVITY_HIGH_CREATED", {
        activityRisk: "HIGH",
        activityId: activity.id,
      });
      await this.notifyHigh(activity.id);
    }
    return activity;
  }

  private static async notifyHigh(activityId: string) {
    const staff = await prisma.user.findMany({
      where: { role: { in: [UserRole.MODERATOR, UserRole.ADMIN] } },
      select: { id: true },
    });
    await Promise.all(
      staff.map((member) =>
        prisma.notification.create({
          data: {
            userId: member.id,
            type: "STAFF_REVIEW_NEEDED",
            title: "Suspicious activity needs review",
            message: "A high-risk suspicious activity was detected and requires staff review.",
            link: `/staff/suspicious-activities/${activityId}`,
          },
        }),
      ),
    );
  }

  private static async reviewedSince(
    userId: string,
    type: SuspiciousActivityType,
  ) {
    const cleared = await prisma.suspiciousActivity.findFirst({
      where: {
        userId,
        type,
        status: SuspiciousActivityStatus.CLEARED,
      },
      orderBy: { updatedAt: "desc" },
      select: { updatedAt: true },
    });
    return cleared?.updatedAt;
  }

  static async afterClaimCreated(claimantId: string, claimId: string, foundReportId: string) {
    const settings = await SettingsService.getSettings();
    const since24h = maxDate(
      new Date(Date.now() - 24 * 60 * 60 * 1000),
      await this.reviewedSince(claimantId, SuspiciousActivityType.CLAIM_BURST),
    );
    const claims = await prisma.claim.findMany({
      where: { claimantId, createdAt: { gte: since24h } },
      select: { id: true },
    });
    if (claims.length >= settings.SUSPICIOUS_CLAIM_BURST_24H_HIGH) {
      await this.upsert(claimantId, SuspiciousActivityType.CLAIM_BURST, "HIGH", "High claim creation burst detected", { count: claims.length, claimIds: claims.map((c) => c.id), window: "24h" });
    } else if (claims.length >= settings.SUSPICIOUS_CLAIM_BURST_24H_MEDIUM) {
      await this.upsert(claimantId, SuspiciousActivityType.CLAIM_BURST, "MEDIUM", "Claim creation burst detected", { count: claims.length, claimIds: claims.map((c) => c.id), window: "24h" });
    }

    const user = await prisma.user.findUnique({ where: { id: claimantId }, select: { createdAt: true } });
    if (user) {
      const hours = (Date.now() - user.createdAt.getTime()) / 3600000;
      const newAccountSince = maxDate(
        user.createdAt,
        await this.reviewedSince(
          claimantId,
          SuspiciousActivityType.NEW_ACCOUNT_CLAIMS,
        ),
      );
      const newAccountClaims = await prisma.claim.findMany({
        where: { claimantId, createdAt: { gte: newAccountSince } },
        select: { id: true },
      });
      if (
        hours < settings.SUSPICIOUS_NEW_ACCOUNT_HOURS &&
        newAccountClaims.length >= settings.SUSPICIOUS_NEW_ACCOUNT_CLAIMS
      ) {
        await this.upsert(
          claimantId,
          SuspiciousActivityType.NEW_ACCOUNT_CLAIMS,
          "MEDIUM",
          "New account has multiple claims",
          {
            count: newAccountClaims.length,
            claimIds: newAccountClaims.map((c) => c.id),
            window: `account age <${settings.SUSPICIOUS_NEW_ACCOUNT_HOURS}h`,
          },
        );
      }
    }

    const multipleClaimsSince = await this.reviewedSince(
      claimantId,
      SuspiciousActivityType.MULTIPLE_CLAIMS_ON_ITEM,
    );
    const foundClaims = await prisma.claim.findMany({
      where: {
        match: { foundReportId },
        ...(multipleClaimsSince && {
          createdAt: { gte: multipleClaimsSince },
        }),
      },
      select: { claimantId: true, id: true },
    });
    const distinct = new Set(foundClaims.map((c) => c.claimantId));
    if (distinct.size >= settings.SUSPICIOUS_MULTIPLE_CLAIMS_ON_ITEM) {
      await this.upsert(claimantId, SuspiciousActivityType.MULTIPLE_CLAIMS_ON_ITEM, "LOW", "Multiple claimants claimed the same found report", { count: distinct.size, claimIds: foundClaims.map((c) => c.id), window: "all" }, foundReportId);
    }
  }

  static async afterClaimRejected(claimantId: string) {
    const settings = await SettingsService.getSettings();
    const since = maxDate(
      new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
      await this.reviewedSince(
        claimantId,
        SuspiciousActivityType.REPEATED_REJECTIONS,
      ),
    );
    const rejected = await prisma.claim.findMany({
      where: { claimantId, status: ClaimStatus.REJECTED, updatedAt: { gte: since } },
      select: { id: true },
    });
    if (rejected.length >= settings.SUSPICIOUS_REJECTIONS_7D_HIGH) {
      await this.upsert(claimantId, SuspiciousActivityType.REPEATED_REJECTIONS, "HIGH", "Repeated claim rejections detected", { count: rejected.length, claimIds: rejected.map((c) => c.id), window: "7d" });
    } else if (rejected.length >= settings.SUSPICIOUS_REJECTIONS_7D_MEDIUM) {
      await this.upsert(claimantId, SuspiciousActivityType.REPEATED_REJECTIONS, "MEDIUM", "Repeated claim rejections detected", { count: rejected.length, claimIds: rejected.map((c) => c.id), window: "7d" });
    }
  }

  static async afterAnswerRejected(claimantId: string) {
    const settings = await SettingsService.getSettings();
    const since = maxDate(
      new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
      await this.reviewedSince(
        claimantId,
        SuspiciousActivityType.REPEATED_FAILED_VERIFICATION,
      ),
    );
    const rejected = await prisma.failedVerificationAttempt.findMany({
      where: { userId: claimantId, createdAt: { gte: since } },
      select: { claimId: true },
    });
    if (
      rejected.length >= settings.SUSPICIOUS_FAILED_VERIFICATION_7D_HIGH
    ) {
      await this.upsert(claimantId, SuspiciousActivityType.REPEATED_FAILED_VERIFICATION, "HIGH", "Repeated failed verification answers detected", { count: rejected.length, claimIds: [...new Set(rejected.map((r) => r.claimId))], window: "7d" });
    } else if (
      rejected.length >= settings.SUSPICIOUS_FAILED_VERIFICATION_7D_MEDIUM
    ) {
      await this.upsert(claimantId, SuspiciousActivityType.REPEATED_FAILED_VERIFICATION, "MEDIUM", "Repeated failed verification answers detected", { count: rejected.length, claimIds: [...new Set(rejected.map((r) => r.claimId))], window: "7d" });
    }
  }

  static async afterUserReported(reportedUserId: string, claimId: string, reporterId: string) {
    const settings = await SettingsService.getSettings();
    const since = maxDate(
      new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
      await this.reviewedSince(reportedUserId, SuspiciousActivityType.USER_REPORTED),
    );
    const reports = await prisma.userReport.findMany({
      where: { reportedUserId, createdAt: { gte: since } },
      select: { reporterId: true, claimId: true },
    });
    const distinct = new Set(reports.map((r) => r.reporterId));
    if (distinct.size >= settings.SUSPICIOUS_USER_REPORTED_30D) {
      await this.upsert(reportedUserId, SuspiciousActivityType.USER_REPORTED, "MEDIUM", "Multiple users reported this account", { count: distinct.size, claimIds: [...new Set(reports.map((r) => r.claimId))], window: "30d" });
    }
  }

  static async afterClaimFlagged(reportedUserId: string, claimId: string, reporterId: string) {
    await this.upsert(reportedUserId, SuspiciousActivityType.CLAIM_FLAGGED, "MEDIUM", "A claim participant flagged this claim", { count: 1, claimIds: [claimId], window: "single event" });
  }

  static async list(filters: {
    status?: SuspiciousActivityStatus;
    risk?: SuspiciousActivityRisk;
    type?: SuspiciousActivityType;
    userId?: string;
    page: number;
    limit: number;
    excludeUserId?: string;
  }) {
    const page = Math.max(1, filters.page);
    const limit = Math.max(1, Math.min(100, filters.limit));
    const where: Prisma.SuspiciousActivityWhereInput = {
      AND: [
        ...(filters.status ? [{ status: filters.status }] : []),
        ...(filters.risk ? [{ riskLevel: filters.risk }] : []),
        ...(filters.type ? [{ type: filters.type }] : []),
        ...(filters.userId ? [{ userId: filters.userId }] : []),
        ...(filters.excludeUserId
          ? [{ userId: { not: filters.excludeUserId } }]
          : []),
      ],
    };
    const [items, total] = await Promise.all([
      prisma.suspiciousActivity.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.suspiciousActivity.count({ where }),
    ]);
    return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  static async getById(activityId: string, excludeUserId?: string) {
    const activity = await prisma.suspiciousActivity.findUnique({
      where: { id: activityId },
    });
    if (!activity) {
      const err: AppError = new Error("Suspicious activity not found");
      err.statusCode = 404;
      throw err;
    }
    if (activity.userId === excludeUserId) {
      const err: AppError = new Error("Staff cannot access activity about their own account");
      err.statusCode = 403;
      throw err;
    }
    return activity;
  }

  static async review(
    actor: TrustActor,
    activityId: string,
    action: Extract<
      TrustActivityDecision,
      "start_review" | "clear" | "escalate" | "dismiss"
    >,
    notes?: string,
  ) {
    return TrustService.resolveActivity(
      actor,
      activityId,
      action,
      notes?.trim() ?? "",
    );
  }
}
