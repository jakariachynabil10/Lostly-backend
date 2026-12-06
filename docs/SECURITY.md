# Security

The backend uses Helmet, origin allowlisting, credentialed CORS, body-size limits, route-specific rate limits, Zod validation, pinned HS256 JWT verification, refresh-token rotation/revocation, account-status checks, server-derived roles, parameterized Prisma/SQL, upload magic-byte validation, and production-safe errors/logging.

Passwords, reset values, verification codes, SMTP credentials, and API keys must be redacted from logs. Email addresses are masked in staff-facing surfaces.

## Known tradeoffs

- Registration deliberately preserves a duplicate-email message to avoid account enumeration changes.
- Access and refresh tokens are currently stored in `localStorage`; refresh and access tokens are therefore readable by successful XSS, especially access tokens. Future work should prefer hardened `HttpOnly; Secure; SameSite` refresh cookies and short-lived in-memory access tokens, while preserving CSRF defenses.
