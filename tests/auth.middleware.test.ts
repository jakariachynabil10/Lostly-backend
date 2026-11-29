import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountStatus, UserRole } from "@prisma/client";

const { findUnique, verifyAccessToken } = vi.hoisted(() => ({
  findUnique: vi.fn(),
  verifyAccessToken: vi.fn(() => ({ userId: "user-1", email: "u@example.com" })),
}));

vi.mock("../src/prisma", () => ({
  prisma: { user: { findUnique } },
}));
vi.mock("../src/utils/jwt", () => ({ verifyAccessToken }));

import {
  authMiddleware,
  requireRole,
} from "../src/middleware/auth.middleware";
import { AuthenticatedRequest } from "../src/types";

const activeUser = (role: UserRole, accountStatus = AccountStatus.ACTIVE) => ({
  id: "user-1",
  email: "u@example.com",
  name: "User",
  profileImage: null,
  role,
  accountStatus,
  trustStatus: "GOOD",
});

function request(): AuthenticatedRequest {
  return {
    headers: { authorization: "Bearer token" },
  } as AuthenticatedRequest;
}

function response() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("RBAC", () => {
  it.each([UserRole.USER, UserRole.MODERATOR])(
    "%s cannot access an admin-only endpoint",
    async (role) => {
      findUnique.mockResolvedValue(activeUser(role));
      const req = request();
      const res = response();
      const next = vi.fn();

      await authMiddleware(req, res as any, next);
      requireRole(UserRole.ADMIN)(req, res as any, next);

      expect(findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ select: expect.objectContaining({ role: true }) }),
      );
      expect(res.status).toHaveBeenCalledWith(403);
    },
  );

  it("allows an admin and uses the database role again on the next request", async () => {
    findUnique
      .mockResolvedValueOnce(activeUser(UserRole.ADMIN))
      .mockResolvedValueOnce(activeUser(UserRole.USER));
    const adminRequest = request();
    const firstNext = vi.fn();

    await authMiddleware(adminRequest, response() as any, firstNext);
    requireRole(UserRole.ADMIN)(adminRequest, response() as any, firstNext);
    expect(firstNext).toHaveBeenCalledTimes(2);

    const nextRequest = request();
    const secondResponse = response();
    await authMiddleware(nextRequest, secondResponse as any, vi.fn());
    requireRole(UserRole.ADMIN)(nextRequest, secondResponse as any, vi.fn());
    expect(secondResponse.status).toHaveBeenCalledWith(403);
    expect(findUnique).toHaveBeenCalledTimes(2);
  });

  it.each([AccountStatus.SUSPENDED, AccountStatus.BANNED, AccountStatus.DEACTIVATED])(
    "blocks a %s account with ACCOUNT_RESTRICTED",
    async (accountStatus) => {
      findUnique.mockResolvedValue(activeUser(UserRole.USER, accountStatus));
      const res = response();

      await authMiddleware(request(), res as any, vi.fn());

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ code: "ACCOUNT_RESTRICTED" }),
      );
    },
  );
});
