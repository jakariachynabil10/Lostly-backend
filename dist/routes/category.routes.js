"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const category_controller_1 = require("../controllers/category.controller");
const router = (0, express_1.Router)();
router.get("/", (_req, res, next) => {
    res.set("Cache-Control", "public, max-age=300");
    next();
}, category_controller_1.CategoryController.getAll);
exports.default = router;
