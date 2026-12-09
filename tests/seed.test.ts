import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { SEED_CATEGORIES, seedDatabase } from "../prisma/seed";

function createMockPrisma() {
  let categoryIdx = 0;
  let reportIdx = 0;
  return {
    category: {
      upsert: vi.fn(async ({ create }: { create: { name: string } }) => ({
        id: `cat-${++categoryIdx}`,
        name: create.name,
      })),
    },
    user: {
      upsert: vi.fn(async ({ create }: { create: { email: string } }) => ({
        id: `user-${create.email}`,
        email: create.email,
      })),
    },
    itemReport: {
      count: vi.fn().mockResolvedValue(0),
      create: vi.fn(async ({ data }: { data: { itemName: string } }) => ({
        id: `report-${++reportIdx}`,
        itemName: data.itemName,
      })),
    },
    match: {
      create: vi.fn(),
      upsert: vi.fn(),
    },
    $disconnect: vi.fn(),
  };
}

describe("prisma/seed", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("creates only categories when NODE_ENV is production", async () => {
    const prismaMock = createMockPrisma();
    const runMatching = vi.fn();

    const result = await seedDatabase({
      prismaClient: prismaMock as unknown as PrismaClient,
      runMatching,
      nodeEnv: "production",
    });

    expect(result).toEqual({
      categoriesCount: SEED_CATEGORIES.length,
      demoSeeded: false,
    });
    expect(prismaMock.category.upsert).toHaveBeenCalledTimes(
      SEED_CATEGORIES.length,
    );
    expect(prismaMock.user.upsert).not.toHaveBeenCalled();
    expect(prismaMock.itemReport.create).not.toHaveBeenCalled();
    expect(runMatching).not.toHaveBeenCalled();
  });

  it("creates demo users, reports, and calls runMatching without inserting Match rows directly or printing passwords", async () => {
    const prismaMock = createMockPrisma();
    const runMatching = vi.fn().mockResolvedValue([]);
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const result = await seedDatabase({
      prismaClient: prismaMock as unknown as PrismaClient,
      runMatching,
      nodeEnv: "development",
    });

    expect(result).toEqual({
      categoriesCount: SEED_CATEGORIES.length,
      demoSeeded: true,
    });
    expect(prismaMock.user.upsert).toHaveBeenCalledTimes(2);
    expect(prismaMock.itemReport.create).toHaveBeenCalledTimes(6);
    expect(prismaMock.match.create).not.toHaveBeenCalled();
    expect(prismaMock.match.upsert).not.toHaveBeenCalled();
    expect(runMatching).toHaveBeenCalled();

    const printed = logSpy.mock.calls.flat().join(" ");
    expect(printed).not.toContain("password123");
  });

  it("skips creating duplicate sample reports when reports already exist", async () => {
    const prismaMock = createMockPrisma();
    prismaMock.itemReport.count.mockResolvedValue(4);
    const runMatching = vi.fn();

    await seedDatabase({
      prismaClient: prismaMock as unknown as PrismaClient,
      runMatching,
      nodeEnv: "development",
    });

    expect(prismaMock.itemReport.create).not.toHaveBeenCalled();
    expect(runMatching).not.toHaveBeenCalled();
  });
});
