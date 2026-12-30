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

## Sign-in from the client's app (this client copy, SW17)

With `SSO_API_KEY=<32 or more random characters>` in the environment (`src/common/sso.ts`, read on each call):

- `POST /api/v1/sso/login-link` (`src/modules/sso/`): the server of the client's app sends the key as `Authorization: Bearer <key>` and `{ "email": "..." }`, and gets a one-time address on the learner site (60 seconds, one use). The address carries the product's one-time exchange code, so `POST /auth/exchange` makes the session, the cookies and the "Sign-in activity" row as for every other way in.
- Only people the admin has added get an address. A person whose invite is still open is made active by the first one. The workspace admin and accounts with two-step sign-in are refused: they use the admin sign-in page.
- People who are only learners can then sign in no other way (`assertSsoRule` in `AuthService.issueSessionAndCookies`: 403 `AUTH_SSO_REQUIRED` for password, Google and invite accept). Managers, instructors and the admin keep their password.
- An SSO session has `auth_method = 'sso'`, is never asked to choose a password, and is the short kind (ends after 12 hours without use and with the browser) unless `SSO_KEEP_SIGNED_IN=true`.
- Empty key (or under 32 characters) = off: the route answers 404 and the product is unchanged, which is what the test suites run (`test/setup/test-env.ts`). The tests of this part: `src/common/sso.spec.ts` and `test/e2e/sso.e2e-spec.ts`.
- The learner build has the matching setting `environment.ssoOnly`. The contract for the client's developers: docs `system/SSO-FROM-THE-CLIENT-APP.md`.

## Sign-in with the token of the client's apps, and its test page (this client copy, SW26)

The client's own apps sign a person in to each other with an encrypted token in the address (`/sso?t=<token>`). The LMS takes the same token. With `SSO_ENC_KEY=<the key both sides know, 16, 24 or 32 characters>` in the environment (`src/common/sso.ts`, read on each call):

- The client's app sends the browser to `<learner site>/sso?t=<token>`. The learner app calls `POST /api/v1/sso/token` with `{ "t": "<token>" }` (`src/modules/sso/sso-token.controller.ts`) and gets the same one-time address as SW17 gives, so `POST /auth/exchange` makes the session as for every other way in.
- The token (`src/common/sso-token.ts`): `<person number>;<anything>;<unix seconds>`, AES-CBC with the key's text as bytes and its first 16 bytes as the IV, then base64. It works for 120 seconds. Two rules of its own: a time more than 120 seconds ahead is refused, and every token ends after 120 seconds, with no exception.
- The person number is the **Employee ID** of a person the admin has added (spaces around it do not count). Nobody has it: 404 `SSO_USER_NOT_FOUND`. Two people have it: 409 `SSO_USER_AMBIGUOUS`. Then the checks of SW17 apply (switched off, the admin, two-step sign-in; an open invite is made active).
- A token that cannot be read: 403 `SSO_TOKEN_INVALID`, counted per address (20 in 15 minutes, then 429). Too old: 403 `SSO_TOKEN_EXPIRED`, not counted. Inside its 120 seconds a token can be used again, as in the client's apps.
- With the key set SSO counts as on: people who are only learners sign in no other way (the SW17 rule), and a person cannot change their own Employee ID (`PATCH /me`: 403 `EMPLOYEE_ID_LOCKED`). The admin changes it on the user page.
- **Test page (SW41).** With `SSO_TEST_PAGE=true` and an access code in `SSO_TEST_CODE` (8 characters or more) on top of the key, `POST /api/v1/sso/test/people` `{ code, q?, page? }` and `POST /api/v1/sso/test/token` `{ code, number }` (`src/modules/sso/sso-test.controller.ts`, no sign-in) serve the learner site's `/sso-test`: the real learners (name, number, designation; 50 a page) with a "Login" button each. Listed are people who are only learners, not switched off, with an Employee ID; nobody else can be named. Every call carries the code (`sso-test.guard.ts`): wrong is 403 `SSO_TEST_CODE_WRONG`, counted per address (20 in 15 minutes, then 429). Without a code set the page is closed, because it would show real names to anybody. Whoever has the code can sign in as any learner: keep the page off on a site in real use. The API says so in its log at every start.
- Empty key (or another length) = off: the routes answer 404, which is what the test suites run (`test/setup/test-env.ts`). A key of a wrong length stops the API at start. Tests: `src/common/sso-token.spec.ts` (STK-U01 to STK-U08) and `test/e2e/sso-token.e2e-spec.ts` (STK-01 to STK-13).
- The learner app has the two pages (`/sso`, `/sso-test`). The contract for the client's developers: docs `system/SSO-FROM-THE-CLIENT-APP.md`, part B.

## Designations table (this client copy, SW20)

Every workspace has a `designations` table with the company's own list of designations (`src/entities/tenant/designation.entity.ts`): `id`, `name`, `g_shortcode`, `dg_name`, `hierarchy`. The column names follow the list the company gave (name, GShortcode, DGName, Hierarchy).

- The ids are the company's own ids. They are not made here: a new row needs its id given.
- The list is in `src/database/designations-seed.ts`. The workspace migration `sw20-designations` (`src/database/tenant-migrations.ts`) makes the table and puts the list in once, when the table is empty. Later deploys leave the rows alone, so a change to the seed file does not reach a table that has rows: change such rows with a new migration entry.
- `hierarchy` is a number (2.1, 13). Sort by it in SQL; the entity gives it as text.
- Read by `GET /api/v1/designations` and by the course audience (SW24, next section). The Designation of a person (`users.designation`) is still free text and is not linked to the table (docs `PENDING.md`, SW21).
- Tests: `src/database/designations-seed.spec.ts` (DSG-U01 to DSG-U04) and `test/e2e/designations.e2e-spec.ts` (DSG-01 to DSG-06).

## Course audience (this client copy, SW24)

A course can be ticked with the designations and the genders it is for. **SW61: a ticked designation gives the course to everybody with it** (`src/modules/enrolments/audience-sync.service.ts`): people who never had the course get an enrolment with `source_type = 'audience'` when the ticks, the course status, or a person's designation, gender or status change, and in an hourly run (for the import of the company's list). Taking a tick off takes the course back from everybody it was given to that way (SW67, the client's decision): never opened = the row is deleted; opened or finished = cancelled with `cancelled_by` empty, hidden from the learner everywhere (`isTakenBack`), and given back with its progress when the person fits again. A cancel by an admin has `cancelled_by` and never comes back by a tick. No designation ticked = nobody gets it by a tick. Tests: `test/e2e/audience-assign.e2e-spec.ts` (AUD-01 to AUD-17).

**SW62:** every change of the ticks is logged (`enrolment.audience_changed`: ticked, unticked, how many people got or lost the course, names), also when nobody got the course. `GET /admin/courses/:id/audience-history` gives the newest 100 for the Audience card. It reads the audit log, so an entry lives as long as the audit log keeps it.

- Stored by the workspace migration `sw24-course-audience`: the link table `course_designations` (course, designation; a row goes when its course or its designation goes) and the column `courses.audience_genders` (a list of `male`, `female`; the database refuses other values).
- The course detail (`GET /admin/courses/:id`) gives `audience_designation_ids` (ascending) and `audience_genders` (male first). `PATCH /admin/courses/:id` takes the same two fields: a sent list takes the place of the stored one, a field left out is unchanged. `[]` for either list means nobody gets the course by a tick (SW64; before it, no gender meant everyone). An id that is not in `designations` is refused with 400 `unknown_designation` and nothing of the request is saved.
- The two fields are owner and admin fields: a collaborator gets 403 `course_owner_only`, and an archived course refuses them as it refuses every change.
- `GET /api/v1/designations` (`src/modules/org/`) gives the list in the order of the hierarchy number to admins, instructors and managers. It is read only: there is no call that changes the list.
- Tests: `test/e2e/course-audience.e2e-spec.ts` (CAU-01 to CAU-12).

## Place master (this client copy, SW30)

The workspace table `place_master` (`src/entities/tenant/place.entity.ts`) holds the company's own tree of places with the company's ids: `type` is `department`, `region`, `zone`, `xetra` or `mandal`, each inside the one before it (`parent_id`; `lft` and `rgt` give everything inside a place in one query). `kind` is the company's finer kind (three kinds of mandal), `wing` is `male` or `female`.

- Made empty by the workspace migration `sw30-place-master`. Filled by `npm run places:import -- <file.json>` (on the server `places:import:prod`, in the release folder): checks the whole list, saves all or nothing, can run again. The list is the company's data: never commit it.
- No screen reads the table yet. People are linked to it by `user_places` (next section).
- Tests: `test/e2e/place-master.e2e-spec.ts` (PLC-01 to PLC-06).

## The company's people (this client copy, SW31)

`npm run karyakars:import -- <file.json>` (on the server `karyakars:import:prod`; `src/database/karyakars-import.ts`) brings the company's people in as active learners. Import the places first.

- The number people know (Kno) is `users.employee_id`, which SSO looks for. `users.company_person_id` is the company's inner id. New columns: `name_g`, `gender`. Not in the `User` entity yet: read them with SQL.
- `user_places`: every place and designation of a person. `users.designation` (text) shows the one with the lowest hierarchy number.
- The list has no emails: each person gets `k<number>@karyakar.invalid`. `MailService.send` sends nothing to an address that ends in `.invalid`.
- Checks the whole list, saves all or nothing, can run again: it finds people by number, updates the company's fields and leaves email, status and roles alone. The file is personal data: never commit it, and take it off the server after the import.
- Tests: `test/e2e/karyakars-import.e2e-spec.ts` (KRY-01 to KRY-07).

## Where the real documentation is

The docs repo `codebusterinfotech/bpco-lms-docs` (locally the `bpco-lms-docs` folder next to this one). **Read its `CLAUDE.md` first**: reading order by task, which doc covers this repo, and the rules for updating docs. Then `HANDOVER.md` for where work stands. Code map of this repo: `reference/lms-api.md` (modules, every endpoint, tables, jobs, and section 11 multi-tenant touch points).

## Run, test, build

- Local: Postgres and Redis in Docker (`docker compose up -d`; on Vivek's laptop Postgres is on 5433 by a local override), then `npm run dev` (port 3000).
- Lint `npx eslint "{src,apps,libs,test}/**/*.ts"`, type check `npm run typecheck`, unit `npm test`, API tests `npm run test:e2e` (rebuilds `elevity_hub_test` itself; one test by name: `npx jest --config ./test/jest-e2e.json -t "AR-01"`).
- For the admin and learner real browser tests: `npm run build`, `DATABASE_NAME=elevity_hub_e2e E2E_FIXTURES_OUT=../bpco-lms-admin/e2e-fixtures.json npm run e2e:seed`, then `npm run e2e:api` (never a plain `node dist/main.js`, which reads the local `.env` and uploads to Bunny).
- Database changes: public tables by a TypeORM migration in `src/database/migrations/public/`; workspace tables by a new additive, safe-to-repeat entry in `TENANT_MIGRATIONS` (`src/database/tenant-migrations.ts`), which runs on every workspace at deploy and at creation.

## Deploy

- **This client copy (SW3):** a push to `single-workspace` runs `deploy-bpco.yml`: lint, type check, unit and API tests, then a deploy to the BPCO server (release folder under `/var/www/bpco-lms/api`, migrations, PM2 `bpco-lms-api`, health check, automatic switch back on failure). Deploy the API before admin and learner when a change needs both. The lines below describe the ElevityHub workflows; their files are still in `.github/workflows` and must not be run for this copy. Server details: docs `system/SERVERS-AND-DEPLOYS.md`. **How it gets there (SW50):** the workflow puts the build in the branch `bpco-release` of this repo (never edit that branch) and the server fetches it within a minute or two; script, timer and tests: `deploy/bpco/` (a change there reaches the server only with `install.sh`, by hand).
- Push `develop-new`: tests (lint, type check, unit, API tests), then deploy to DEV (the shared company DEV server).
- Push `main`: tests only. Prod deploys only by "Run workflow" on `deploy-prod.yml`: release folder, migrations, health check, automatic switch back on failure; deploy the API before admin and learner.

## Rules

- Read the real code before any change; plan with a FURPS check (`docs/FURPS-RULES.md`) and tests that fail first; run only the related tests by name while working, the whole suites once before a push.
- Pushes and deploys need the owner's explicit yes. Never put secret values in code, docs or commits.
- Work in batches; docs are updated at the batch end as `docs/CLAUDE.md` section 5 says.
- API tests use the real app and a real test database; only outside services are switched off. Never point tests at a real database.
- Every test name starts with an ID and the item code.
