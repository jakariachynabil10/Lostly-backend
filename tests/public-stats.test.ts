import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { ClaimStatus, ReportStatus } from "@prisma/client";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    itemReport: { count: vi.fn() },
    claim: { count: vi.fn() },
    category: { count: vi.fn() },
  },
}));

vi.mock("../src/prisma", () => ({ prisma: prismaMock }));

import { app } from "../src/app";
import { PublicService } from "../src/services/public.service";

describe("GET /api/public/stats", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    PublicService.clearStatsCache();
  });

  it("returns aggregate counts only without auth, excluding REJECTED reports", async () => {
    prismaMock.itemReport.count
      .mockResolvedValueOnce(18)
      .mockResolvedValueOnce(11);
    prismaMock.claim.count.mockResolvedValueOnce(5);
    prismaMock.category.count.mockResolvedValueOnce(14);

    const res = await request(app).get("/api/public/stats");

    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("public, max-age=60");
    expect(res.body).toEqual({
      success: true,
      data: {
        totalReports: 18,
        activeReports: 11,
        recoveries: 5,
        categoriesCount: 14,
      },
    });
    expect(Object.keys(res.body.data).sort()).toEqual([
      "activeReports",
      "categoriesCount",
      "recoveries",
      "totalReports",
    ]);
    expect(prismaMock.itemReport.count).toHaveBeenNthCalledWith(1, {
      where: { status: { not: ReportStatus.REJECTED } },
    });
    expect(prismaMock.itemReport.count).toHaveBeenNthCalledWith(2, {
      where: {
        status: {
          in: [
            ReportStatus.ACTIVE,
            ReportStatus.MATCH_FOUND,
            ReportStatus.CLAIM_PENDING,
          ],
        },
      },
    });
    expect(prismaMock.claim.count).toHaveBeenCalledWith({
      where: { status: ClaimStatus.COMPLETED },
    });
  });

  it("caches results for 60 seconds across consecutive requests", async () => {
    prismaMock.itemReport.count
      .mockResolvedValueOnce(20)
      .mockResolvedValueOnce(9);
    prismaMock.claim.count.mockResolvedValueOnce(4);
    prismaMock.category.count.mockResolvedValueOnce(10);

    const first = await request(app).get("/api/public/stats");
    const second = await request(app).get("/api/public/stats");

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(prismaMock.itemReport.count).toHaveBeenCalledTimes(2);
    expect(prismaMock.claim.count).toHaveBeenCalledTimes(1);
    expect(prismaMock.category.count).toHaveBeenCalledTimes(1);
  });
});
