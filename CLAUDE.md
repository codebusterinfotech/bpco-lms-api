# CLAUDE.md: bpco-lms-api (LMS API)

Loaded automatically for AI agents working in this repo. Written 2026-12-25 from the code on `main`.

## What this repo is

The NestJS 10 API of the ElevityHub LMS (TypeORM with much raw SQL, Postgres 16, Redis). One Postgres database: a `public` schema for the platform (workspaces, people, reserved names, internal call log) and one schema per workspace. The workspace comes from the request host (`TenantMiddleware`). Every route is under `/api/v1`. The marketing API creates and controls workspaces through signed internal calls (`/api/v1/internal/*`). The admin and learner apps are separate repos.

## Single-workspace mode (this client copy, SW1)

This copy runs for one company. With `SINGLE_WORKSPACE=<name>` and `SINGLE_WORKSPACE_URL=<site address>` in the environment (`src/common/single-workspace.ts`, read on each call):

- `TenantMiddleware` uses that workspace for every request, whatever the host; there is no central address.
- `tenantUrl`, `centralAppUrl` and `workspaceUrlFromCentral` (`src/common/tenant-url.ts`) all return the one site address, so mail links and the Google sign-in stay on it.
- Central sign-in, the workspace picker, `POST /auth/switch-workspace`, `POST /workspace-status/billing-link` and every `/internal/*` route answer 404; `GET /workspace-status` gives `billingUrl: null`.
- The database layout is unchanged (`public` + one workspace schema). Both settings empty = the normal multi-workspace product, which is what the test suites run (`test/setup/test-env.ts`); the mode's own tests are `src/common/single-workspace.spec.ts` and `test/e2e/single-workspace.e2e-spec.ts`.
- The workspace is made once with `npm run create-tenant:dev -- <name> <admin email> <password>` (active, no trial, no limits). The admin and learner builds name the same workspace in `environment.singleWorkspace`.

## Where the real documentation is

The docs repo `codebusterinfotech/bpco-lms-docs` (locally the `bpco-lms-docs` folder next to this one). **Read its `CLAUDE.md` first**: reading order by task, which doc covers this repo, and the rules for updating docs. Then `HANDOVER.md` for where work stands. Code map of this repo: `reference/lms-api.md` (modules, every endpoint, tables, jobs, and section 11 multi-tenant touch points).

## Run, test, build

- Local: Postgres and Redis in Docker (`docker compose up -d`; on Vivek's laptop Postgres is on 5433 by a local override), then `npm run dev` (port 3000).
- Lint `npx eslint "{src,apps,libs,test}/**/*.ts"`, type check `npm run typecheck`, unit `npm test`, API tests `npm run test:e2e` (rebuilds `elevity_hub_test` itself; one test by name: `npx jest --config ./test/jest-e2e.json -t "AR-01"`).
- For the admin and learner real browser tests: `npm run build`, `DATABASE_NAME=elevity_hub_e2e E2E_FIXTURES_OUT=../bpco-lms-admin/e2e-fixtures.json npm run e2e:seed`, then `npm run e2e:api` (never a plain `node dist/main.js`, which reads the local `.env` and uploads to Bunny).
- Database changes: public tables by a TypeORM migration in `src/database/migrations/public/`; workspace tables by a new additive, safe-to-repeat entry in `TENANT_MIGRATIONS` (`src/database/tenant-migrations.ts`), which runs on every workspace at deploy and at creation.

## Deploy

- **This client copy (SW3):** a push to `single-workspace` runs `deploy-bpco.yml`: lint, type check, unit and API tests, then a deploy to the BPCO server (release folder under `/var/www/bpco-lms/api`, migrations, PM2 `bpco-lms-api`, health check, automatic switch back on failure). Deploy the API before admin and learner when a change needs both. The lines below describe the ElevityHub workflows; their files are still in `.github/workflows` and must not be run for this copy. Server details: docs `system/SERVERS-AND-DEPLOYS.md`.
- Push `develop-new`: tests (lint, type check, unit, API tests), then deploy to DEV (the shared company DEV server).
- Push `main`: tests only. Prod deploys only by "Run workflow" on `deploy-prod.yml`: release folder, migrations, health check, automatic switch back on failure; deploy the API before admin and learner.

## Rules

- Read the real code before any change; plan with a FURPS check (`docs/FURPS-RULES.md`) and tests that fail first; run only the related tests by name while working, the whole suites once before a push.
- Pushes and deploys need the owner's explicit yes. Never put secret values in code, docs or commits.
- Work in batches; docs are updated at the batch end as `docs/CLAUDE.md` section 5 says.
- API tests use the real app and a real test database; only outside services are switched off. Never point tests at a real database.
- Every test name starts with an ID and the item code.
