import { z } from "zod";
import { AccountStatus, UserRole } from "@prisma/client";

export const adminUserParamsSchema = z.object({
  id: z.string().uuid(),
});

export const accountStatusSchema = z.object({
  accountStatus: z.nativeEnum(AccountStatus),
  reason: z.string().trim().min(10),
});

export const userRoleSchema = z.object({
  role: z.nativeEnum(UserRole),
  reason: z.string().trim().min(10),
});
