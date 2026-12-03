import { z } from "zod";

const settingsShape = {
  MIN_MATCH_SCORE_TO_STORE: z.number().int().min(40).max(90),
  MATCH_NOTIFY_THRESHOLD: z.number().int().min(60).max(95),
  MAX_ACTIVE_CLAIMS_PER_USER: z.number().int().min(1).max(20),
  SUSPICIOUS_CLAIM_BURST_24H_MEDIUM: z.number().int().min(2).max(20),
  SUSPICIOUS_CLAIM_BURST_24H_HIGH: z.number().int().min(3).max(30),
  SUSPICIOUS_REJECTIONS_7D_MEDIUM: z.number().int().min(2).max(10),
  SUSPICIOUS_REJECTIONS_7D_HIGH: z.number().int().min(3).max(20),
  SUSPICIOUS_FAILED_VERIFICATION_7D_MEDIUM: z.number().int().min(2).max(15),
  SUSPICIOUS_FAILED_VERIFICATION_7D_HIGH: z.number().int().min(3).max(30),
  SUSPICIOUS_NEW_ACCOUNT_HOURS: z.number().int().min(1).max(168),
  SUSPICIOUS_NEW_ACCOUNT_CLAIMS: z.number().int().min(1).max(10),
  SUSPICIOUS_MULTIPLE_CLAIMS_ON_ITEM: z.number().int().min(2).max(20),
  SUSPICIOUS_USER_REPORTED_30D: z.number().int().min(2).max(20),
};

function validateRelatedThresholds(
  values: Partial<Record<keyof typeof settingsShape, number>>,
  context: z.RefinementCtx,
) {
  if (
    values.MIN_MATCH_SCORE_TO_STORE !== undefined &&
    values.MATCH_NOTIFY_THRESHOLD !== undefined &&
    values.MATCH_NOTIFY_THRESHOLD < values.MIN_MATCH_SCORE_TO_STORE
  ) {
    context.addIssue({
      code: "custom",
      path: ["MATCH_NOTIFY_THRESHOLD"],
      message: "Match notification threshold must be at least the storage threshold",
    });
  }
  const thresholdPairs = [
    ["SUSPICIOUS_CLAIM_BURST_24H_MEDIUM", "SUSPICIOUS_CLAIM_BURST_24H_HIGH"],
    ["SUSPICIOUS_REJECTIONS_7D_MEDIUM", "SUSPICIOUS_REJECTIONS_7D_HIGH"],
    ["SUSPICIOUS_FAILED_VERIFICATION_7D_MEDIUM", "SUSPICIOUS_FAILED_VERIFICATION_7D_HIGH"],
  ] as const;
  for (const [mediumKey, highKey] of thresholdPairs) {
    const medium = values[mediumKey];
    const high = values[highKey];
    if (medium !== undefined && high !== undefined && high < medium) {
      context.addIssue({
        code: "custom",
        path: [highKey],
        message: "High-risk threshold must be at least the medium-risk threshold",
      });
    }
  }
}

export const settingsValuesSchema = z
  .object(settingsShape)
  .partial()
  .strict()
  .superRefine(validateRelatedThresholds);

export const fullSettingsSchema = z
  .object(settingsShape)
  .strict()
  .superRefine(validateRelatedThresholds);

export const updateSettingsSchema = z.object({
  reason: z.string().trim().min(10).max(1000),
  settings: settingsValuesSchema.refine(
    (settings) => Object.keys(settings).length > 0,
    "At least one setting is required",
  ),
}).strict();
