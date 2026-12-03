import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { AccountStatus, TrustStatus, UserRole } from "@prisma/client";

const {
  userFindUnique,
  userCreate,
  refreshFindUnique,
  refreshCreate,
  refreshDeleteMany,
} = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userCreate: vi.fn(),
  refreshFindUnique: vi.fn(),
  refreshCreate: vi.fn(),
  refreshDeleteMany: vi.fn(),
}));

vi.mock("../src/prisma", () => ({
  prisma: {
    user: { findUnique: userFindUnique, create: userCreate },
    refreshToken: {
      findUnique: refreshFindUnique,
      create: refreshCreate,
      deleteMany: refreshDeleteMany,
    },
  },
}));
vi.mock("../src/services/audit.service", () => ({
  AuditService: { logSafely: vi.fn() },
}));

import { AuthService } from "../src/services/auth.service";
import { signRefreshToken } from "../src/utils/jwt";
import { registerSchema, updateProfileSchema } from "../src/validators/auth.validator";

beforeEach(() => {
  vi.clearAllMocks();
  userFindUnique.mockResolvedValue(null);
  refreshFindUnique.mockResolvedValue(null);
  userCreate.mockResolvedValue({
    id: "user-1",
    name: "New User",
    email: "new@example.com",
    profileImage: null,
    role: UserRole.USER,
    trustStatus: TrustStatus.GOOD,
    accountStatus: AccountStatus.ACTIVE,
    createdAt: new Date(),
  });
  refreshCreate.mockResolvedValue({ id: "refresh-1" });
  refreshDeleteMany.mockResolvedValue({ count: 1 });
});

describe("registration and profile validation", () => {
  it("strips supplied account fields and always creates a USER", async () => {
    const input = registerSchema.parse({
      name: "New User",
      email: "new@example.com",
      password: "password1",
      role: "ADMIN",
      trustScore: 0,
      trustStatus: "FRAUD",
      accountStatus: "BANNED",
      emailVerifiedAt: "2026-01-01",
    });

    await AuthService.register(input);

    expect(userCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ role: UserRole.USER }),
      }),
    );
    expect(input).not.toHaveProperty("role");
    expect(input).not.toHaveProperty("trustScore");
    expect(input).not.toHaveProperty("accountStatus");
  });

  it("strips privileged fields from profile updates", () => {
    const profile = updateProfileSchema.parse({
      name: "Safe Name",
      role: "ADMIN",
      trustScore: 100,
      trustStatus: "GOOD",
      accountStatus: "ACTIVE",
      emailVerifiedAt: "2026-01-01",
    });

    expect(profile).toEqual({ name: "Safe Name" });
  });

  it("uses the same generic sign-in denial for restricted accounts", async () => {
    const bcrypt = await import("bcryptjs");
    userFindUnique.mockResolvedValue({
      id: "user-1",
      email: "restricted@example.com",
      password: await bcrypt.hash("password1", 4),
      accountStatus: AccountStatus.BANNED,
    });

    await expect(
      AuthService.login({
        email: "restricted@example.com",
        password: "password1",
      }),
    ).rejects.toMatchObject({
      message: "This account cannot sign in",
      statusCode: 403,
      responseCode: "ACCOUNT_RESTRICTED",
    });
    expect(refreshCreate).not.toHaveBeenCalled();
  });

  it("revokes stored refresh tokens when a restricted account tries to refresh", async () => {
    const token = signRefreshToken({
      userId: "user-1",
      email: "restricted@example.com",
    });
    refreshFindUnique.mockResolvedValue({
      id: "refresh-1",
      userId: "user-1",
      token,
      expiresAt: new Date(Date.now() + 60_000),
    });
    userFindUnique.mockResolvedValue({
      id: "user-1",
      email: "restricted@example.com",
      name: "Restricted",
      profileImage: null,
      role: UserRole.USER,
      trustStatus: TrustStatus.GOOD,
      accountStatus: AccountStatus.SUSPENDED,
    });

    await expect(AuthService.refreshToken(token)).rejects.toMatchObject({
      message: "This account cannot sign in",
      responseCode: "ACCOUNT_RESTRICTED",
    });
    expect(refreshFindUnique).toHaveBeenCalledWith({
      where: {
        token: createHash("sha256").update(token).digest("hex"),
      },
    });
    expect(refreshDeleteMany).toHaveBeenCalledWith({
      where: { userId: "user-1" },
    });
    expect(refreshCreate).not.toHaveBeenCalled();
  });
});
