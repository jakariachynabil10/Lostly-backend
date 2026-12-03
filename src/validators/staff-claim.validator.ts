import { ClaimStatus } from "@prisma/client";
import { z } from "zod";

export const staffClaimParamsSchema = z.object({
  id: z.string().min(1).max(100),
});

export const staffClaimListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(200).optional(),
  status: z.nativeEnum(ClaimStatus).optional(),
  flagged: z.enum(["true", "false"]).transform((value) => value === "true").optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
  sortBy: z.enum(["createdAt", "updatedAt", "status"]).default("createdAt"),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

export const staffClaimActionSchema = z.object({
  action: z.literal("force_cancel"),
  reason: z.string().trim().min(10).max(1000),
});
