import { describe, expect, it } from "vitest";
import { getPagination, getTotalPages } from "../src/utils/pagination";
import { maskEmail } from "../src/utils/mask-email";

describe("staff pagination helpers", () => {
  it("normalizes page values and caps page size at 100", () => {
    expect(getPagination({ page: 0, pageSize: 101 })).toEqual({
      page: 1,
      pageSize: 100,
      skip: 0,
      take: 100,
    });
    expect(getPagination({ page: 3, pageSize: 10 })).toEqual({
      page: 3,
      pageSize: 10,
      skip: 20,
      take: 10,
    });
    expect(getPagination({}, 120).pageSize).toBe(100);
    expect(getTotalPages(21, 10)).toBe(3);
  });
});

describe("staff email masking", () => {
  it("keeps the first local-part character and complete domain", () => {
    expect(maskEmail("alex@example.test")).toBe("a***@example.test");
  });

  it("masks malformed email values without exposing them", () => {
    expect(maskEmail("invalid-address")).toBe("***");
  });
});
