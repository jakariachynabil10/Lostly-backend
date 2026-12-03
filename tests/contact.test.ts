import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sendEmailSafely: vi.fn(),
}));

vi.mock("../src/utils/email", () => ({
  sendEmailSafely: mocks.sendEmailSafely,
}));

import { ENV } from "../src/config/env";
import { ContactService } from "../src/services/contact.service";
import { contactSchema } from "../src/validators/contact.validator";

const originalInbox = ENV.CONTACT_INBOX;
const contact = {
  name: "Test Sender",
  email: "sender@example.test",
  subject: "Lost property question",
  message: "I would like to ask about a recent report.",
};

beforeEach(() => {
  vi.clearAllMocks();
  ENV.CONTACT_INBOX = "";
  vi.stubEnv("NODE_ENV", "development");
});

afterAll(() => {
  ENV.CONTACT_INBOX = originalInbox;
  vi.unstubAllEnvs();
});

describe("contact form", () => {
  it("validates field limits and rejects CR/LF in email and subject", () => {
    expect(contactSchema.safeParse(contact).success).toBe(true);
    expect(
      contactSchema.safeParse({ ...contact, email: "sender@example.test\r\nBcc:x" })
        .success,
    ).toBe(false);
    expect(
      contactSchema.safeParse({ ...contact, subject: "Hello\r\nBcc: x" }).success,
    ).toBe(false);
    expect(contactSchema.safeParse({ ...contact, message: "short" }).success).toBe(
      false,
    );
    expect(
      contactSchema.safeParse({ ...contact, message: "x".repeat(3001) }).success,
    ).toBe(false);
  });

  it("returns the normal generic success for a honeypot hit without sending mail", async () => {
    const result = await ContactService.send({ ...contact, website: "spam" });
    expect(result).toEqual({
      success: true,
      message: "Your message has been received.",
      data: {},
    });
    expect(mocks.sendEmailSafely).not.toHaveBeenCalled();
  });

  it("logs one line and succeeds when the inbox is unset outside production", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    await expect(ContactService.send(contact)).resolves.toMatchObject({
      success: true,
    });
    expect(log).toHaveBeenCalledExactlyOnceWith("contact inbox not configured");
    log.mockRestore();
  });

  it("returns a generic 503 when the inbox is unset in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(ContactService.send(contact)).rejects.toMatchObject({
      statusCode: 503,
      code: "EMAIL_DELIVERY_UNAVAILABLE",
      message: "Unable to deliver your message. Please try again later.",
    });
  });

  it("returns a generic 503 when email delivery fails", async () => {
    ENV.CONTACT_INBOX = "inbox@example.test";
    mocks.sendEmailSafely.mockRejectedValue(new Error("provider details"));
    await expect(ContactService.send(contact)).rejects.toMatchObject({
      statusCode: 503,
      code: "EMAIL_DELIVERY_UNAVAILABLE",
      message: "Unable to deliver your message. Please try again later.",
    });
  });
});
