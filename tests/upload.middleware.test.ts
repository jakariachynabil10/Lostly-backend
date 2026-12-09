import fs from "fs";
import path from "path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { AccountStatus, TrustStatus, UserRole } from "@prisma/client";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    user: {
      findUnique: vi.fn(),
    },
  },
}));

vi.mock("../src/prisma", () => ({ prisma: prismaMock }));

import { app } from "../src/app";
import { signAccessToken } from "../src/utils/jwt";
import { detectImageFormatFromBuffer } from "../src/middleware/upload.middleware";

// Minimal valid 1x1 PNG
const TINY_PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489" +
    "0000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex",
);

describe("Upload safety & magic-byte validation", () => {
  const uploadsDir = path.resolve(__dirname, "../uploads");
  const createdFiles: string[] = [];

  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.user.findUnique.mockResolvedValue({
      id: "user-1",
      email: "p5+upload@example.test",
      role: UserRole.USER,
      trustStatus: TrustStatus.GOOD,
      accountStatus: AccountStatus.ACTIVE,
    });
  });

  afterAll(() => {
    for (const filePath of createdFiles) {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }
  });

  it("detects PNG, JPEG, GIF, and WebP signatures and rejects non-images", () => {
    expect(detectImageFormatFromBuffer(TINY_PNG)).toBe("png");
    expect(
      detectImageFormatFromBuffer(
        Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]),
      ),
    ).toBe("jpeg");
    expect(
      detectImageFormatFromBuffer(Buffer.from("GIF89a000000", "ascii")),
    ).toBe("gif");
    expect(
      detectImageFormatFromBuffer(Buffer.from("RIFF0000WEBP", "ascii")),
    ).toBe("webp");
    expect(
      detectImageFormatFromBuffer(Buffer.from("not-an-image-at-all", "ascii")),
    ).toBeNull();
  });

  it("accepts a valid PNG and generates a safe UUID filename without user-controlled path segments", async () => {
    const token = signAccessToken({
      userId: "user-1",
      email: "p5+upload@example.test",
      role: UserRole.USER,
    });

    const res = await request(app)
      .post("/api/reports/upload")
      .set("Authorization", `Bearer ${token}`)
      .attach("image", TINY_PNG, {
        filename: "../../evil-name.png",
        contentType: "image/png",
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const imageUrl = res.body.data.imageUrl as string;
    expect(imageUrl).toMatch(/\/uploads\/lostly-[0-9a-f-]{36}\.png$/);
    expect(imageUrl).not.toContain("evil-name");

    const savedFilename = imageUrl.split("/uploads/")[1];
    createdFiles.push(path.join(uploadsDir, savedFilename));
    expect(fs.existsSync(path.join(uploadsDir, savedFilename))).toBe(true);
  });

  it("rejects a non-image file renamed to .png and deletes the temporary upload", async () => {
    const token = signAccessToken({
      userId: "user-1",
      email: "p5+upload@example.test",
      role: UserRole.USER,
    });
    const beforeFiles = new Set(fs.readdirSync(uploadsDir));

    const res = await request(app)
      .post("/api/reports/upload")
      .set("Authorization", `Bearer ${token}`)
      .attach("image", Buffer.from("<html><script>alert(1)</script></html>"), {
        filename: "fake-image.png",
        contentType: "image/png",
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toMatch(/Invalid image file signature/i);

    const afterFiles = fs.readdirSync(uploadsDir);
    expect(afterFiles.filter((f) => !beforeFiles.has(f))).toEqual([]);
  });
});
