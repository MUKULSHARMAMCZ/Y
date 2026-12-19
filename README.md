# Project y

**By vexdev**

A social network for open discussion with email sign-in and transparent human moderation.

## Run locally

1. Install dependencies: `npm install`
2. Copy `.env.example` to `.env.local` and set `APP_URL` and `AUTH_SECRET`. Leave `SQL_*` empty to use the embedded database.
3. Start the dev server: `npm run dev` (password reset emails print to the console without SMTP).

## Tests

Unit tests:
- `npx --yes tsx --test tests/unit/security-and-policy.test.ts`
- `npx --yes tsx --test tests/unit/child-safety.test.ts`
- `npx --yes tsx --test tests/unit/credentials.test.ts`

Integration tests (with the dev server running on `http://127.0.0.1:3000`):
- `npx --yes tsx --test tests/integration/api-security-logic-ghost.test.ts`
- `npx --yes tsx --test tests/integration/child-safety.test.ts` (requires fixture hashes from `npx tsx tests/integration/safety-fixtures.ts` in the server env and a separate `PGLITE_DATA_DIR`)

## Deploy to Netlify with Neon

1. Create a Neon project and copy the pooled connection details (`-pooler` host, database name, user, password).
2. Set environment variables on Netlify:
   - `APP_URL`
   - `AUTH_SECRET` (32+ chars)
   - `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`
   - `SQL_SSL=true`
   - `SQL_POOL_MAX=2`
   - `STORAGE_DRIVER=netlify-blobs`
   - `TRUSTED_CLIENT_IP_HEADER=x-nf-client-connection-ip`
   - `SAFETY_EVIDENCE_KEY`
   - `SMTP_*`
   - `CSAM_SCANNER`, `NUDITY_SCANNER`
3. Run `npm run db:migrate` from your machine with the Neon admin credentials (`SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`) and the direct (non-pooled) Neon host in `SQL_MIGRATION_HOST` in `.env.local` before the first deploy and after every schema change.
4. Connect the repo on Netlify and deploy.
5. After the first sign-up, run `npm run admin:grant -- you@example.com` with Neon credentials in `.env.local`.

**Before launch:** media uploads stay disabled in production until real `CSAM_SCANNER` and `NUDITY_SCANNER` providers are configured.
