import { z } from "zod";

const noHeaderNewlines = (value: string) => !/[\r\n]/.test(value);

export const contactSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z
    .string()
    .refine(noHeaderNewlines)
    .pipe(z.string().trim().email().max(254)),
  subject: z
    .string()
    .refine(noHeaderNewlines)
    .pipe(z.string().trim().min(3).max(120)),
  message: z.string().trim().min(10).max(3000),
  website: z.string().max(200).optional().default(""),
});
