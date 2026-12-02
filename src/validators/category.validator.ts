import { z } from "zod";

export const categoryListQuerySchema = z.object({
  search: z.string().trim().max(200).optional(),
  isActive: z.enum(["true", "false"]).transform((value) => value === "true").optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  sortOrder: z.enum(["asc", "desc"]).default("asc"),
});

export const categoryParamsSchema = z.object({
  id: z.string().trim().min(1).max(100),
});

export const createCategorySchema = z.object({
  name: z.string().trim().min(2).max(60),
  reason: z.string().trim().min(10).max(2000),
});

export const updateCategorySchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  isActive: z.boolean().optional(),
  reason: z.string().trim().min(10).max(2000),
}).refine((value) => value.name !== undefined || value.isActive !== undefined, {
  message: "At least one category field must be changed",
});
