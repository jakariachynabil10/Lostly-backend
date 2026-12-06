# Lostly Backend

Express + TypeScript + Prisma API for reporting, matching, claiming, verification, trust, moderation, and notifications on PostgreSQL.

## Architecture

- `src/routes` and `src/controllers`: HTTP routing
- `src/services`: domain and database logic
- `src/middleware`: auth, validation, uploads, rate limits, errors
- `prisma/schema.prisma`: database schema
- `prisma/migrations`: deployable migrations

## Fresh-clone setup

1. Install Node.js 20 and PostgreSQL.
2. `npm ci`
3. Copy `.env.example` to `.env`; replace placeholders only.
4. Create PostgreSQL database and set `DATABASE_URL`.
5. `npx prisma migrate deploy`
6. `npm run prisma:generate` (only locally where needed)
7. `npm run dev`
8. Optional demo seed: `npm run prisma:seed`; never run in production.

## Scripts

`npm run dev`, `npm run build`, `npm start`, `npm test`, `npm run staff:create`, `npm run scenario:phase2`, `npx prisma migrate deploy`.

## Environment variables

| Name | Purpose | Required | Placeholder |
|---|---|---:|---|
| PORT | HTTP port | optional | `5000` |
| DATABASE_URL | PostgreSQL connection | yes | `postgresql://user:password@localhost:5432/lostly` |
| JWT_ACCESS_SECRET | Access-token signing secret | yes | `replace_with_random_secret` |
| JWT_REFRESH_SECRET | Refresh-token signing secret | yes | `replace_with_random_secret` |
| JWT_ACCESS_EXPIRES_IN | Access-token lifetime | optional | `15m` |
| JWT_REFRESH_EXPIRES_IN | Refresh-token lifetime | optional | `7d` |
| EMAIL_CODE_SECRET | Email verification code secret | yes | `replace_with_random_secret` |
| FRONTEND_URL | Allowed frontend origin | production yes | `https://example.test` |
| CORS_ORIGINS | Additional comma-separated origins | optional | `https://example.test` |
| TRUST_PROXY | Express proxy trust setting | optional | `false` |
| NODE_ENV | Environment | optional | `development` |
| EMAIL_PROVIDER | `resend`, `smtp`, `console`, or `none` | production yes | `smtp` |
| RESEND_API_KEY | Resend credential | if Resend | `replace_with_resend_key` |
| SMTP_HOST | SMTP server | if SMTP | `smtp.example.test` |
| SMTP_PORT | SMTP port | if SMTP | `587` |
| SMTP_SECURE | TLS on connect | optional | `false` |
| SMTP_USER | SMTP username | if SMTP | `replace_with_smtp_user` |
| SMTP_PASS | SMTP password | if SMTP | `replace_with_smtp_password` |
| EMAIL_FROM | From address | optional | `Lostly <notifications@example.test>` |
| CONTACT_INBOX | Contact recipient | optional | `support@example.test` |
| CLOUDINARY_CLOUD_NAME | Cloudinary cloud | if uploads | `replace_with_cloud_name` |
| CLOUDINARY_API_KEY | Cloudinary API key | if uploads | `replace_with_api_key` |
| CLOUDINARY_API_SECRET | Cloudinary API secret | if uploads | `replace_with_api_secret` |

## Roles and permissions

- `USER`: reports, claims, profile, verification, password, own notifications.
- `MODERATOR`: staff reports, claims, matches, users, notes, trust view and suspicious activities.
- `ADMIN`: moderator permissions plus settings and administrative trust actions.

## Create the first admin

`npm run staff:create -- --role=ADMIN --email=admin@example.test --name="Lostly Admin"`

Set `STAFF_PASSWORD` in the command environment for non-interactive use. Never print or commit staff passwords.

## Testing

`npm test`; `npx tsc --noEmit`; `npx prisma validate`; `npm run scenario:phase2`.

## Windows and troubleshooting

- If PowerShell blocks npm scripts, use `npm.cmd` and `npx.cmd`.
- Prisma generate EPERM: stop development processes that hold Prisma DLL files, close IDE terminals, then retry `npx.cmd prisma generate`.
- SMTP EAUTH: verify credentials/app password and sender authorization.
- Resend sender limits: use a verified domain or account-owner test recipient.
