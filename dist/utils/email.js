"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendEmailSafely = sendEmailSafely;
const nodemailer_1 = __importDefault(require("nodemailer"));
const env_1 = require("../config/env");
const mask_email_1 = require("./mask-email");
const SMTP_TIMEOUT_MS = 10_000;
const safeErrorCodes = new Set([
    "EAUTH",
    "EAI_AGAIN",
    "ECONNECTION",
    "ECONNREFUSED",
    "ECONNRESET",
    "EENVELOPE",
    "EHOSTUNREACH",
    "EMESSAGE",
    "ENOTCONFIGURED",
    "ENOTFOUND",
    "ESOCKET",
    "ETIMEDOUT",
    "ETLS",
]);
function emailDeliveryError(message) {
    return Object.assign(new Error(message), {
        statusCode: 503,
        code: "EMAIL_DELIVERY_UNAVAILABLE",
    });
}
function errorIdentifier(error) {
    if (typeof error === "object" && error !== null && "code" in error) {
        const code = error.code;
        if (typeof code === "string" && safeErrorCodes.has(code.toUpperCase())) {
            return code.toUpperCase();
        }
    }
    if (error instanceof Error && /^[A-Za-z][A-Za-z0-9]*$/.test(error.name)) {
        return error.name;
    }
    return "Error";
}
function logSendFailure(provider, identifier) {
    const secrets = [process.env.SMTP_PASS, process.env.RESEND_API_KEY].filter((secret) => Boolean(secret));
    const message = secrets.reduce((line, secret) => line.split(secret).join("[redacted]"), `email send failed: ${provider} ${identifier}`);
    console.error(message);
}
function unavailableError() {
    return emailDeliveryError("Email delivery is unavailable. Please try again later.");
}
async function sendWithSmtp(options) {
    const host = process.env.SMTP_HOST?.trim();
    const user = process.env.SMTP_USER?.trim();
    const configuredPassword = process.env.SMTP_PASS;
    const password = host?.toLowerCase() === "smtp.gmail.com"
        ? configuredPassword?.replace(/\s/g, "")
        : configuredPassword;
    if (!host || !user || !password) {
        throw Object.assign(new Error("SMTP is not fully configured."), {
            code: "ENOTCONFIGURED",
        });
    }
    const port = Number.parseInt(process.env.SMTP_PORT || "587", 10);
    const secure = process.env.SMTP_SECURE === "true";
    const transport = nodemailer_1.default.createTransport({
        host,
        port: Number.isFinite(port) ? port : 587,
        secure,
        auth: { user, pass: password },
        connectionTimeout: SMTP_TIMEOUT_MS,
        greetingTimeout: SMTP_TIMEOUT_MS,
        socketTimeout: SMTP_TIMEOUT_MS,
    });
    let timeout;
    try {
        await Promise.race([
            transport.sendMail({
                from: process.env.EMAIL_FROM || user,
                to: options.to,
                subject: options.subject,
                text: options.text,
                html: options.html || `<p>${options.text.replace(/\n/g, "<br/>")}</p>`,
            }),
            new Promise((_resolve, reject) => {
                timeout = setTimeout(() => {
                    reject(Object.assign(new Error("SMTP send timed out."), {
                        code: "ETIMEDOUT",
                    }));
                }, SMTP_TIMEOUT_MS);
            }),
        ]);
    }
    finally {
        if (timeout) {
            clearTimeout(timeout);
        }
        transport.close();
    }
}
async function sendEmailSafely(options) {
    const provider = (0, env_1.resolveEmailProvider)(process.env);
    if (provider === "console") {
        console.log(`[Email Preview to: ${(0, mask_email_1.maskEmail)(options.to)}] Subject: ${options.subject}\nBody:\n${options.text}`);
        return;
    }
    if (provider === "none") {
        logSendFailure(provider, "ENOTCONFIGURED");
        throw emailDeliveryError("Email delivery is not configured.");
    }
    if (provider === "smtp") {
        try {
            await sendWithSmtp(options);
            return;
        }
        catch (error) {
            logSendFailure(provider, errorIdentifier(error));
            throw unavailableError();
        }
    }
    const resendApiKey = process.env.RESEND_API_KEY;
    if (!resendApiKey) {
        logSendFailure(provider, "ENOTCONFIGURED");
        throw unavailableError();
    }
    let response;
    try {
        response = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
                Authorization: `Bearer ${resendApiKey}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                from: process.env.EMAIL_FROM || "Lostly <notifications@lostly.com>",
                to: [options.to],
                subject: options.subject,
                text: options.text,
                html: options.html || `<p>${options.text.replace(/\n/g, "<br/>")}</p>`,
            }),
        });
    }
    catch (error) {
        logSendFailure(provider, errorIdentifier(error));
        throw unavailableError();
    }
    if (!response.ok) {
        logSendFailure(provider, `HTTP_${response.status}`);
        throw unavailableError();
    }
}
