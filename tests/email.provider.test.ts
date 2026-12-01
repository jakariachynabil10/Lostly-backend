import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveEmailProvider } from "../src/config/env";

const mocks = vi.hoisted(() => ({
  createTransport: vi.fn(),
}));

vi.mock("nodemailer", () => ({
  default: { createTransport: mocks.createTransport },
}));

import { sendEmailSafely } from "../src/utils/email";

type Provider = "smtp" | "resend" | "console" | "none";
type Environment = "development" | "production";

const autoDetectionCases: Array<
  [boolean, boolean, boolean, boolean, Environment, Provider]
> = [];
for (const host of [false, true]) {
  for (const user of [false, true]) {
    for (const password of [false, true]) {
      for (const resend of [false, true]) {
        for (const environment of ["development", "production"] as const) {
          const provider: Provider =
            host && user && password
              ? "smtp"
              : resend
                ? "resend"
                : environment === "development"
                  ? "console"
                  : "none";
          autoDetectionCases.push([
            host,
            user,
            password,
            resend,
            environment,
            provider,
          ]);
        }
      }
    }
  }
}

const environmentKeys = [
  "NODE_ENV",
  "EMAIL_PROVIDER",
  "EMAIL_FROM",
  "RESEND_API_KEY",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_SECURE",
  "SMTP_USER",
  "SMTP_PASS",
] as const;

function setEnvironment(values: Record<string, string>): void {
  for (const key of environmentKeys) {
    vi.stubEnv(key, values[key] || "");
  }
}

describe("email provider selection and delivery", () => {
  let smtpSendMail: ReturnType<typeof vi.fn>;
  let smtpClose: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    setEnvironment({ NODE_ENV: "development" });
    vi.stubGlobal("fetch", vi.fn());
    smtpSendMail = vi.fn().mockResolvedValue({ messageId: "sent" });
    smtpClose = vi.fn();
    mocks.createTransport.mockReset();
    mocks.createTransport.mockReturnValue({
      sendMail: smtpSendMail,
      close: smtpClose,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each(autoDetectionCases)(
    "auto-detects provider for SMTP host=%s user=%s pass=%s resend=%s env=%s",
    (host, user, password, resend, nodeEnv, expected) => {
      const env: NodeJS.ProcessEnv = { NODE_ENV: nodeEnv };
      if (host) env.SMTP_HOST = "smtp.example.com";
      if (user) env.SMTP_USER = "sender@example.com";
      if (password) env.SMTP_PASS = "password";
      if (resend) env.RESEND_API_KEY = "resend-key";

      expect(resolveEmailProvider(env)).toBe(expected);
    },
  );

  it("uses a configured provider override", () => {
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "production",
      EMAIL_PROVIDER: "smtp",
      RESEND_API_KEY: "resend-key",
    };

    expect(resolveEmailProvider(env)).toBe("smtp");
  });

  it("sends through SMTP with defaults, credentials, and SMTP_USER as sender", async () => {
    setEnvironment({
      NODE_ENV: "production",
      SMTP_HOST: "smtp.example.com",
      SMTP_USER: "sender@example.com",
      SMTP_PASS: "smtp-private-password",
    });

    await expect(
      sendEmailSafely({
        to: "recipient@example.com",
        subject: "Verification",
        text: "A private verification code",
      }),
    ).resolves.toBeUndefined();

    expect(mocks.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: "smtp.example.com",
        port: 587,
        secure: false,
        auth: { user: "sender@example.com", pass: "smtp-private-password" },
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 10_000,
      }),
    );
    expect(smtpSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "sender@example.com",
        to: "recipient@example.com",
      }),
    );
    expect(smtpClose).toHaveBeenCalledOnce();
  });

  it("removes Gmail app-password display whitespace before SMTP auth", async () => {
    setEnvironment({
      NODE_ENV: "production",
      SMTP_HOST: "smtp.gmail.com",
      SMTP_USER: "sender@gmail.com",
      SMTP_PASS: "abcd efgh ijkl mnop",
    });

    await sendEmailSafely({
      to: "recipient@example.com",
      subject: "Verification",
      text: "Verification message",
    });

    expect(mocks.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        auth: { user: "sender@gmail.com", pass: "abcdefghijklmnop" },
      }),
    );
  });

  it("uses Resend when selected and reports provider failure as 503", async () => {
    setEnvironment({
      NODE_ENV: "production",
      EMAIL_PROVIDER: "resend",
      RESEND_API_KEY: "resend-private-key",
    });
    vi.mocked(fetch).mockResolvedValue(
      new Response(null, { status: 403, statusText: "Forbidden" }),
    );
    const failureLog = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      sendEmailSafely({
        to: "recipient@example.com",
        subject: "Verification",
        text: "Code 123456",
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "EMAIL_DELIVERY_UNAVAILABLE",
    });

    expect(failureLog).toHaveBeenCalledOnce();
    expect(failureLog).toHaveBeenCalledWith(
      "email send failed: resend HTTP_403",
    );
  });

  it("uses the console fallback only in development", async () => {
    const preview = vi.spyOn(console, "log").mockImplementation(() => {});
    await sendEmailSafely({
      to: "recipient@example.com",
      subject: "Verification",
      text: "Code 123456",
    });
    expect(preview).toHaveBeenCalledOnce();

    setEnvironment({ NODE_ENV: "production" });
    await expect(
      sendEmailSafely({
        to: "recipient@example.com",
        subject: "Verification",
        text: "Code 123456",
      }),
    ).rejects.toMatchObject({ statusCode: 503 });
    expect(preview).toHaveBeenCalledOnce();
  });

  it("redacts all sensitive values from SMTP failure logs", async () => {
    const address = "private.recipient@gmail.com";
    const password = "smtp-super-secret";
    const key = "resend-super-secret";
    const code = "654321";
    const text = `Verification code ${code}`;
    setEnvironment({
      NODE_ENV: "production",
      SMTP_HOST: "smtp.example.com",
      SMTP_USER: "sender@gmail.com",
      SMTP_PASS: password,
      RESEND_API_KEY: key,
    });
    smtpSendMail.mockRejectedValue(
      Object.assign(new Error(`${password} ${key} ${address} ${text}`), {
        code: "EAUTH",
      }),
    );
    const failureLog = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      sendEmailSafely({ to: address, subject: "Verification", text }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "EMAIL_DELIVERY_UNAVAILABLE",
    });

    expect(failureLog).toHaveBeenCalledOnce();
    const logged = failureLog.mock.calls.flat().join(" ");
    for (const secret of [password, key, code, text, address]) {
      expect(logged).not.toContain(secret);
    }
    expect(logged).toBe("email send failed: smtp EAUTH");
  });

  it("fails and closes SMTP after the 10-second send timeout", async () => {
    setEnvironment({
      NODE_ENV: "production",
      SMTP_HOST: "smtp.example.com",
      SMTP_USER: "sender@example.com",
      SMTP_PASS: "smtp-private-password",
    });
    smtpSendMail.mockReturnValue(new Promise(() => {}));
    const failureLog = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.useFakeTimers();

    const pending = sendEmailSafely({
      to: "recipient@example.com",
      subject: "Verification",
      text: "Code 123456",
    });
    const expectedFailure = expect(pending).rejects.toMatchObject({
      statusCode: 503,
      code: "EMAIL_DELIVERY_UNAVAILABLE",
    });
    await vi.advanceTimersByTimeAsync(10_000);

    await expectedFailure;
    expect(smtpClose).toHaveBeenCalledOnce();
    expect(failureLog).toHaveBeenCalledWith(
      "email send failed: smtp ETIMEDOUT",
    );
  });
});
