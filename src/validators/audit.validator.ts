import { z } from "zod";

export const auditLogsQuerySchema = z
  .object({
    actorId: z.string().min(1).optional(),
    action: z.string().min(1).optional(),
    targetType: z.string().min(1).optional(),
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
  })
  .refine(
    (query) =>
      !query.startDate ||
      !query.endDate ||
      query.startDate <= query.endDate,
    { message: "startDate must be before or equal to endDate" },
  );
