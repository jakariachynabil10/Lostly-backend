# Lostly backend

## Creating a staff account

From the backend directory, run:

```sh
npm run staff:create -- --role=ADMIN --email=admin@example.com --name="Lostly Admin"
```

Use `--role=MODERATOR` to create a moderator account. The script asks for a password
without echoing it in an interactive terminal. For non-interactive use, set
`STAFF_PASSWORD` in the command environment instead; the password is never printed.
Created staff accounts are marked as email-verified.
## Setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` and set `DATABASE_URL`, JWT secrets, and a long random `EMAIL_CODE_SECRET`.
3. Configure email delivery with `EMAIL_PROVIDER=resend` plus `RESEND_API_KEY`, or `EMAIL_PROVIDER=smtp` plus `SMTP_HOST`, `SMTP_USER`, and `SMTP_PASS`. SMTP defaults to port `587`; use `SMTP_SECURE=true` with port `465`. `EMAIL_FROM` applies to both providers and defaults to `SMTP_USER` for SMTP. With `EMAIL_PROVIDER` unset, complete SMTP settings take precedence over Resend. Resend's test sender only reaches the account owner, while SMTP works for any recipient (for Gmail, use an app password). In development with no provider, verification codes are printed to the backend console; production registration returns `503` without email delivery configuration.
4. Apply migrations and generate Prisma Client:

   ```bash
   npx prisma migrate deploy
   npx prisma generate
   ```

5. Start the API with `npm run dev`. The default API base URL is `http://localhost:5000/api`.

## Scripts

- `npm run dev` — start the development API.
- `npm run build` — compile TypeScript.
- `npm test` — run backend tests.
- `npm run prisma:seed` — seed demo data.
- `npm run scenario:phase2` — run the Phase 2 scenario.

The demo account is `demo@lostly.com` with password `password123`.
