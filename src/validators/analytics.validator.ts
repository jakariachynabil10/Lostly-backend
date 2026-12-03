import { z } from "zod";

export const analyticsQuerySchema = z.object({
  range: z.enum(["30d", "90d", "365d"]).default("30d"),
});
