# Production Deployment & Operations Guide

> **Safety Reminder**: Never deploy, migrate a live production database, expose wildcard CORS, or enable `ENABLE_DEMO_SEED` in production without explicit change approval.

---

## 1. Environment Configuration
1. Copy `.env.production.example` to `.env.production` outside Git tracking.
2. Generate high-entropy secrets:
   - `AUTH_SECRET`: minimum 64 random bytes (`openssl rand -hex 64`).
   - Distinct strong `POSTGRES_PASSWORD` and `REDIS_PASSWORD`.
3. Set `CORS_ORIGIN` to the exact HTTPS origin (`https://app.example.com`) and set `TRUST_PROXY=true` behind Nginx/ALB so `RateLimitGuard` uses client `X-Forwarded-For` IPs accurately.
4. Keep `ENABLE_DEMO_SEED=false` and `NODE_ENV=production` at all times. Keep `LLM_API_KEY` server-side only (never in `NEXT_PUBLIC_*`).

---

## 2. Database Privileges & Migration Procedure
1. **Least-Privilege PostgreSQL Setup**:
   - Use a dedicated migration admin role solely during CI/CD migrations (`prisma migrate deploy`), while runtime `DATABASE_URL` uses a role limited to `SELECT, INSERT, UPDATE, DELETE` on application tables (no `SUPERUSER` or `CREATEDB`).
2. **Pre-Migration Backup** (mandatory before schema changes):
   ```bash
   pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f "backup-pre-deploy-$(date +%Y%m%d-%H%M%S).dump"
   ```
3. **Run Migrations**:
   ```powershell
   pnpm --filter @aii/database db:migrate:deploy
   ```
   Verify `_prisma_migrations` has zero failed entries and confirm `/ready` returns HTTP `200`.

---

## 3. PostgreSQL Backup & Restore Testing Procedure
1. **Automated Daily Encrypted Backups**:
   ```bash
   pg_dump -Fc --no-owner --no-acl "$DATABASE_URL" -f "/backups/aii-$(date +%Y%m%d-%H%M%S).dump"
   ```
2. **Non-Destructive Restore Drill** (test into an isolated staging/restore DB before trusting backups):
   ```bash
   createdb aii_restore_verify
   pg_restore --no-owner --no-acl -d aii_restore_verify /backups/aii-YYYYMMDD-HHMMSS.dump
   psql "$RESTORE_URL" -c "SELECT COUNT(*) FROM organizations; SELECT COUNT(*) FROM recommendations; SELECT COUNT(*) FROM inventory_snapshots;"
   dropdb aii_restore_verify
   ```
   Confirm `reconciled_inventory_positions`, `recommendation_outcomes`, `import_jobs`, and `_prisma_migrations` counts match production expectations before signing off the restore test.

---

## 4. Container Build, Startup & Reverse Proxy (HTTPS)
1. Build and launch stack:
   ```powershell
   docker compose -f docker-compose.prod.yml up -d --build
   ```
2. Configure TLS certificates (e.g., Let's Encrypt) and apply `deploy/nginx.conf.example`.
3. Verify `GET https://app.example.com/health` and `GET https://app.example.com/ready` return HTTP `200`.

---

## 5. Redis, Background Worker & Dead-Letter Queue Ops
- `apps/worker` connects via `REDIS_URL` with BullMQ retries (`attempts: 3`, exponential 2s backoff).
- **Startup Crash Recovery**: `recoverStaleProcessingJobs` reclaims orphaned `ImportJob` records stuck in `PROCESSING` longer than 10 minutes back to `QUEUED` and marks stale stuck `CalculationRun` entries `FAILED`.
- **Dead-Letter Queue (`dead.letter`)**: Permanently failing jobs are forwarded to `dead.letter` and logged to `AuditLog` (`BACKGROUND_JOB_DEAD_LETTERED`). Monitor queue depths directly on `/app/reports` -> **Pipeline & Dataset Monitoring**.

---

## 6. Structured Logging & Error Monitoring
- In `NODE_ENV=production`, `StructuredLogger` emits JSON lines to stdout/stderr for log aggregation (CloudWatch, Loki, Datadog) and automatically scrubs `password`, `token`, `cookie`, `authorization`, `x-csrf-token`, `apiKey`, and `secret` keys.
- Set `ERROR_WEBHOOK_URL` to route HTTP 5xx server alerts to Slack/PagerDuty/monitoring without returning stack traces to API callers.

---

## 7. Deployment & Rollback Checklist
1. [ ] Pre-deploy PostgreSQL backup completed & verified.
2. [ ] `.env.production` secrets verified (`NODE_ENV=production`, explicit `CORS_ORIGIN`, `ENABLE_DEMO_SEED=false`).
3. [ ] Migrations applied cleanly (`db:migrate:deploy`).
4. [ ] API `/ready` (`postgres: ok`, `redis: ok`), Web `/`, and Worker startup logs healthy.
5. [ ] Smoke test: login + CSRF cookie + Dashboard load + Export CSV/XLSX.
6. **Rollback Procedure**:
   - Re-tag and start prior container images (`docker compose -f docker-compose.prod.yml up -d --no-deps api worker web`).
   - If the failed release included an incompatible migration, pause incoming API traffic, restore the pre-deploy `pg_dump` snapshot into a clean DB or apply the tested reverse SQL script, and re-verify `/ready`.
