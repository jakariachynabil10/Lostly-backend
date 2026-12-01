import { describe, expect, it } from "vitest";
import {
  createStaffNoteSchema,
  staffNotesQuerySchema,
} from "../src/validators/trust.validator";

describe("staff note validation", () => {
  it("accepts supported note targets and content", () => {
    expect(
      createStaffNoteSchema.parse({
        targetType: "USER",
        targetId: "user-1",
        body: "Reviewed account history.",
      }),
    ).toMatchObject({
      targetType: "USER",
      targetId: "user-1",
      body: "Reviewed account history.",
    });
  });

  it("requires a target and at least ten characters of note content", () => {
    expect(() =>
      staffNotesQuerySchema.parse({ targetType: "ITEM", targetId: "x" }),
    ).toThrow();
    expect(() =>
      createStaffNoteSchema.parse({
        targetType: "ACTIVITY",
        targetId: "activity-1",
        body: "short",
      }),
    ).toThrow();
  });
});
