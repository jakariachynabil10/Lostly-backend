import { Response, NextFunction } from "express";
import { AuthenticatedRequest } from "../types";
import { verifyAccessToken } from "../utils/jwt";
import { prisma } from "../prisma";
import { UserRole } from "@prisma/client";

export async function authMiddleware(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({
      success: false,
      message: "Authorization token missing or invalid format",
      errors: [],
    });
    return;
  }

  const token = authHeader.split(" ")[1];

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch (error: unknown) {
    if (error instanceof Error && error.name === "TokenExpiredError") {
      res.status(401).json({
        success: false,
        message: "Session token has expired. Please refresh token.",
        errors: [],
      });
      return;
    }
    res.status(401).json({
      success: false,
      message: "Invalid authentication token",
      errors: [],
    });
    return;
  }

  let user;
  try {
    user = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: {
        id: true,
        email: true,
        name: true,
        profileImage: true,
        role: true,
        accountStatus: true,
        trustStatus: true,
      },
    });
  } catch (error) {
    next(error);
    return;
  }

  if (!user) {
    res.status(401).json({
      success: false,
      message: "User associated with this token no longer exists",
      errors: [],
    });
    return;
  }

  if (user.accountStatus !== "ACTIVE") {
    res.status(403).json({
      success: false,
      code: "ACCOUNT_RESTRICTED",
      message: "This account is currently unavailable. Please contact support.",
      errors: [],
    });
    return;
  }

  req.user = user;
  next();
}

export async function optionalAuthMiddleware(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return next();
  }

  const token = authHeader.split(" ")[1];

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    return next();
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: {
        id: true,
        email: true,
        name: true,
        profileImage: true,
        role: true,
        accountStatus: true,
        trustStatus: true,
      },
    });
    if (user) {
      if (user.accountStatus !== "ACTIVE") {
        res.status(403).json({
          success: false,
          code: "ACCOUNT_RESTRICTED",
          message: "This account is currently unavailable. Please contact support.",
          errors: [],
        });
        return;
      }
      req.user = user;
    }
  } catch (error) {
    next(error);
    return;
  }

  next();
}

export function requireRole(...roles: UserRole[]) {
  return (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ): void => {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "Unauthorized",
        errors: [],
      });
      return;
    }

    if (!roles.includes(req.user.role)) {
      res.status(403).json({
        success: false,
        message: "You do not have permission to perform this action",
        errors: [],
      });
      return;
    }

    next();
  };
}
