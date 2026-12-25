# CLAUDE.md: bpco-lms-api (LMS API)

Loaded automatically for AI agents working in this repo. Written 2026-12-25 from the code on `main`.

## What this repo is

The NestJS 10 API of the ElevityHub LMS (TypeORM with much raw SQL, Postgres 16, Redis). One Postgres database: a `public` schema for the platform (workspaces, people, reserved names, internal call log) and one schema per workspace. The workspace comes from the request host (`TenantMiddleware`). Every route is under `/api/v1`. The marketing API creates and controls workspaces through signed internal calls (`/api/v1/internal/*`). The admin and learner apps are separate repos.

## Where the real documentation is

The docs repo `codebusterinfotech/bpco-lms-docs` (locally the `bpco-lms-docs` folder next to this one). **Read its `CLAUDE.md` first**: reading order by task, which doc covers this repo, and the rules for updating docs. Then `HANDOVER.md` for where work stands. Code map of this repo: `reference/lms-api.md` (modules, every endpoint, tables, jobs, and section 11 multi-tenant touch points).

## Run, test, build

- Local: Postgres and Redis in Docker (`docker compose up -d`; on Vivek's laptop Postgres is on 5433 by a local override), then `npm run dev` (port 3000).
- Lint `npx eslint "{src,apps,libs,test}/**/*.ts"`, type check `npm run typecheck`, unit `npm test`, API tests `npm run test:e2e` (rebuilds `elevity_hub_test` itself; one test by name: `npx jest --config ./test/jest-e2e.json -t "AR-01"`).
- For the admin and learner real browser tests: `npm run build`, `DATABASE_NAME=elevity_hub_e2e E2E_FIXTURES_OUT=../bpco-lms-admin/e2e-fixtures.json npm run e2e:seed`, then `npm run e2e:api` (never a plain `node dist/main.js`, which reads the local `.env` and uploads to Bunny).
- Database changes: public tables by a TypeORM migration in `src/database/migrations/public/`; workspace tables by a new additive, safe-to-repeat entry in `TENANT_MIGRATIONS` (`src/database/tenant-migrations.ts`), which runs on every workspace at deploy and at creation.

## Deploy

- Push `develop-new`: tests (lint, type check, unit, API tests), then deploy to DEV (the shared company DEV server).
- Push `main`: tests only. Prod deploys only by "Run workflow" on `deploy-prod.yml`: release folder, migrations, health check, automatic switch back on failure; deploy the API before admin and learner.

## Rules

- Read the real code before any change; plan with a FURPS check (`docs/FURPS-RULES.md`) and tests that fail first; run only the related tests by name while working, the whole suites once before a push.
- Pushes and deploys need the owner's explicit yes. Never put secret values in code, docs or commits.
- Work in batches; docs are updated at the batch end as `docs/CLAUDE.md` section 5 says.
- API tests use the real app and a real test database; only outside services are switched off. Never point tests at a real database.
- Every test name starts with an ID and the item code.
