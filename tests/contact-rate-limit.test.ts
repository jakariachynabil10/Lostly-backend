import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app";

const contact = {
  name: "Test Sender",
  email: "sender@example.test",
  subject: "Lost property question",
  message: "I would like to ask about a recent report.",
};

describe("contact IP rate limit", () => {
  it("limits submissions after five requests from one IP", async () => {
    const responses: Array<{ status: number }> = [];
    for (let index = 0; index < 6; index += 1) {
      responses.push(
        await request(app)
          .post("/api/contact")
          .send({ ...contact, website: "honeypot-test" }),
      );
    }

    expect(responses.slice(0, 5).every((response) => response.status === 200)).toBe(
      true,
    );
    expect(responses[5].status).toBe(429);
  });
});
