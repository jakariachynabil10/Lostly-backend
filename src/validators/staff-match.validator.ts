import { MatchStatus } from "@prisma/client";
import { z } from "zod";

export const staffMatchParamsSchema = z.object({
  id: z.string().min(1).max(100),
});

export const staffMatchListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(200).optional(),
  minScore: z.coerce.number().min(0).max(100).optional(),
  maxScore: z.coerce.number().min(0).max(100).optional(),
  status: z.nativeEnum(MatchStatus).optional(),
  sortBy: z.enum(["similarityScore", "createdAt", "status"]).default("similarityScore"),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
}).refine(
  (filters) =>
    filters.minScore === undefined ||
    filters.maxScore === undefined ||
    filters.minScore <= filters.maxScore,
  { path: ["maxScore"], message: "Maximum score must be at least minimum score" },
);

export const adminMatchActionSchema = z.object({
  action: z.enum(["dismiss", "restore"]),
  reason: z.string().trim().min(10).max(1000),
});

export const recomputeMatchesSchema = z.object({
  reason: z.string().trim().min(10).max(1000),
});
