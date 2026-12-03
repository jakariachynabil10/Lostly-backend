import { ReportStatus, ReportType } from "@prisma/client";
import { z } from "zod";

export const staffReportParamsSchema = z.object({
  id: z.string().min(1).max(100),
});

export const staffReportListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(200).optional(),
  type: z.nativeEnum(ReportType).optional(),
  categoryId: z.string().min(1).max(100).optional(),
  status: z.nativeEnum(ReportStatus).optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
  sortBy: z.enum(["createdAt", "itemName", "date", "status"]).default("createdAt"),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

export const staffReportActionSchema = z.object({
  action: z.enum(["reject", "remove", "restore", "close", "resolve"]),
  reason: z.string().trim().min(10).max(1000),
  markFalseReport: z.boolean().optional(),
});
