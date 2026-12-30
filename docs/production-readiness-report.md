# Production Readiness Report (Stage 18)

> **Honesty & Execution Status**: Static code, security control, manifest, and structural verification completed across all apps and packages. **Live builds, migrations, Vitest runs, Playwright browser runs, Docker image builds, and PostgreSQL restore drills were NOT executed in this workspace container** because `node`, `pnpm`, `npm`, `git`, and `docker` are not installed on this machine's `PATH`. No live deployment, DNS change, or live DB migration has been performed.

---

## 1. Verified Implemented Controls (Static & Code-Level)

### Security Controls
- **Input Validation**: Global `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })` registered in [`apps/api/src/main.ts`](../apps/api/src/main.ts) on all REST endpoints; frontend forms validated via Zod.
- **Tenant Isolation & RBAC**: Every tenant endpoint derives `organizationId` exclusively from verified session/membership guards (`AuthService`), never from browser payloads, query parameters, or client headers; 5 roles (`OWNER`, `ADMIN`, `MANAGER`, `ANALYST`, `VIEWER`) enforced server-side.
- **Authentication & CSRF**: HTTP-only cookie session flow with refresh-token rotation/revocation, Argon2id password hashing, and double-submit `X-CSRF-Token` validation (`CSRF_HEADER_NAME`).
- **Explicit CORS & Proxy Headers**: `parseAllowedCorsOrigins()` enforces explicit non-wildcard `CORS_ORIGIN` in `NODE_ENV=production` (fail-fast error if wildcard `*` or unset), disables `x-powered-by`, respects configurable `TRUST_PROXY`, and sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and production `Strict-Transport-Security`.
- **Rate Limiting**: [`RateLimitGuard`](../apps/api/src/common/rate-limit.guard.ts) applied globally and configured via `@RateLimit(...)` on auth (`login`, `register`, `forgot-password`, `reset-password`), file uploads (`imports`), and public lead/demo forms (`public-inquiries`). Uses atomic Redis `INCR`/`PEXPIRE` with bounded in-memory `Map` fallback and `Retry-After` HTTP `429` responses. Unit-tested in [`rate-limit.guard.spec.ts`](../apps/api/src/common/rate-limit.guard.spec.ts).
- **Spreadsheet Resource Caps**: [`tabular-parser.ts`](../packages/database/src/imports/tabular-parser.ts) enforces `MAX_UPLOAD_ROWS = 50_000` and `MAX_UPLOAD_COLUMNS = 100` alongside upload byte size limits to mitigate spreadsheet memory-exhaustion DoS.
- **Redacted Logging & Error Monitoring**: [`StructuredLogger`](../apps/api/src/common/structured-logger.ts) emits structured JSON in `NODE_ENV=production` and redacts `password`, `token`, `secret`, `cookie`, `authorization`, `x-csrf-token`, `apiKey`, `bearer`, and `credential` keys/tokens. [`GlobalExceptionFilter`](../apps/api/src/common/http-exception.filter.ts) suppresses 5xx internal error messages/stacks in production responses and dispatches redacted 5xx payloads to optional `ERROR_WEBHOOK_URL`.

### Reliability & Background Job Resilience
- **Health & Readiness Endpoints**: `GET /health` (liveness) and `GET /ready` (PostgreSQL + Redis checks) excluded from API global prefix for load-balancer/container probes.
- **BullMQ Retries & Dead-Letter Queue**: [`import-queue.service.ts`](../apps/api/src/imports/import-queue.service.ts) configures deterministic `imp-${payload.importJobId}` deduplication and `attempts: 3` with exponential backoff. Exhausted worker failures route to [`QUEUE_NAMES.DEAD_LETTER`](../packages/shared/src/constants.ts) (`dead.letter`) and write `AuditLog` entries (`BACKGROUND_JOB_DEAD_LETTERED`).
- **Crash Recovery & Idempotent Execution**: [`recoverStaleProcessingJobs`](../apps/worker/src/workers.ts) re-queues orphaned `ImportJob` rows stuck in `PROCESSING` longer than 10 minutes at worker startup and marks stale `CalculationRun` entries `FAILED`. [`executeImportJob`](../packages/database/src/imports/import-runner.ts) uses early-exit status checks and atomic `updateMany` claims to avoid duplicate ingestion across retries.

### Performance & UX Readiness
- **Responsive Viewport Fixes (`360px` to `1920px`)**: Fixed narrow header truncation/overflow in [`app-shell.tsx`](../apps/web/src/components/app/app-shell.tsx), replaced `/app/inventory` stub with real bucket explorer table, confirmed responsive `overflow-x-auto` table wrappers, and added [`responsive.spec.ts`](../apps/web/e2e/responsive.spec.ts).
- **Database Pagination & Indexes**: Server-side pagination and indexed queries across `organizationId`, `skuId`, `warehouseId`, `salesDate`, and recommendation/alert filters in `schema.prisma`.

### Deployment Artifacts Created
- Environment template (no secrets): [`.env.production.example`](../.env.production.example)
- Multi-stage non-root Dockerfiles: [`deploy/Dockerfile.api`](../deploy/Dockerfile.api), [`deploy/Dockerfile.worker`](../deploy/Dockerfile.worker), [`deploy/Dockerfile.web`](../deploy/Dockerfile.web)
- Production Compose stack: [`docker-compose.prod.yml`](../docker-compose.prod.yml) (binds API/Web to `127.0.0.1`, sets PostgreSQL & Redis named volumes and healthchecks)
- HTTPS Nginx reverse proxy config: [`deploy/nginx.conf.example`](../deploy/nginx.conf.example)
- Operations, backup/restore drill & rollback guide: [`docs/deployment-guide.md`](./deployment-guide.md)

---

## 2. Pending / Unverified Live Items (Not Executed Here)

| Check / Requirement | Current Status | Blocking Reason in This Container | Required Action Before Go-Live |
|---|---|---|---|
| `pnpm typecheck`, `pnpm lint`, `pnpm build` | **Not Run** | No `node` / `pnpm` installed locally | Run on CI / deployment host with Node `>=22` & pnpm `>=10` |
| Unit & Integration Suites (`pnpm test` — 22 unit + 16 integration specs) | **Not Run** | No `node` / PostgreSQL / Redis runtime locally | Run against local or CI PostgreSQL 16 & Redis 7 |
| Playwright E2E + Responsive Viewports (`pnpm test:e2e` — 15 specs incl. `responsive.spec.ts`) | **Not Run** | No `node` / Chromium browser runtime locally | Run `pnpm test:e2e` and inspect trace/screenshot artifacts |
| Docker Image Builds (`docker compose -f docker-compose.prod.yml build`) | **Not Run** | No Docker Engine / CLI installed locally | Build images and verify `/health` and `/ready` container healthchecks |
| PostgreSQL `pg_dump` / `pg_restore` Disaster Recovery Drill | **Documented Only** | No live PostgreSQL server running locally | Execute non-destructive restore drill documented in [`docs/deployment-guide.md`](./deployment-guide.md) and sign off row counts |

---

## 3. Remaining Risks & Recommended Pre-Launch Mitigations

1. **PostgreSQL Least-Privilege Role Creation**: Ensure production `DATABASE_URL` uses a restricted runtime role (`SELECT, INSERT, UPDATE, DELETE` only) separate from the schema migration user as documented in `docs/deployment-guide.md`.
2. **Dead-Letter Queue Reprocessing Operations**: Exhausted jobs are preserved in BullMQ `dead.letter` and `AuditLog`, but require operator triage + retry from `/app/data-imports` until an automated DLQ inspector screen is requested.
3. **Redis Availability for Multi-Instance Rate Limiting**: If `REDIS_URL` is unreachable on startup, `RateLimitGuard` degrades safely to per-instance in-memory counters; monitor `/ready` and Redis connectivity before scaling `apps/api` horizontally beyond 1 replica.
4. **Optional External LLM Keys (`AI Assistant`)**: Production deployments default to `LLM_PROVIDER=deterministic` unless `LLM_API_KEY` is explicitly configured; validate provider quota limits prior to switching from deterministic mode.
