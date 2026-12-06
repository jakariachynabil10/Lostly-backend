import { describe, expect, it, vi } from "vitest";
import { ReportStatus, ReportType } from "@prisma/client";

const { prismaMock, auditMock } = vi.hoisted(() => ({
  prismaMock: {
    itemReport: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
    },
    match: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
  },
  auditMock: { logSafely: vi.fn() },
}));

vi.mock("../src/prisma", () => ({ prisma: prismaMock }));
vi.mock("../src/services/audit.service", () => ({ AuditService: auditMock }));

import {
  DefaultImageSimilarityService,
  ImageSimilarityProvider,
} from "../src/services/image-similarity.service";
import { MatchingService } from "../src/services/matching.service";
import { calculateReportSimilarity, compareImages } from "../src/utils/similarity";

describe("ImageSimilarityService", () => {
  it("reproduces the exact baseline scores and details", () => {
    const service = new DefaultImageSimilarityService();
    expect(service.compare("a.jpg", "b.jpg")).toBe(0.8);
    expect(service.compare("a.jpg", null)).toBe(0.5);
    expect(service.compare(null, null)).toBe(0.3);

    expect(service.compareWithDetails("a.jpg", "b.jpg")).toEqual(
      compareImages("a.jpg", "b.jpg"),
    );
    expect(service.compareWithDetails("a.jpg", null)).toEqual(
      compareImages("a.jpg", null),
    );
    expect(service.compareWithDetails(null, null)).toEqual(
      compareImages(null, null),
    );
  });

  it("keeps calculateReportSimilarity scores and factor names identical", () => {
    const base = {
      itemName: "iPhone 15 Pro",
      categoryId: "cat-1",
      categoryName: "Mobile Phone",
      brand: "Apple",
      color: "Blue",
      description: "Blue iPhone with clear case",
      identifyingFeatures: "Clear case",
      location: "Central Library",
      date: new Date("2026-10-01T10:00:00.000Z"),
      imageUrl: "https://example.test/a.jpg",
    };
    const found = { ...base, imageUrl: "https://example.test/b.jpg" };

    const result = calculateReportSimilarity(base, found);
    const visualFactor = result.matchingFactors.find(
      (f) => f.factor === "Visual Media",
    );
    expect(visualFactor).toEqual({
      factor: "Visual Media",
      weight: 10,
      score: 0.8,
      earned: 8,
      matched: true,
      details: "Both reports include photo verification",
    });
    expect(result.similarityScore).toBe(98);
  });

  it("supports injecting a custom ImageSimilarityProvider into MatchingService", async () => {
    const now = new Date("2026-10-01T10:00:00.000Z");
    prismaMock.itemReport.findUnique.mockResolvedValue({
      id: "lost-1",
      userId: "user-1",
      type: ReportType.LOST,
      status: ReportStatus.ACTIVE,
      categoryId: "cat-1",
      category: { id: "cat-1", name: "Mobile Phone" },
      itemName: "iPhone 15 Pro",
      brand: "Apple",
      color: "Blue",
      description: "Blue iPhone with clear case",
      identifyingFeatures: "Clear case",
      location: "Central Library",
      date: now,
      imageUrl: "a.jpg",
    });
    prismaMock.itemReport.findMany.mockResolvedValue([
      {
        id: "found-1",
        userId: "user-2",
        type: ReportType.FOUND,
        status: ReportStatus.ACTIVE,
        categoryId: "cat-1",
        category: { id: "cat-1", name: "Mobile Phone" },
        itemName: "iPhone 15 Pro",
        brand: "Apple",
        color: "Blue",
        description: "Blue iPhone with clear case",
        identifyingFeatures: "Clear case",
        location: "Central Library",
        date: now,
        imageUrl: "b.jpg",
        user: { id: "user-2", name: "Finder" },
      },
    ]);
    prismaMock.match.findUnique.mockResolvedValue({ id: "match-1" });
    prismaMock.match.upsert.mockImplementation(
      async ({ create }: { create: Record<string, unknown> }) => ({
        id: "match-1",
        ...create,
        lostReport: { id: "lost-1", userId: "user-1", itemName: "iPhone 15 Pro" },
        foundReport: { id: "found-1", userId: "user-2", itemName: "iPhone 15 Pro" },
      }),
    );

    const customProvider: ImageSimilarityProvider = {
      compare: vi.fn().mockResolvedValue(1.0),
    };

    const matches = await MatchingService.runMatchingForReport(
      "lost-1",
      60,
      customProvider,
    );

    expect(customProvider.compare).toHaveBeenCalledWith("a.jpg", "b.jpg");
    expect(matches[0].similarityScore).toBe(100);
  });
});
