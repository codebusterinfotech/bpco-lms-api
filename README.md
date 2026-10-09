# elevity-hub-api

NestJS multi-tenant backend for **Elevity Hub v2** — a multi-tenant LMS SaaS platform.

- **Stack:** NestJS · TypeORM · PostgreSQL 16 · Redis · Bull
- **Multi-tenancy:** schema-per-tenant + `public.user_directory`, resolved from the
  request subdomain by `TenantMiddleware` and carried via `AsyncLocalStorage`.
- **API base:** every endpoint is under `/api/v1`.

See the handover packet (`docs/01-backend-setup.md`) and `CLAUDE.md` for the full
architecture, conventions, and locked decisions.

## Status — Phase 0, Pass 1 (project setup + core boilerplate)

This pass scaffolds the project and wires the core request path:

- Project config (`package.json`, `tsconfig`, `nest-cli`, lint/format).
- Folder structure per `docs/01-backend-setup.md` §3.1.
- Core wiring: `main.ts`, `app.module.ts`, `data-source.ts`, tenant middleware,
  `AsyncLocalStorage` request context, `TenantDataSourceService`, env validation.
- `Tenant` entity (public) + health module.

**Deferred to later passes:** remaining 62 entities, public-schema migration, tenant DDL
template + provisioning service, seeds, CLI scripts, and live verification (boot + the
`acme.localtest.me/api/v1/health` tenant-resolution proof).

## Local development

```bash
# Start Postgres + Redis (requires Docker)
docker-compose up -d

cp .env.example .env          # fill in secrets
npm install
npm run build                 # compile check
npm run dev                   # API on :3000  (later passes: after migrations/seed)
```

`localtest.me` resolves every subdomain to `127.0.0.1`, so `acme.localtest.me:3000`
exercises the tenant middleware without editing `/etc/hosts`.

## Tests

```bash
npm test            # unit tests: src/**/*.spec.ts (no DB, ~2 s)
npm run test:e2e    # API tests: test/e2e/*.e2e-spec.ts
```

`test:e2e` needs Postgres + Redis running (`docker-compose up -d`). Before each
run it **drops and rebuilds a separate database `elevity_hub_test`** (public
migrations, seeds, tenants `testco` + `otherco`, tenant migrations) so tests
always start clean. Your dev database is never touched. Tests blank all mail
transports and captcha (`test/setup/test-env.ts`), so no real email is sent.

The app is booted with the same HTTP setup as production (`src/app.setup.ts`,
also used by `main.ts`). Every important feature should ship with tests here.
