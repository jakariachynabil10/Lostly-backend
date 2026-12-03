import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createHash, randomBytes } from "node:crypto";
import { app } from "../src/app";
import { prisma } from "../src/prisma";
import { hashPassword } from "../src/utils/password";
import { EmailVerificationService } from "../src/services/email-verification.service";
import { verifyRefreshToken } from "../src/utils/jwt";

describe("Auth refresh-token uniqueness & post-verification login (HTTP)", () => {
  const suffix = `${Date.now()}-${randomBytes(4).toString("hex")}`;
  const createdUserIds: string[] = [];

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  it("allows two logins in the same second with distinct refresh tokens", async () => {
    const email = `f6+login-dup-${suffix}@example.test`;
    const password = "Fix3b-Test-Pass-2026!";
    const hashedPassword = await hashPassword(password);
    const user = await prisma.user.create({
      data: {
        name: "Fix3B Dup Login",
        email,
        password: hashedPassword,
        emailVerifiedAt: new Date(),
      },
    });
    createdUserIds.push(user.id);

    const [res1, res2] = await Promise.all([
      request(app).post("/api/auth/login").send({ email, password }),
      request(app).post("/api/auth/login").send({ email, password }),
    ]);

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    const rt1 = res1.body.data.refreshToken as string;
    const rt2 = res2.body.data.refreshToken as string;
    expect(rt1).toBeTruthy();
    expect(rt2).toBeTruthy();
    expect(rt1).not.toBe(rt2);
    expect(verifyRefreshToken(rt1)).toBeTruthy();
    expect(verifyRefreshToken(rt2)).toBeTruthy();
  });

  it("allows logging in right after email verification in the same second", async () => {
    const email = `f6+verify-login-${suffix}@example.test`;
    const password = "Fix3b-Test-Pass-2026!";
    const hashedPassword = await hashPassword(password);
    const user = await prisma.user.create({
      data: {
        name: "Fix3B Verify Login",
        email,
        password: hashedPassword,
        emailVerifiedAt: null,
      },
    });
    createdUserIds.push(user.id);

    const code = "123456";
    await prisma.emailVerificationCode.create({
      data: {
        userId: user.id,
        codeHash: EmailVerificationService.createCodeHash(code),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      },
    });

    const verifyRes = await request(app)
      .post("/api/auth/verify-email")
      .send({ email, code });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.refreshToken).toBeTruthy();

    const loginRes = await request(app)
      .post("/api/auth/login")
      .send({ email, password });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.refreshToken).toBeTruthy();
    expect(loginRes.body.data.refreshToken).not.toBe(
      verifyRes.body.data.refreshToken,
    );
  });

  it("stores only token hashes and hashes refresh, rotation, and logout lookups", async () => {
    const email = `f6+hash-refresh-${suffix}@example.test`;
    const password = "F6-Refresh-Token-Test-2026!";
    const user = await prisma.user.create({
      data: {
        name: "F6 Refresh Hash",
        email,
        password: await hashPassword(password),
        emailVerifiedAt: new Date(),
      },
    });
    createdUserIds.push(user.id);

    const login = await request(app)
      .post("/api/auth/login")
      .send({ email, password });
    expect(login.status).toBe(200);
    const firstToken = login.body.data.refreshToken as string;
    const firstHash = createHash("sha256").update(firstToken).digest("hex");
    const storedAfterLogin = await prisma.refreshToken.findUnique({
      where: { token: firstHash },
    });
    expect(storedAfterLogin?.token).toBe(firstHash);
    expect(
      await prisma.refreshToken.findUnique({ where: { token: firstToken } }),
    ).toBeNull();

    const refresh = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: firstToken });
    expect(refresh.status).toBe(200);
    const rotatedToken = refresh.body.data.refreshToken as string;
    expect(rotatedToken).not.toBe(firstToken);
    expect(
      await request(app)
        .post("/api/auth/refresh")
        .send({ refreshToken: firstToken }),
    ).toMatchObject({ status: 401 });

    const rotatedHash = createHash("sha256").update(rotatedToken).digest("hex");
    expect(
      await prisma.refreshToken.findUnique({ where: { token: rotatedHash } }),
    ).toMatchObject({ token: rotatedHash, userId: user.id });
    expect(
      await prisma.refreshToken.findUnique({ where: { token: rotatedToken } }),
    ).toBeNull();

    const logout = await request(app)
      .post("/api/auth/logout")
      .send({ refreshToken: rotatedToken });
    expect(logout.status).toBe(200);
    expect(
      await prisma.refreshToken.findUnique({ where: { token: rotatedHash } }),
    ).toBeNull();
    expect(
      (
        await request(app)
          .post("/api/auth/refresh")
          .send({ refreshToken: rotatedToken })
      ).status,
    ).toBe(401);
  });

  it("does not authenticate a raw refresh token stored in the token column", async () => {
    const email = `f6+raw-refresh-${suffix}@example.test`;
    const password = "F6-Raw-Refresh-Test-2026!";
    const user = await prisma.user.create({
      data: {
        name: "F6 Raw Refresh",
        email,
        password: await hashPassword(password),
        emailVerifiedAt: new Date(),
      },
    });
    createdUserIds.push(user.id);

    const login = await request(app)
      .post("/api/auth/login")
      .send({ email, password });
    expect(login.status).toBe(200);
    const rawToken = login.body.data.refreshToken as string;
    const rawTokenHash = createHash("sha256").update(rawToken).digest("hex");
    await prisma.refreshToken.update({
      where: { token: rawTokenHash },
      data: { token: rawToken },
    });

    const refresh = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: rawToken });
    expect(refresh.status).toBe(401);
    expect(
      await prisma.refreshToken.findUnique({ where: { token: rawToken } }),
    ).not.toBeNull();
  });
});
