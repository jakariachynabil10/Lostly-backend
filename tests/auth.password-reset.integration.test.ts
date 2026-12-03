import { afterAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createHash, randomBytes } from "node:crypto";
import { app } from "../src/app";
import { prisma } from "../src/prisma";
import { hashPassword } from "../src/utils/password";

const emailMock = vi.hoisted(() => ({
  send: vi.fn(
    async (_options: {
      to: string;
      subject: string;
      text: string;
      html?: string;
    }) => undefined,
  ),
}));

vi.mock("../src/utils/email", () => ({
  sendEmailSafely: emailMock.send,
}));

describe("password reset and settings password APIs", () => {
  const suffix = `${Date.now()}-${randomBytes(4).toString("hex")}`;
  const createdUserIds: string[] = [];
  const originalPassword = "P4-original-password!";
  const nextPassword = "P4-new-password!";

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: {
          targetId: { in: createdUserIds },
          action: { in: ["PASSWORD_RESET", "PASSWORD_CHANGED"] },
        },
      });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  async function createUser(
    label: string,
    options: { verified?: boolean; accountStatus?: "ACTIVE" | "SUSPENDED" | "BANNED" } = {},
  ) {
    const user = await prisma.user.create({
      data: {
        name: `P4 ${label}`,
        email: `p4+${label}-${suffix}@example.test`,
        password: await hashPassword(originalPassword),
        emailVerifiedAt: options.verified === false ? null : new Date(),
        accountStatus: options.accountStatus ?? "ACTIVE",
      },
    });
    createdUserIds.push(user.id);
    return user;
  }

  function lastResetToken(): string {
    const calls = emailMock.send.mock.calls;
    const message = calls[calls.length - 1]?.[0];
    const match = message?.text.match(/reset-password\?token=([a-f0-9]+)/);
    if (!match) throw new Error("Reset email did not contain a reset link.");
    return match[1];
  }

  async function requestReset(email: string) {
    return request(app).post("/api/auth/forgot-password").send({ email });
  }

  it("uses an identical neutral response for known, unknown, and unverified addresses", async () => {
    const verified = await createUser("known");
    const unverified = await createUser("unverified", { verified: false });
    emailMock.send.mockClear();

    const knownResponse = await requestReset(verified.email);
    const unknownResponse = await requestReset(`p4+unknown-${suffix}@example.test`);
    const unverifiedResponse = await requestReset(unverified.email);

    expect(knownResponse.status).toBe(200);
    expect(unknownResponse.status).toBe(200);
    expect(unverifiedResponse.status).toBe(200);
    expect(knownResponse.body).toEqual(unknownResponse.body);
    expect(knownResponse.body).toEqual(unverifiedResponse.body);
    expect(emailMock.send).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(knownResponse.body)).not.toContain(lastResetToken());
    expect(JSON.stringify(knownResponse.body)).not.toContain(originalPassword);
  });

  it("hashes tokens, invalidates older links, consumes a link once, and revokes refresh tokens", async () => {
    const user = await createUser("rotate");
    const login = await request(app)
      .post("/api/auth/login")
      .send({ email: user.email, password: originalPassword });
    expect(login.status).toBe(200);
    const oldRefreshToken = login.body.data.refreshToken as string;

    emailMock.send.mockClear();
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await requestReset(user.email);
    const firstToken = lastResetToken();
    await requestReset(user.email);
    const currentToken = lastResetToken();
    const stored = await prisma.passwordResetToken.findUnique({
      where: { tokenHash: createHash("sha256").update(currentToken).digest("hex") },
    });
    expect(stored?.tokenHash).not.toBe(currentToken);
    expect(stored?.tokenHash).toBe(
      createHash("sha256").update(currentToken).digest("hex"),
    );

    const staleResponse = await request(app)
      .post("/api/auth/reset-password")
      .send({ token: firstToken, newPassword: nextPassword });
    expect(staleResponse.status).toBe(400);

    const resetResponse = await request(app)
      .post("/api/auth/reset-password")
      .send({ token: currentToken, newPassword: nextPassword });
    expect(resetResponse.status).toBe(200);
    expect(JSON.stringify(resetResponse.body)).not.toContain(currentToken);
    expect(JSON.stringify(resetResponse.body)).not.toContain(nextPassword);

    const secondUse = await request(app)
      .post("/api/auth/reset-password")
      .send({ token: currentToken, newPassword: originalPassword });
    expect(secondUse.status).toBe(400);
    const unknownToken = await request(app)
      .post("/api/auth/reset-password")
      .send({ token: randomBytes(32).toString("hex"), newPassword: originalPassword });
    expect(unknownToken.body).toEqual(secondUse.body);
    const capturedLogs = JSON.stringify([
      ...logSpy.mock.calls,
      ...errorSpy.mock.calls,
    ]);
    expect(capturedLogs).not.toContain(currentToken);
    expect(capturedLogs).not.toContain(nextPassword);
    logSpy.mockRestore();
    errorSpy.mockRestore();
    const oldRefreshResponse = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: oldRefreshToken });
    expect(oldRefreshResponse.status).toBe(401);

    const newLogin = await request(app)
      .post("/api/auth/login")
      .send({ email: user.email, password: nextPassword });
    expect(newLogin.status).toBe(200);
    const audit = await prisma.auditLog.findFirst({
      where: { action: "PASSWORD_RESET", targetId: user.id },
    });
    expect(audit).not.toBeNull();
    expect(JSON.stringify(audit?.metadata)).not.toContain(currentToken);
  });

  it("rejects expired links and leaves unverified and restricted account status unchanged", async () => {
    const expiredUser = await createUser("expired");
    emailMock.send.mockClear();
    await requestReset(expiredUser.email);
    const expiredToken = lastResetToken();
    await prisma.passwordResetToken.update({
      where: {
        tokenHash: createHash("sha256").update(expiredToken).digest("hex"),
      },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const expiredResponse = await request(app)
      .post("/api/auth/reset-password")
      .send({ token: expiredToken, newPassword: nextPassword });
    expect(expiredResponse.status).toBe(400);
    expect(expiredResponse.body).toEqual({
      success: false,
      message: "Invalid or expired password reset link.",
      errors: [],
    });
    const unknownResponse = await request(app)
      .post("/api/auth/reset-password")
      .send({ token: randomBytes(32).toString("hex"), newPassword: nextPassword });
    expect(unknownResponse.body).toEqual(expiredResponse.body);

    const unverified = await createUser("unverified-reset", { verified: false });
    await requestReset(unverified.email);
    const unverifiedToken = lastResetToken();
    const unverifiedReset = await request(app)
      .post("/api/auth/reset-password")
      .send({ token: unverifiedToken, newPassword: nextPassword });
    expect(unverifiedReset.status).toBe(200);
    const afterReset = await prisma.user.findUniqueOrThrow({
      where: { id: unverified.id },
    });
    expect(afterReset.emailVerifiedAt).toBeNull();

    const restricted = await createUser("restricted", { accountStatus: "SUSPENDED" });
    await requestReset(restricted.email);
    const restrictedToken = lastResetToken();
    const restrictedReset = await request(app)
      .post("/api/auth/reset-password")
      .send({ token: restrictedToken, newPassword: nextPassword });
    expect(restrictedReset.status).toBe(200);
    const restrictedLogin = await request(app)
      .post("/api/auth/login")
      .send({ email: restricted.email, password: nextPassword });
    expect(restrictedLogin.status).toBe(403);
    expect(restrictedLogin.body.code).toBe("ACCOUNT_RESTRICTED");
  });

  it("rejects a wrong or reused current password and preserves only the current refresh token", async () => {
    const user = await createUser("change");
    const firstLogin = await request(app)
      .post("/api/auth/login")
      .send({ email: user.email, password: originalPassword });
    const secondLogin = await request(app)
      .post("/api/auth/login")
      .send({ email: user.email, password: originalPassword });
    expect(firstLogin.status).toBe(200);
    expect(secondLogin.status).toBe(200);

    const wrongPassword = await request(app)
      .patch("/api/users/me/password")
      .set("Authorization", `Bearer ${firstLogin.body.data.accessToken}`)
      .send({ currentPassword: "wrong-password", newPassword: nextPassword });
    expect(wrongPassword.status).toBe(400);
    const reusedPassword = await request(app)
      .patch("/api/users/me/password")
      .set("Authorization", `Bearer ${firstLogin.body.data.accessToken}`)
      .send({ currentPassword: originalPassword, newPassword: originalPassword });
    expect(reusedPassword.status).toBe(400);

    const changed = await request(app)
      .patch("/api/users/me/password")
      .set("Authorization", `Bearer ${firstLogin.body.data.accessToken}`)
      .set("X-Refresh-Token", firstLogin.body.data.refreshToken)
      .send({ currentPassword: originalPassword, newPassword: nextPassword });
    expect(changed.status).toBe(200);
    const remaining = await prisma.refreshToken.findMany({
      where: { userId: user.id },
    });
    expect(remaining.map((token) => token.token)).toEqual([
      createHash("sha256")
        .update(firstLogin.body.data.refreshToken as string)
        .digest("hex"),
    ]);
    const audit = await prisma.auditLog.findFirst({
      where: { action: "PASSWORD_CHANGED", targetId: user.id },
    });
    expect(audit).not.toBeNull();
  });

  it("applies email and IP rate limits after functional checks", async () => {
    const limitedEmail = `p4+rate-email-${suffix}@example.test`;
    const emailResponses: Array<{ status: number }> = [];
    for (let index = 0; index < 6; index += 1) {
      emailResponses.push(await requestReset(limitedEmail));
    }
    expect(emailResponses.slice(0, 5).every((response) => response.status === 200)).toBe(true);
    expect(emailResponses[5].status).toBe(429);

    const ipResponses: Array<{ status: number }> = [];
    for (let index = 0; index < 21; index += 1) {
      ipResponses.push(
        await requestReset(`p4+rate-ip-${index}-${suffix}@example.test`),
      );
    }
    expect(ipResponses.some((response) => response.status === 429)).toBe(true);
  });
});
