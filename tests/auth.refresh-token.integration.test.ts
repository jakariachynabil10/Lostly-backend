import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app";
import { prisma } from "../src/prisma";
import { hashPassword } from "../src/utils/password";
import { EmailVerificationService } from "../src/services/email-verification.service";
import { verifyRefreshToken } from "../src/utils/jwt";

describe("Auth refresh-token uniqueness & post-verification login (HTTP)", () => {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const createdUserIds: string[] = [];

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  it("allows two logins in the same second with distinct refresh tokens", async () => {
    const email = `fix3b+login-dup-${suffix}@example.test`;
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
    const email = `fix3b+verify-login-${suffix}@example.test`;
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
});
