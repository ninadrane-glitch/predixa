# Architecture — Predixa

## 1. Product Scope & Positioning

Predixa is a multi-tenant **Inventory Decision Intelligence** SaaS for Indian D2C and ecommerce businesses.

- **Decision-support layer only**: It ingests exports (Excel `.xlsx` and CSV) from existing ERP, WMS, OMS, marketplace, and accounting systems, reconciles stock and demand signals, and computes explainable recommendations.
- **Not an ERP/WMS/OMS**: It never acts as the system of financial or physical record and never automatically submits real purchase orders, alters ad budgets, or executes physical warehouse transfers.
- **Uploads first, integrations later**: Ingestion uses an explicit source-adapter seam (`FILE_UPLOAD` first). Future API/webhook connectors can plug into the same canonical staging and reconciliation pipeline without rewriting calculation or UI layers, and no live integration is ever claimed until implemented and tested.

## 2. Monorepo Structure

```text
apps/
  web/          Next.js App Router (TypeScript, Tailwind CSS v4, shadcn/ui, TanStack Table, Recharts, Zod)
  api/          NestJS REST API (TypeScript, class-validator DTOs, ExcelJS, csv-parse)
  worker/       BullMQ + Redis background worker (async file parsing & deterministic calculation jobs)
packages/
  database/     Prisma v7 schema, @prisma/adapter-pg, migrations, typed DB client
  shared/       Canonical domain enums, TypeScript types, Zod schemas, deterministic math primitives
  config/       Shared TypeScript and ESLint flat configuration
docs/           System specifications and stage documentation
```

### Why `apps/worker` Is Included

Spreadsheet uploads (`.xlsx` workbooks with thousands of SKUs/orders) and full-catalog multi-warehouse recalculations exceed safe synchronous HTTP request budgets and require retryable job tracking. `apps/worker` runs BullMQ consumers backed by Redis while sharing `packages/database` and `packages/shared` directly with `apps/api`. Both `apps/api` and `apps/web` remain independently runnable.

## 3. Multi-Tenancy & Security Model

1. **Strict Backend Tenant Derivation**:
   - Every tenant-owned record carries `organizationId`.
   - Browser requests **never** dictate `organizationId` via body, query parameter, or custom header.
   - `apps/api` verifies HTTP-only `aii_access` JWT + active `RefreshTokenSession` + live `OrganizationMember` records in PostgreSQL on every request, attaching `organizationId` and `role` (`OWNER`, `ADMIN`, `MANAGER`, `ANALYST`, `VIEWER`) to `request.authContext`.
   - Cookie-authenticated state-changing requests enforce double-submit CSRF validation (`aii_csrf` cookie + `X-CSRF-Token` header).
2. **Defense-in-Depth Persistence**:
   - Tenant-owned parent tables expose `@@unique([organizationId, id])` and child relations use composite foreign keys `(organizationId, parentId)` so PostgreSQL prevents cross-organization foreign-key linkage.
   - Service queries explicitly scope `where: { organizationId }`, and multi-record mutations execute inside `prisma.$transaction`.
3. **Environment Safety**:
   - Fabricated/demo data is prohibited in production.
   - Any development demo seed utility is gated behind explicit non-production checks (`NODE_ENV !== 'production'` and `ENABLE_DEMO_SEED === 'true'`) and stamps records clearly as demo data.

## 4. Data Flow & Asynchronous Pipeline

```text
[User Browser (apps/web)]
        |
        | 1. Authenticated upload (.xlsx / .csv)
        v
[REST API (apps/api)] --(validates file type/size, creates ImportBatch in Postgres)--> [PostgreSQL]
        |
        | 2. Enqueues `import.process` job (with verified organizationId)
        v
[Redis / BullMQ] ---> [Background Worker (apps/worker)]
                            |
                            |-- Parses XLSX/CSV deterministically (ExcelJS / csv-parse)
                            |-- Validates rows (missing vs 0 preserved; errors persisted to ImportRowError)
                            |-- Commits valid normalized records in prisma.$transaction
                            |-- Enqueues `calculation.run` job
                            v
                      [Deterministic Calculation Engine (packages/shared + worker/api)]
                            |
                            |-- Computes stock position, velocity, stockout risk, transfers,
                            |   PO recommendations, excess capital, supplier risk, daily priority
                            |-- Stores CalculationRun + Recommendation rows with full provenance
```

## 5. Planned Implementation Stages

- **Stage 0**: Persistent rules (`AGENTS.md`), architecture & domain docs, `docker-compose.yml`, monorepo configuration, and compilable app/package skeletons.
- **Stage 1**: Complete Prisma schema & initial migration, user authentication & RBAC membership guard, organization settings (`INR`, `Asia/Kolkata` configurable), and automated tenant-isolation test suite.
- **Stage 2**: Server-side Excel/CSV upload pipeline, header/column mapping, BullMQ async ingestion, non-silent row-level error logging & reporting, and normalized master-data/inventory/PO/sales endpoints.
- **Stage 3**: Deterministic calculation engine answering all 9 core questions with explicit insufficient-history/missing-data guards, anti-double-counting tests, and full explainability payloads (Reconciliation, Calculation Engine, Forecasting/Stockout, Warehouse Transfers, Purchase Planning, Excess & Ageing).
- **Stage 4**: Unified Decision Intelligence layer & UI (`apps/web`): Central Recommendation Inbox (`/app/recommendations`), Main Decision Dashboard (`/app/dashboard`), Execution Tracking & Outcome Measurement (`/app/execution-outcomes`), AI Decision Assistant (`/app/assistant`), Operational Alerts Center (`/app/alerts`), and 11-Report XLSX/CSV Exports & Monitoring (`/app/reports`).
- **Stage 5**: Dev-only demo dataset seeder verification, Playwright end-to-end verification, optional external messaging/ERP adapters, and production readiness checks.
