import { z } from "zod";
import {
  AccountStatus,
  StaffNoteTargetType,
  SuspiciousActivityStatus,
  SuspiciousActivityType,
  SuspiciousActivityRisk,
  TrustStatus,
  UserRole,
} from "@prisma/client";

export const trustUserParamsSchema = z.object({
  userId: z.string().trim().min(1).max(100),
});

export const staffUserParamsSchema = z.object({
  id: z.string().trim().min(1).max(100),
});

export const staffUsersQuerySchema = z.object({
  search: z.string().trim().max(200).optional(),
  role: z.nativeEnum(UserRole).optional(),
  accountStatus: z.nativeEnum(AccountStatus).optional(),
  trustStatus: z.nativeEnum(TrustStatus).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  sortBy: z.enum(["name", "email", "createdAt", "trustScore"]).default("createdAt"),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

export const staffTrustOverviewQuerySchema = z.object({
  search: z.string().trim().max(200).optional(),
  trustStatus: z.enum(["POTENTIAL_FRAUD", "FRAUD"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  sortBy: z.enum(["name", "email", "createdAt", "trustScore"]).default("createdAt"),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

export const staffNotesQuerySchema = z.object({
  targetType: z.nativeEnum(StaffNoteTargetType),
  targetId: z.string().trim().min(1).max(100),
  search: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

export const createStaffNoteSchema = staffNotesQuerySchema.pick({
  targetType: true,
  targetId: true,
}).extend({
  body: z.string().trim().min(10).max(2000),
});

export const trustHistoryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const reportUserSchema = z.object({
  claimId: z.string().trim().min(1).max(100),
  reason: z.string().trim().min(3).max(500),
  details: z.string().trim().min(1).max(2000),
});

export const reportUserParamsSchema = z.object({
  id: z.string().trim().min(1).max(100),
});

export const suspiciousActivityParamsSchema = z.object({
  id: z.string().trim().min(1).max(100),
});

export const suspiciousActivityQuerySchema = z.object({
  status: z.nativeEnum(SuspiciousActivityStatus).optional(),
  risk: z.nativeEnum(SuspiciousActivityRisk).optional(),
  type: z.nativeEnum(SuspiciousActivityType).optional(),
  userId: z.string().trim().min(1).max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const suspiciousActivityReviewSchema = z.object({
  action: z.enum(["start_review", "clear", "escalate", "dismiss"]),
  notes: z.string().trim().max(2000).optional(),
}).superRefine((value, ctx) => {
  if (value.action !== "start_review" && (!value.notes || value.notes.length < 1)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Notes are required for this action",
      path: ["notes"],
    });
  }
});

export const adminTrustReviewSchema = z.object({
  activityId: z.string().trim().min(1).max(100),
  decision: z.enum(["CONFIRM_FRAUD", "CLEAR"]),
  reason: z.string().trim().min(1).max(2000),
});

export const adminTrustStatusSchema = z.object({
  status: z.nativeEnum(TrustStatus),
  reason: z.string().trim().min(10).max(2000),
});
