import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { AuditService } from "./audit.service";
import { AppError } from "../middleware/error.middleware";
import { getPagination, getTotalPages } from "../utils/pagination";

function categoryError(message: string, statusCode: number): AppError {
  const error: AppError = new Error(message);
  error.statusCode = statusCode;
  return error;
}

export class CategoryService {
  static async getAll() {
    return prisma.category.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      include: {
        _count: {
          select: { reports: true },
        },
      },
    });
  }

  static async getById(id: string) {
    return prisma.category.findUnique({
      where: { id },
    });
  }

  static async listAdmin(filters: {
    search?: string;
    isActive?: boolean;
    page: number;
    pageSize: number;
    sortOrder: "asc" | "desc";
  }) {
    const pagination = getPagination(filters);
    const where: Prisma.CategoryWhereInput = {
      ...(filters.search
        ? { name: { contains: filters.search, mode: "insensitive" } }
        : {}),
      ...(filters.isActive !== undefined ? { isActive: filters.isActive } : {}),
    };
    const [categories, total] = await Promise.all([
      prisma.category.findMany({
        where,
        include: { _count: { select: { reports: true } } },
        orderBy: { name: filters.sortOrder },
        skip: pagination.skip,
        take: pagination.take,
      }),
      prisma.category.count({ where }),
    ]);
    return {
      categories: categories.map((category) => ({
        ...category,
        usageCount: category._count.reports,
      })),
      total,
      page: pagination.page,
      pageSize: pagination.pageSize,
      totalPages: getTotalPages(total, pagination.pageSize),
    };
  }

  static async create(
    actorId: string,
    name: string,
    reason: string,
    ip?: string,
  ) {
    return prisma.$transaction(async (tx) => {
      const duplicate = await tx.category.findFirst({
        where: { name: { equals: name.trim(), mode: "insensitive" } },
        select: { id: true },
      });
      if (duplicate) throw categoryError("Category name already exists", 409);
      const category = await tx.category.create({ data: { name: name.trim() } });
      await AuditService.log({
        actorId,
        action: "CATEGORY_CREATED",
        targetType: "CATEGORY",
        targetId: category.id,
        description: reason.trim(),
        metadata: { name: category.name },
        ip,
      }, tx);
      return category;
    });
  }

  static async update(
    actorId: string,
    id: string,
    changes: { name?: string; isActive?: boolean },
    reason: string,
    ip?: string,
  ) {
    return prisma.$transaction(async (tx) => {
      const existing = await tx.category.findUnique({ where: { id } });
      if (!existing) throw categoryError("Category not found", 404);
      const name = changes.name?.trim();
      if (name && name.toLowerCase() !== existing.name.toLowerCase()) {
        const duplicate = await tx.category.findFirst({
          where: { name: { equals: name, mode: "insensitive" }, id: { not: id } },
          select: { id: true },
        });
        if (duplicate) throw categoryError("Category name already exists", 409);
      }
      const updated = await tx.category.update({
        where: { id },
        data: {
          ...(name ? { name } : {}),
          ...(changes.isActive !== undefined ? { isActive: changes.isActive } : {}),
        },
        include: { _count: { select: { reports: true } } },
      });
      await AuditService.log({
        actorId,
        action: "CATEGORY_UPDATED",
        targetType: "CATEGORY",
        targetId: id,
        description: reason.trim(),
        metadata: {
          previousName: existing.name,
          name: updated.name,
          previousIsActive: existing.isActive,
          isActive: updated.isActive,
        },
        ip,
      }, tx);
      return { ...updated, usageCount: updated._count.reports };
    });
  }
}
