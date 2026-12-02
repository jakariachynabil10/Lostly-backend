import { describe, expect, it } from "vitest";
import { staffUsersQuerySchema } from "../src/validators/trust.validator";

describe("staff user filters", () => {
  it("accepts searchable, filtered, paginated and sorted requests", () => {
    expect(
      staffUsersQuerySchema.parse({
        search: "Taylor",
        role: "MODERATOR",
        accountStatus: "ACTIVE",
        trustStatus: "GOOD",
        page: "2",
        pageSize: "50",
        sortBy: "trustScore",
        sortOrder: "asc",
      }),
    ).toMatchObject({
      search: "Taylor",
      role: "MODERATOR",
      accountStatus: "ACTIVE",
      trustStatus: "GOOD",
      page: 2,
      pageSize: 50,
      sortBy: "trustScore",
      sortOrder: "asc",
    });
  });

  it("rejects oversized pages and unsupported sort fields", () => {
    expect(() => staffUsersQuerySchema.parse({ pageSize: "101" })).toThrow();
    expect(() => staffUsersQuerySchema.parse({ sortBy: "password" })).toThrow();
  });
});
