"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CategoryController = void 0;
const category_service_1 = require("../services/category.service");
const category_validator_1 = require("../validators/category.validator");
class CategoryController {
    static async getAll(_req, res, next) {
        try {
            const categories = await category_service_1.CategoryService.getAll();
            res.json({ success: true, data: categories });
        }
        catch (error) {
            next(error);
        }
    }
    static async listAdmin(req, res, next) {
        try {
            const filters = category_validator_1.categoryListQuerySchema.parse(req.query);
            const data = await category_service_1.CategoryService.listAdmin(filters);
            res.json({ success: true, message: "Categories loaded", data });
        }
        catch (error) {
            next(error);
        }
    }
    static async create(req, res, next) {
        try {
            const body = category_validator_1.createCategorySchema.parse(req.body);
            const data = await category_service_1.CategoryService.create(req.user.id, body.name, body.reason, req.ip);
            res.status(201).json({ success: true, message: "Category created", data });
        }
        catch (error) {
            next(error);
        }
    }
    static async update(req, res, next) {
        try {
            const body = category_validator_1.updateCategorySchema.parse(req.body);
            const data = await category_service_1.CategoryService.update(req.user.id, req.params.id, { name: body.name, isActive: body.isActive }, body.reason, req.ip);
            res.json({ success: true, message: "Category updated", data });
        }
        catch (error) {
            next(error);
        }
    }
}
exports.CategoryController = CategoryController;
