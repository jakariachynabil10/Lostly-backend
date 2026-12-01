import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userCreate: vi.fn(),
  userDelete: vi.fn(),
  hashPassword: vi.fn(),
  createTransport: vi.fn(),
}));

vi.mock("../src/prisma", () => ({
  prisma: {
    user: {
      findUnique: mocks.userFindUnique,
      create: mocks.userCreate,
      delete: mocks.userDelete,
    },
  },
}));
vi.mock("../src/utils/password", () => ({
  hashPassword: mocks.hashPassword,
  comparePassword: vi.fn(),
}));
vi.mock("../src/services/audit.service", () => ({
  AuditService: { logSafely: vi.fn() },
}));
vi.mock("nodemailer", () => ({
  default: { createTransport: mocks.createTransport },
}));
vi.mock("../src/services/email-verification.service", () => ({
  EmailVerificationService: {
    sendCodeForUser: async (_userId: string, email: string) => {
      const { sendEmailSafely } = await import("../src/utils/email");
      await sendEmailSafely({
        to: email,
        subject: "Verification",
        text: "Verification code",
      });
    },
  },
}));

import { AuthService } from "../src/services/auth.service";

describe("registration with SMTP delivery", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EMAIL_PROVIDER", "");
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("SMTP_HOST", "smtp.example.com");
    vi.stubEnv("SMTP_USER", "sender@example.com");
    vi.stubEnv("SMTP_PASS", "smtp-private-password");
    vi.stubEnv("SMTP_PORT", "587");
    vi.stubEnv("SMTP_SECURE", "false");
    vi.stubEnv("EMAIL_FROM", "");
    vi.clearAllMocks();
    mocks.userFindUnique.mockResolvedValue(null);
    mocks.userCreate.mockResolvedValue({
      id: "created-user",
      name: "New User",
      email: "new@example.com",
      profileImage: null,
      role: "USER",
      trustStatus: "GOOD",
      accountStatus: "ACTIVE",
      createdAt: new Date(),
    });
    mocks.hashPassword.mockResolvedValue("hashed-password");
    mocks.userDelete.mockResolvedValue({ id: "created-user" });
    mocks.createTransport.mockReturnValue({
      sendMail: vi.fn().mockRejectedValue(
        Object.assign(new Error("Authentication failed"), { code: "EAUTH" }),
      ),
      close: vi.fn(),
    });
  });

  it("returns delivery unavailable and rolls back the newly created user", async () => {
    await expect(
      AuthService.register({
        name: "New User",
        email: "new@example.com",
        password: "password1",
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "EMAIL_DELIVERY_UNAVAILABLE",
    });

    expect(mocks.userDelete).toHaveBeenCalledWith({
      where: { id: "created-user" },
    });
  });
});
