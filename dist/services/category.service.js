"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CategoryService = void 0;
const prisma_1 = require("../prisma");
const audit_service_1 = require("./audit.service");
const pagination_1 = require("../utils/pagination");
function categoryError(message, statusCode) {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
}
class CategoryService {
    static async getAll() {
        return prisma_1.prisma.category.findMany({
            where: { isActive: true },
            orderBy: { name: "asc" },
            include: {
                _count: {
                    select: { reports: true },
                },
            },
        });
    }
    static async getById(id) {
        return prisma_1.prisma.category.findUnique({
            where: { id },
        });
    }
    static async listAdmin(filters) {
        const pagination = (0, pagination_1.getPagination)(filters);
        const where = {
            ...(filters.search
                ? { name: { contains: filters.search, mode: "insensitive" } }
                : {}),
            ...(filters.isActive !== undefined ? { isActive: filters.isActive } : {}),
        };
        const [categories, total] = await Promise.all([
            prisma_1.prisma.category.findMany({
                where,
                include: { _count: { select: { reports: true } } },
                orderBy: { name: filters.sortOrder },
                skip: pagination.skip,
                take: pagination.take,
            }),
            prisma_1.prisma.category.count({ where }),
        ]);
        return {
            categories: categories.map((category) => ({
                ...category,
                usageCount: category._count.reports,
            })),
            total,
            page: pagination.page,
            pageSize: pagination.pageSize,
            totalPages: (0, pagination_1.getTotalPages)(total, pagination.pageSize),
        };
    }
    static async create(actorId, name, reason, ip) {
        return prisma_1.prisma.$transaction(async (tx) => {
            const duplicate = await tx.category.findFirst({
                where: { name: { equals: name.trim(), mode: "insensitive" } },
                select: { id: true },
            });
            if (duplicate)
                throw categoryError("Category name already exists", 409);
            const category = await tx.category.create({ data: { name: name.trim() } });
            await audit_service_1.AuditService.log({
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
    static async update(actorId, id, changes, reason, ip) {
        return prisma_1.prisma.$transaction(async (tx) => {
            const existing = await tx.category.findUnique({ where: { id } });
            if (!existing)
                throw categoryError("Category not found", 404);
            const name = changes.name?.trim();
            if (name && name.toLowerCase() !== existing.name.toLowerCase()) {
                const duplicate = await tx.category.findFirst({
                    where: { name: { equals: name, mode: "insensitive" }, id: { not: id } },
                    select: { id: true },
                });
                if (duplicate)
                    throw categoryError("Category name already exists", 409);
            }
            const updated = await tx.category.update({
                where: { id },
                data: {
                    ...(name ? { name } : {}),
                    ...(changes.isActive !== undefined ? { isActive: changes.isActive } : {}),
                },
                include: { _count: { select: { reports: true } } },
            });
            await audit_service_1.AuditService.log({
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
exports.CategoryService = CategoryService;
