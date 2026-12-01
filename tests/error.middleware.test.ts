import { describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";
import { errorHandler } from "../src/middleware/error.middleware";

describe("errorHandler", () => {
  it("maps the active-claim unique index to the stable 409 error shape", () => {
    const error = Object.assign(new Error("Unique constraint failed"), {
      code: "P2002",
      meta: { target: "unique_active_claim_per_match_claimant" },
    });
    const response = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    };

    errorHandler(error, {} as any, response as any, vi.fn() as any);

    expect(response.status).toHaveBeenCalledWith(409);
    expect(response.json).toHaveBeenCalledWith({
      success: false,
      message: "You already have an active claim for this match.",
      errors: [],
    });
  });

  it("maps a duplicate answer for one question to its stable 409 response", () => {
    const error = Object.assign(new Error("Unique constraint failed"), {
      code: "P2002",
      meta: { target: ["questionId"] },
    });
    const response = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    };

    errorHandler(error, {} as any, response as any, vi.fn() as any);

    expect(response.status).toHaveBeenCalledWith(409);
    expect(response.json).toHaveBeenCalledWith({
      success: false,
      message: "This question has already been answered.",
      errors: [],
    });
  });

  it("hides internal error messages in 500 responses", () => {
    const response = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    };

    errorHandler(
      new Error("database password or query details"),
      {} as any,
      response as any,
      vi.fn() as any,
    );

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      success: false,
      message: "Internal server error",
      errors: [],
    });
  });

  it("avoids a second generic log for email delivery failures", () => {
    const response = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    };
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = Object.assign(
      new Error("Email delivery is unavailable. Please try again later."),
      { statusCode: 503, code: "EMAIL_DELIVERY_UNAVAILABLE" },
    );

    errorHandler(
      error,
      {} as Request,
      response as unknown as Response,
      vi.fn() as NextFunction,
    );

    expect(response.status).toHaveBeenCalledWith(503);
    expect(errorLog).not.toHaveBeenCalled();
  });

  it("maps generic P2002 to 409 without exposing field or table names", () => {
    const error = Object.assign(new Error("Unique constraint failed on RefreshToken.token"), {
      code: "P2002",
      meta: { target: ["token"], modelName: "RefreshToken" },
    });
    const response = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    };

    errorHandler(
      error,
      {} as Request,
      response as unknown as Response,
      vi.fn() as NextFunction,
    );

    expect(response.status).toHaveBeenCalledWith(409);
    expect(response.json).toHaveBeenCalledWith({
      success: false,
      message: "A conflicting record already exists.",
      errors: [],
    });
  });
});
