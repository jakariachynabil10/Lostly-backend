"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ENV = void 0;
exports.resolveEmailProvider = resolveEmailProvider;
exports.validateEnvironment = validateEnvironment;
const dotenv_1 = __importDefault(require("dotenv"));
const node_path_1 = __importDefault(require("node:path"));
dotenv_1.default.config({ path: node_path_1.default.resolve(__dirname, "../../.env") });
const requiredVariables = [
    "EMAIL_CODE_SECRET",
    "JWT_ACCESS_SECRET",
    "JWT_REFRESH_SECRET",
    "DATABASE_URL",
];
const secretVariables = [
    "EMAIL_CODE_SECRET",
    "JWT_ACCESS_SECRET",
    "JWT_REFRESH_SECRET",
];
function isConfigured(value) {
    return Boolean(value?.trim());
}
function resolveEmailProvider(env) {
    const configuredProvider = env.EMAIL_PROVIDER?.trim().toLowerCase();
    if (configuredProvider === "resend" || configuredProvider === "smtp") {
        return configuredProvider;
    }
    if (configuredProvider === "console") {
        return env.NODE_ENV === "development" ? "console" : "none";
    }
    if (isConfigured(env.SMTP_HOST) &&
        isConfigured(env.SMTP_USER) &&
        isConfigured(env.SMTP_PASS)) {
        return "smtp";
    }
    if (isConfigured(env.RESEND_API_KEY)) {
        return "resend";
    }
    return env.NODE_ENV === "development" ? "console" : "none";
}
function validateEnvironment(env = process.env) {
    const smtpVariables = ["SMTP_HOST", "SMTP_USER", "SMTP_PASS"];
    const hasAnySmtpSetting = [
        ...smtpVariables,
        "SMTP_PORT",
        "SMTP_SECURE",
    ].some((variable) => isConfigured(env[variable]));
    const missingSmtpVariables = smtpVariables.filter((variable) => !isConfigured(env[variable]));
    if (hasAnySmtpSetting && missingSmtpVariables.length > 0) {
        console.warn(`Warning: SMTP is partially configured; missing ${missingSmtpVariables.join(", ")}.`);
    }
    for (const variable of requiredVariables) {
        if (!env[variable]?.trim()) {
            throw new Error(`${variable} is required`);
        }
    }
    const isProduction = env.NODE_ENV === "production";
    const invalidSecrets = secretVariables.filter((variable) => {
        const secret = env[variable].trim();
        return secret.length < 32 || /(replace_with|your_)/i.test(secret);
    });
    if (isProduction) {
        const errors = [...invalidSecrets];
        for (let index = 0; index < secretVariables.length; index += 1) {
            const variable = secretVariables[index];
            for (const otherVariable of secretVariables.slice(index + 1)) {
                if (env[variable] === env[otherVariable]) {
                    errors.push(`${variable} and ${otherVariable}`);
                }
            }
        }
        if (errors.length > 0) {
            throw new Error(`Invalid production configuration for: ${errors.join(", ")}`);
        }
        if (!/^https:\/\//i.test(env.FRONTEND_URL || "")) {
            throw new Error("FRONTEND_URL must use https in production");
        }
        if ((env.CORS_ORIGINS || "").split(",").some((origin) => origin.trim() === "*")) {
            throw new Error("CORS_ORIGINS must not contain * in production");
        }
        const provider = resolveEmailProvider(env);
        if (provider !== "resend" && provider !== "smtp") {
            throw new Error("A configured email provider (RESEND or SMTP) is required in production");
        }
        return;
    }
    for (const variable of invalidSecrets) {
        console.warn(`Warning: ${variable} is short or uses a placeholder; use a unique random secret of at least 32 characters.`);
    }
}
exports.ENV = {
    PORT: process.env.PORT || 5000,
    DATABASE_URL: process.env.DATABASE_URL || "",
    JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET || "",
    JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET || "",
    JWT_ACCESS_EXPIRES_IN: process.env.JWT_ACCESS_EXPIRES_IN || "15m",
    JWT_REFRESH_EXPIRES_IN: process.env.JWT_REFRESH_EXPIRES_IN || "7d",
    FRONTEND_URL: process.env.FRONTEND_URL || "http://localhost:3000",
    CORS_ORIGINS: process.env.CORS_ORIGINS || "",
    TRUST_PROXY: process.env.TRUST_PROXY || "",
    EMAIL_CODE_SECRET: process.env.EMAIL_CODE_SECRET || "",
    EMAIL_PROVIDER: process.env.EMAIL_PROVIDER || "",
    EMAIL_FROM: process.env.EMAIL_FROM || "",
    RESEND_API_KEY: process.env.RESEND_API_KEY || "",
    SMTP_HOST: process.env.SMTP_HOST || "",
    SMTP_PORT: Number.parseInt(process.env.SMTP_PORT || "587", 10),
    SMTP_SECURE: process.env.SMTP_SECURE === "true",
    SMTP_USER: process.env.SMTP_USER || "",
    SMTP_PASS: process.env.SMTP_PASS || "",
    CONTACT_INBOX: process.env.CONTACT_INBOX || "",
    CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME || "",
    CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY || "",
    CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET || "",
};
