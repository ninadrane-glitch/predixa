# AGENTS.md — Predixa

## Product & Positioning
- **Product**: Predixa — multi-tenant Inventory Decision Intelligence SaaS for Indian D2C & ecommerce brands.
- **Defaults**: Currency `INR`, timezone `Asia/Kolkata` (both configurable per organization).
- **Positioning**: Intelligence & decision-support layer only (not ERP/WMS/OMS). Start with Excel/CSV uploads; design adapters for future integrations without claiming live integrations until built and tested.
- **Safety Boundary**: Never automatically submit real purchase orders, change ad budgets, or execute physical stock transfers.

## Non-Negotiable Architecture & Security Rules
- **Tenant Isolation**: Isolate all customer data by `organizationId` in the backend. NEVER trust an `organizationId` from browser payloads, query params, or headers; always derive it from verified auth and active organization membership.
- **Server-Side Validation**: Validate all API inputs (`class-validator` DTOs / Zod) and uploaded files (type, size, structure, row values) on the server.
- **Transactions**: Wrap multi-record business mutations in database transactions (`prisma.$transaction`).
- **Environment Separation**: Never use fabricated data in production. Development demo data must be explicitly marked and blocked when `NODE_ENV=production`.

## Non-Negotiable Inventory & Calculation Rules
- **Deterministic Math Only**: All calculations must run in deterministic backend TypeScript code. NEVER use an LLM for arithmetic.
- **Full Provenance**: Every recommendation must include `inputs`, `formulaOrRule`, `assumptions`, `sourceRecords`, and `calculatedAt`.
- **Distinct Stock Buckets**: Keep `onHand`, `reserved`, `damaged`, `blocked`, `available`, and `inTransit` strictly distinct. Never count the same physical stock pool twice, and never count `inTransit` as available at the destination before receipt.
- **Purchase Order Integrity**: Never double-count inbound PO quantities. Distinguish `UNCONFIRMED`, `CONFIRMED`, `PARTIALLY_RECEIVED`, `FULLY_RECEIVED`, and `CANCELLED` statuses.
- **Missing vs Zero**: Never coerce missing data (`null`/absent) to `0`.
- **Forecast Honesty**: Do not issue confident forecasts when history is insufficient; return explicit `INSUFFICIENT_HISTORY` / warning / `UNAVAILABLE` status.
- **Import Integrity**: Never silently discard invalid Excel/CSV rows; persist row-level errors and warnings for inspection.

## Engineering & Staged Workflow Rules
- **Monorepo Layout**: `apps/web` (Next.js App Router), `apps/api` (NestJS), `apps/worker` (Redis/BullMQ), `packages/database` (Prisma/PostgreSQL), `packages/shared` (types/schemas/constants/math), `packages/config`, `docs/`. Keep frontend and backend separately runnable.
- **Rule Hygiene**: Keep `AGENTS.md` concise; put detailed specs in `docs/`. Do not add invalid `.agents/rules/*.md` files.
- **Staged Delivery**: Follow Plan Mode per stage, wait for approval before substantial implementation, add automated tests (calculations, tenant isolation, imports, workflows), verify via real tests/typecheck/lint/build/UI interaction, and never claim a feature works until actually tested.
