import crypto from "crypto";
import fs from "fs";
import path from "path";
import multer from "multer";
import { v2 as cloudinary } from "cloudinary";
import { Request } from "express";
import { ENV } from "../config/env";
import { AppError } from "./error.middleware";

// Ensure local upload folder exists
const uploadsDir = path.resolve(__dirname, "../../uploads");
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Check if Cloudinary is configured
const isCloudinaryConfigured = Boolean(
  ENV.CLOUDINARY_CLOUD_NAME &&
  ENV.CLOUDINARY_API_KEY &&
  ENV.CLOUDINARY_API_SECRET,
);

if (isCloudinaryConfigured) {
  cloudinary.config({
    cloud_name: ENV.CLOUDINARY_CLOUD_NAME,
    api_key: ENV.CLOUDINARY_API_KEY,
    api_secret: ENV.CLOUDINARY_API_SECRET,
  });
}

const MIME_TO_SAFE_EXT: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
};

export type SupportedImageFormat = "png" | "jpeg" | "webp" | "gif";

export function detectImageFormatFromBuffer(
  buffer: Buffer,
): SupportedImageFormat | null {
  if (buffer.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "png";
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "jpeg";
  }

  // GIF: GIF87a or GIF89a
  const gifHeader = buffer.subarray(0, 6).toString("ascii");
  if (gifHeader === "GIF87a" || gifHeader === "GIF89a") {
    return "gif";
  }

  // WebP: RIFF....WEBP
  const riffHeader = buffer.subarray(0, 4).toString("ascii");
  const webpHeader = buffer.subarray(8, 12).toString("ascii");
  if (riffHeader === "RIFF" && webpHeader === "WEBP") {
    return "webp";
  }

  return null;
}

function removeFileQuietly(filePath: string): void {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // ignore cleanup failure
  }
}

export async function validateUploadedImageFile(
  filePath: string,
): Promise<SupportedImageFormat> {
  const handle = await fs.promises.open(filePath, "r");
  try {
    const header = Buffer.alloc(12);
    const { bytesRead } = await handle.read(header, 0, 12, 0);
    const format = detectImageFormatFromBuffer(header.subarray(0, bytesRead));
    if (!format) {
      const error: AppError = new Error(
        "Invalid image file signature. Only PNG, JPEG, WebP, and GIF images are supported.",
      );
      error.statusCode = 400;
      throw error;
    }
    return format;
  } finally {
    await handle.close();
  }
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (_req, file, cb) => {
    const safeExt =
      MIME_TO_SAFE_EXT[file.mimetype.toLowerCase()] ?? ".bin";
    cb(null, `lostly-${crypto.randomUUID()}${safeExt}`);
  },
});

export const upload = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB limit
  },
  fileFilter: (_req, file, cb) => {
    const allowedTypes = /jpeg|jpg|png|webp|gif/;
    const extname = allowedTypes.test(
      path.extname(file.originalname).toLowerCase(),
    );
    const mimetype = allowedTypes.test(file.mimetype);

    if (extname && mimetype) {
      return cb(null, true);
    }
    const error: AppError = new Error(
      "Only image files (.jpg, .jpeg, .png, .webp, .gif) are supported",
    );
    error.statusCode = 400;
    cb(error);
  },
});

export async function processUploadedFile(
  file: Express.Multer.File,
  req: Request,
): Promise<string> {
  try {
    await validateUploadedImageFile(file.path);
  } catch (error) {
    removeFileQuietly(file.path);
    throw error;
  }

  if (isCloudinaryConfigured) {
    try {
      const uploadResult = await cloudinary.uploader.upload(file.path, {
        folder: "lostly_items",
      });
      removeFileQuietly(file.path);
      return uploadResult.secure_url;
    } catch (error) {
      console.warn(
        "Cloudinary upload failed, falling back to local storage URL:",
        error,
      );
    }
  }

  // Fallback to local server URL
  const baseUrl = `${req.protocol}://${req.get("host")}`;
  return `${baseUrl}/uploads/${file.filename}`;
}
