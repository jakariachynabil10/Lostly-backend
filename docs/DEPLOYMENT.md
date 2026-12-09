# Deployment

Use a managed Postgres database (Neon or Supabase). Run `npx prisma migrate deploy` during every deploy before starting the new backend. Never run reset, db push, or seed in production.

## Backend

Deploy on Render, Railway, or Fly with Node 20. Set `NODE_ENV=production`, `DATABASE_URL`, JWT secrets, `EMAIL_CODE_SECRET`, `FRONTEND_URL=https://...`, `CORS_ORIGINS`, `TRUST_PROXY`, email provider credentials, and Cloudinary credentials. Keep local uploads for development only; use Cloudinary for persistent uploads.

The health endpoint is `/api/health`; readiness is `/api/ready`.

## Frontend

Deploy on Vercel. Set `NEXT_PUBLIC_API_URL=https://api.example.test/api`. Ensure `FRONTEND_URL` exactly allows the Vercel origin. Changes to `next.config.mjs` require rebuilding and redeploying; a running Next dev server does not reload that file.

## Email

Use Resend with a verified sender domain or SMTP from a provider authorized for the `EMAIL_FROM` domain. Resend test senders are limited to the account owner.

## Admin

Run `npm run staff:create -- --role=ADMIN --email=admin@example.test --name="Lostly Admin"` once, with `STAFF_PASSWORD` supplied securely.

## Post-deploy smoke

1. `/api/health` and `/api/ready` return success.
2. Frontend loads and login works.
3. Register with a throwaway account and verify email.
4. Create report and confirm images load.
5. Create match and claim, answer questions, approve and complete.
6. Confirm notification bell and staff moderation.
7. Reset password and confirm an old refresh token fails.

## Rollback

Roll back the application release first. Additive migrations are not automatically reversible: restore a backup or roll back only with a reviewed manual migration. Never reset the database.
