import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { AppError } from "../middleware/error.middleware";
import { SUSPICIOUS_DETECTION_CONFIG } from "../config/suspicious-detection.config";
import { AuditService } from "./audit.service";
import {
  fullSettingsSchema,
  settingsValuesSchema,
} from "../validators/settings.validator";

export interface SystemSettings {
  MIN_MATCH_SCORE_TO_STORE: number;
  MATCH_NOTIFY_THRESHOLD: number;
  MAX_ACTIVE_CLAIMS_PER_USER: number;
  SUSPICIOUS_CLAIM_BURST_24H_MEDIUM: number;
  SUSPICIOUS_CLAIM_BURST_24H_HIGH: number;
  SUSPICIOUS_REJECTIONS_7D_MEDIUM: number;
  SUSPICIOUS_REJECTIONS_7D_HIGH: number;
  SUSPICIOUS_FAILED_VERIFICATION_7D_MEDIUM: number;
  SUSPICIOUS_FAILED_VERIFICATION_7D_HIGH: number;
  SUSPICIOUS_NEW_ACCOUNT_HOURS: number;
  SUSPICIOUS_NEW_ACCOUNT_CLAIMS: number;
  SUSPICIOUS_MULTIPLE_CLAIMS_ON_ITEM: number;
  SUSPICIOUS_USER_REPORTED_30D: number;
}

const defaults: SystemSettings = {
  MIN_MATCH_SCORE_TO_STORE: 60,
  MATCH_NOTIFY_THRESHOLD: 75,
  MAX_ACTIVE_CLAIMS_PER_USER: 5,
  SUSPICIOUS_CLAIM_BURST_24H_MEDIUM:
    SUSPICIOUS_DETECTION_CONFIG.claimBurst24h.medium,
  SUSPICIOUS_CLAIM_BURST_24H_HIGH:
    SUSPICIOUS_DETECTION_CONFIG.claimBurst24h.high,
  SUSPICIOUS_REJECTIONS_7D_MEDIUM:
    SUSPICIOUS_DETECTION_CONFIG.repeatedRejections7d.medium,
  SUSPICIOUS_REJECTIONS_7D_HIGH:
    SUSPICIOUS_DETECTION_CONFIG.repeatedRejections7d.high,
  SUSPICIOUS_FAILED_VERIFICATION_7D_MEDIUM:
    SUSPICIOUS_DETECTION_CONFIG.repeatedFailedVerification7d.medium,
  SUSPICIOUS_FAILED_VERIFICATION_7D_HIGH:
    SUSPICIOUS_DETECTION_CONFIG.repeatedFailedVerification7d.high,
  SUSPICIOUS_NEW_ACCOUNT_HOURS: SUSPICIOUS_DETECTION_CONFIG.newAccountHours,
  SUSPICIOUS_NEW_ACCOUNT_CLAIMS: SUSPICIOUS_DETECTION_CONFIG.newAccountClaims,
  SUSPICIOUS_MULTIPLE_CLAIMS_ON_ITEM:
    SUSPICIOUS_DETECTION_CONFIG.multipleClaimsOnItem,
  SUSPICIOUS_USER_REPORTED_30D: SUSPICIOUS_DETECTION_CONFIG.userReported30d,
};

const CACHE_DURATION_MS = 60_000;
let cached: { expiresAt: number; settings: SystemSettings } | null = null;

function isSettingKey(key: string): key is keyof SystemSettings {
  return Object.prototype.hasOwnProperty.call(defaults, key);
}

function readStoredSettings(
  rows: Array<{ key: string; value: Prisma.JsonValue }>,
): SystemSettings {
  const values: Record<string, unknown> = {};
  for (const row of rows) {
    if (isSettingKey(row.key)) values[row.key] = row.value;
  }
  const parsed = settingsValuesSchema.safeParse(values);
  if (!parsed.success) return { ...defaults };
  const merged = { ...defaults, ...parsed.data };
  const validated = fullSettingsSchema.safeParse(merged);
  return validated.success ? validated.data : { ...defaults };
}

export class SettingsService {
  static invalidateCache() {
    cached = null;
  }

  static async getSettings(): Promise<SystemSettings> {
    if (cached && cached.expiresAt > Date.now()) {
      return { ...cached.settings };
    }
    const rows = await prisma.systemSetting.findMany({
      select: { key: true, value: true },
    });
    const settings = readStoredSettings(rows);
    cached = { expiresAt: Date.now() + CACHE_DURATION_MS, settings };
    return { ...settings };
  }

  static async update(
    actorId: string,
    changes: Partial<SystemSettings>,
    reason: string,
    ip?: string,
  ): Promise<SystemSettings> {
    const parsedChanges = settingsValuesSchema.safeParse(changes);
    if (!parsedChanges.success || Object.keys(parsedChanges.data ?? {}).length === 0) {
      const error: AppError = new Error("Invalid system settings");
      error.statusCode = 400;
      throw error;
    }

    await prisma.$transaction(async (tx) => {
      const rows = await tx.systemSetting.findMany({
        select: { key: true, value: true },
      });
      const previous = readStoredSettings(rows);
      const next = fullSettingsSchema.parse({ ...previous, ...parsedChanges.data });
      const oldValues: Partial<SystemSettings> = {};
      const newValues: Partial<SystemSettings> = {};

      for (const [key, value] of Object.entries(parsedChanges.data)) {
        if (!isSettingKey(key) || value === undefined) continue;
        oldValues[key] = previous[key];
        newValues[key] = next[key];
        await tx.systemSetting.upsert({
          where: { key },
          update: { value, updatedBy: actorId },
          create: { key, value, updatedBy: actorId },
        });
      }

      await AuditService.log({
        actorId,
        action: "SYSTEM_SETTINGS_UPDATED",
        targetType: "SYSTEM_SETTING",
        targetId: "settings",
        description: "Administrator updated system settings",
        metadata: { reason, oldValues, newValues },
        ip,
      }, tx);
    });

    this.invalidateCache();
    return this.getSettings();
  }
}
