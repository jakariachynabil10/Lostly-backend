import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const state: {
    settings: Array<{ key: string; value: unknown; updatedBy: string }>;
    failAudit: boolean;
  } = { settings: [], failAudit: false };
  const tx = {
    systemSetting: {
      findMany: vi.fn(async () => state.settings.map((setting) => ({ ...setting }))),
      upsert: vi.fn(async (args: {
        where: { key: string };
        update: { value: unknown; updatedBy: string };
        create: { key: string; value: unknown; updatedBy: string };
      }) => {
        const existing = state.settings.find(
          (setting) => setting.key === args.where.key,
        );
        if (existing) Object.assign(existing, args.update);
        else state.settings.push({ ...args.create });
        return { ...existing };
      }),
    },
    auditLog: {
      create: vi.fn(async () => {
        if (state.failAudit) throw new Error("audit write failed");
        return { id: "audit-1" };
      }),
    },
  };
  const prisma = {
    systemSetting: {
      findMany: vi.fn(async () => state.settings.map((setting) => ({ ...setting }))),
    },
    $transaction: vi.fn(async (
      operation: (transaction: typeof tx) => Promise<unknown>,
    ) => {
      const before = state.settings.map((setting) => ({ ...setting }));
      try {
        return await operation(tx);
      } catch (error) {
        state.settings = before;
        throw error;
      }
    }),
  };
  return { prisma, state, tx };
});

vi.mock("../src/prisma", () => ({ prisma: mocks.prisma }));

import { SettingsService } from "../src/services/settings.service";
import { updateSettingsSchema } from "../src/validators/settings.validator";

describe("system settings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.state.settings = [];
    mocks.state.failAudit = false;
    SettingsService.invalidateCache();
  });

  it("uses documented defaults when no settings have been stored", async () => {
    const settings = await SettingsService.getSettings();
    expect(settings).toMatchObject({
      MIN_MATCH_SCORE_TO_STORE: 60,
      MATCH_NOTIFY_THRESHOLD: 75,
      MAX_ACTIVE_CLAIMS_PER_USER: 5,
      SUSPICIOUS_CLAIM_BURST_24H_MEDIUM: 5,
      SUSPICIOUS_CLAIM_BURST_24H_HIGH: 8,
      SUSPICIOUS_NEW_ACCOUNT_HOURS: 48,
    });
  });

  it("rejects unknown keys, invalid ranges, and inconsistent thresholds", () => {
    expect(updateSettingsSchema.safeParse({
      reason: "Platform tuning",
      settings: { UNKNOWN_SETTING: 1 },
    }).success).toBe(false);
    expect(updateSettingsSchema.safeParse({
      reason: "Platform tuning",
      settings: { MAX_ACTIVE_CLAIMS_PER_USER: 0 },
    }).success).toBe(false);
    expect(updateSettingsSchema.safeParse({
      reason: "Platform tuning",
      settings: {
        MIN_MATCH_SCORE_TO_STORE: 80,
        MATCH_NOTIFY_THRESHOLD: 75,
      },
    }).success).toBe(false);
  });

  it("audits old and new values and immediately invalidates the settings cache", async () => {
    const current = await SettingsService.getSettings();
    expect(current.MATCH_NOTIFY_THRESHOLD).toBe(75);

    const updated = await SettingsService.update(
      "admin-1",
      { MATCH_NOTIFY_THRESHOLD: 82 },
      "Adjust notifications",
      "127.0.0.1",
    );

    expect(updated.MATCH_NOTIFY_THRESHOLD).toBe(82);
    expect(mocks.tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: "admin-1",
        action: "SYSTEM_SETTINGS_UPDATED",
        targetType: "SYSTEM_SETTING",
        targetId: "settings",
        metadata: {
          reason: "Adjust notifications",
          oldValues: { MATCH_NOTIFY_THRESHOLD: 75 },
          newValues: { MATCH_NOTIFY_THRESHOLD: 82 },
        },
        ip: "127.0.0.1",
      }),
    });
  });

  it("rolls back setting writes when the audit write fails", async () => {
    mocks.state.failAudit = true;

    await expect(SettingsService.update(
      "admin-1",
      { MAX_ACTIVE_CLAIMS_PER_USER: 8 },
      "Adjust claim limits",
    )).rejects.toThrow("audit write failed");

    expect(mocks.state.settings).toEqual([]);
    expect(mocks.tx.systemSetting.upsert).toHaveBeenCalledOnce();
  });
});
