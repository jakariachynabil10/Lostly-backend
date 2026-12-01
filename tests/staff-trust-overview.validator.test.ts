import { describe, expect, it } from "vitest";
import { staffTrustOverviewQuerySchema } from "../src/validators/trust.validator";

describe("staff trust overview query validation", () => {
  it("accepts supported flagged-user filters", () => {
    expect(
      staffTrustOverviewQuerySchema.parse({
        trustStatus: "FRAUD",
        page: "3",
        pageSize: "50",
        sortBy: "trustScore",
        sortOrder: "asc",
      }),
    ).toMatchObject({
      trustStatus: "FRAUD",
      page: 3,
      pageSize: 50,
      sortBy: "trustScore",
      sortOrder: "asc",
    });
  });

  it("rejects non-fraud statuses and oversized pages", () => {
    expect(() =>
      staffTrustOverviewQuerySchema.parse({ trustStatus: "GOOD" }),
    ).toThrow();
    expect(() =>
      staffTrustOverviewQuerySchema.parse({ pageSize: "101" }),
    ).toThrow();
  });
});
