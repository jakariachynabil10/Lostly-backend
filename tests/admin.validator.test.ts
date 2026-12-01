import { describe, expect, it } from "vitest";
import { auditLogsQuerySchema } from "../src/validators/audit.validator";

describe("audit log query validation", () => {
  it("accepts supported filters and caps page size at 100", () => {
    const query = auditLogsQuerySchema.parse({
      actorId: "user-1",
      action: "ROLE_CHANGED",
      targetType: "USER",
      page: "2",
      pageSize: "100",
    });

    expect(query).toMatchObject({
      actorId: "user-1",
      action: "ROLE_CHANGED",
      targetType: "USER",
      page: 2,
      pageSize: 100,
    });
  });

  it("rejects oversized pages and reversed date ranges", () => {
    expect(() => auditLogsQuerySchema.parse({ pageSize: "101" })).toThrow();
    expect(() =>
      auditLogsQuerySchema.parse({
        startDate: "2026-03-01",
        endDate: "2026-02-01",
      }),
    ).toThrow();
  });
});
