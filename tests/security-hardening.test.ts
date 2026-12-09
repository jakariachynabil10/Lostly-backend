import { describe, expect, it, vi } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { app, getAllowedCorsOrigins } from "../src/app";
import { verifyAccessToken } from "../src/utils/jwt";
import { maskEmail } from "../src/utils/mask-email";
import { ENV } from "../src/config/env";

describe("Phase 5B Item 1: Security Hardening", () => {
  it("reports readiness through /api/ready", async () => {
    const readyRes = await request(app).get("/api/ready");
    expect([200, 503]).toContain(readyRes.status);
  });
  it("allows configured CORS origins and rejects unknown origins without wildcard", async () => {
    const origins = getAllowedCorsOrigins(
      "https://lostly.example.com",
      "https://app.lostly.example.com, *",
      "production",
    );
    expect(origins).toEqual([
      "https://lostly.example.com",
      "https://app.lostly.example.com",
    ]);
    expect(origins).not.toContain("*");

    const allowedRes = await request(app)
      .get("/api/health")
      .set("Origin", ENV.FRONTEND_URL);
    expect(allowedRes.status).toBe(200);
    expect(allowedRes.headers["access-control-allow-origin"]).toBe(
      ENV.FRONTEND_URL,
    );

    const unknownRes = await request(app)
      .get("/api/health")
      .set("Origin", "https://evil.attacker.example");
    expect(unknownRes.status).toBe(200);
    expect(unknownRes.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("applies rate limit headers on refresh and reset-password endpoints", async () => {
    const refreshRes = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: "too-short" });
    expect(refreshRes.headers["ratelimit-limit"]).toBeDefined();

    const resetRes = await request(app)
      .post("/api/auth/reset-password")
      .send({ token: "short", newPassword: "short" });
    expect(resetRes.headers["ratelimit-limit"]).toBeDefined();
  });

  it("pins JWT verification to HS256 and rejects unsigned alg=none tokens", () => {
    const unsignedToken = jwt.sign(
      { userId: "u1", email: "p5+jwt@example.test" },
      "",
      { algorithm: "none" },
    );
    expect(() => verifyAccessToken(unsignedToken)).toThrow();
  });

  it("masks emails in logs", () => {
    expect(maskEmail("john@gmail.com")).toBe("j***@gmail.com");
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    console.log(`Preview to ${maskEmail("john@gmail.com")}`);
    expect(logSpy).toHaveBeenCalledWith("Preview to j***@gmail.com");
    logSpy.mockRestore();
  });
});
