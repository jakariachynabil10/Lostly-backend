import { describe, expect, it } from "vitest";
import {
  categoryListQuerySchema,
  createCategorySchema,
  updateCategorySchema,
} from "../src/validators/category.validator";

describe("admin category validation", () => {
  it("accepts paginated category searches", () => {
    expect(categoryListQuerySchema.parse({ search: "keys", page: "2", pageSize: "50" }))
      .toMatchObject({ search: "keys", page: 2, pageSize: 50 });
  });

  it("requires a reason and a category change", () => {
    expect(() => createCategorySchema.parse({ name: "Keys", reason: "too short" })).toThrow();
    expect(() => updateCategorySchema.parse({ reason: "Valid reason length" })).toThrow();
    expect(() =>
      updateCategorySchema.parse({ isActive: false, reason: "Valid reason length" }),
    ).not.toThrow();
  });
});
