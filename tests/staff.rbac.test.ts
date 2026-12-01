import { describe, expect, it, vi } from "vitest";
import { Response, NextFunction } from "express";
import { UserRole } from "@prisma/client";
import { requireRole } from "../src/middleware/auth.middleware";
import { AuthenticatedRequest } from "../src/types";

function request(role: UserRole): AuthenticatedRequest {
  return { user: { id: "staff-user", role } } as AuthenticatedRequest;
}

function response() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  } as unknown as Response;
}

describe("staff and admin dashboard role access", () => {
  it.each([
    [UserRole.USER, 403],
    [UserRole.MODERATOR, 200],
    [UserRole.ADMIN, 200],
  ] as const)("staff overview allows %s according to role", (role, expectedStatus) => {
    const res = response();
    const next = vi.fn() as NextFunction;

    requireRole(UserRole.MODERATOR, UserRole.ADMIN)(
      request(role),
      res,
      next,
    );

    if (expectedStatus === 403) {
      expect(res.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();
    } else {
      expect(next).toHaveBeenCalledOnce();
    }
  });

  it.each([
    [UserRole.USER, false],
    [UserRole.MODERATOR, false],
    [UserRole.ADMIN, true],
  ] as const)("admin stats access for %s matches admin-only policy", (role, allowed) => {
    const res = response();
    const next = vi.fn() as NextFunction;

    requireRole(UserRole.ADMIN)(request(role), res, next);

    if (allowed) {
      expect(next).toHaveBeenCalledOnce();
      expect(res.status).not.toHaveBeenCalled();
    } else {
      expect(res.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();
    }
  });
});
