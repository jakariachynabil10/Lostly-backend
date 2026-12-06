import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  itemReportFindUnique: vi.fn(),
  itemReportFindMany: vi.fn(),
}));

vi.mock("../src/prisma", () => ({
  prisma: {
    itemReport: {
      findUnique: mocks.itemReportFindUnique,
      findMany: mocks.itemReportFindMany,
    },
  },
}));

import { MatchingService } from "../src/services/matching.service";

describe("Matching candidate cap", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("prefilters opposite ACTIVE reports, excludes the reporter, and caps at 500", async () => {
    mocks.itemReportFindUnique.mockResolvedValue({
      id: "report-1",
      userId: "user-1",
      type: "LOST",
      status: "ACTIVE",
      category: { id: "category-1", name: "Phone" },
      categoryId: "category-1",
    });
    mocks.itemReportFindMany.mockResolvedValue([]);

    await MatchingService.runMatchingForReport("report-1");

    expect(mocks.itemReportFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          type: "FOUND",
          status: "ACTIVE",
          userId: { not: "user-1" },
        }),
        orderBy: { createdAt: "desc" },
        take: 500,
      }),
    );
  });
});
