# End-to-End Quality, Security & Business-Rule Audit Report (Stage 17)

> **Honesty & Verification Notice**: In this workspace container, `node`, `pnpm`, `npm`, `git`, and `docker` binaries are not installed on `PATH` or default directories. Therefore, every item marked **Verified (Static & Math Audit) / Pending Live Runtime** reflects direct inspection of implemented TypeScript source code, Prisma schema, deterministic formulas, and test assertions written in this repository—NOT live process execution. Run the PowerShell commands in Section 6 on an environment with Node.js `>=22`, pnpm `>=10`, PostgreSQL 16, and Redis 7 to confirm runtime green status.

---

## 1. Audit Test Organization (`seedDevAuditOrganization`)

Added in [`packages/database/src/seed.ts`](../packages/database/src/seed.ts), guarded by `assertSafeDevSeedEnvironment()` to throw immediately if `NODE_ENV=production`:
- **Organization**: `Audit D2C Brand (Dev Only)` (`slug: audit-d2c-brand-dev`, `isDemoOrg: true`, currency `INR`, timezone `Asia/Kolkata`).
- **Warehouses (3)** + Transfer Lanes:
  - `BLR-01` (Bengaluru Central Hub), `MUM-01` (Mumbai West FC), `DEL-01` (Delhi NCR Hub)
  - Lanes: `BLR-01 -> MUM-01` (2 days transit, INR 12/unit), `BLR-01 -> DEL-01` (4 days transit, INR 18/unit)
- **Suppliers (2)**:
  - `SUP-FAST-01` (`FastFormulations India`, default lead time `7d`, default MOQ `50`)
  - `SUP-LONG-02` (`Botanical Extracts LongLead`, default lead time `18d`, default MOQ `100`)
- **SKUs (10)**: `AUD-SKU-01` (Critical Serum), `AUD-SKU-02` (High Risk Cleanser), `AUD-SKU-03` (Excess Hair Oil), `AUD-SKU-04` (Transfer Candidate Mist), `AUD-SKU-05` (Partial PO Toner), `AUD-SKU-06` (Delayed PO Gel), `AUD-SKU-07` (Non-Moving Balm), `AUD-SKU-08` (Insufficient History Scrub, only 4 days sales), `AUD-SKU-09` (Missing Cost Lotion, `unitCost: null`), `AUD-SKU-10` (Returns & Reserved Cream).
- **Sales History**: 95 days (`dayIso(0)` to `dayIso(-94)`) across channels (`AMAZON`, `SHOPIFY`, `WEBSITE`, `FLIPKART`) with distinct warehouse demand patterns (`AUD-SKU-04` sells `2/day` in `BLR-01` vs `10/day` in `MUM-01`).
- **Snapshots & Overlapping Stock Pool**: `AUDIT:T15_WMS` (T-15d), `AUDIT:T1_WMS` (T-1d), and overlapping `AUDIT:T1_AMZ_OVERLAP` on `BLR-01`, with `SourceOwnershipRule` configured as `MIRRORED_POOL` (`AUDIT_WMS` primary priority `10`, `AUDIT_AMAZON` secondary priority `20`), plus distinct `onHandQty`, `reservedQty`, and `damagedQty` buckets.
- **Purchase Orders**: `AUD-PO-OPEN-1` (`UNCONFIRMED`), `AUD-PO-CONF-2` (`CONFIRMED`), `AUD-PO-DELAY-3` (`CONFIRMED`, expected T-4d), and `AUD-PO-PART-4` (`PARTIALLY_RECEIVED`, `100` ordered / `40` received).

---

## 2. End-to-End Business, Mathematical & Security Test Matrix

| ID | Feature / Area | Test Case | Expected Result | Actual Result & Code Evidence | Status | Severity |
|---|---|---|---|---|---|---|
| E2E-01 | Production Seed Guard | Call `seedDevAuditOrganization(prisma, { NODE_ENV: "production" })` | Rejects with `/NODE_ENV=production/` error without seeding | Tested in [`apps/api/test/e2e-journey.integration.spec.ts`](../apps/api/test/e2e-journey.integration.spec.ts) against `assertSafeDevSeedEnvironment()` | Static Pass / Pending Runtime | — |
| E2E-02 | Auth & Onboarding | Register owner (`POST /api/v1/auth/register`), save step 1 & complete step 6 onboarding (`POST /api/v1/onboarding/complete`) with 3 warehouses & 1 supplier | Organization provisioned with `INR`, `Asia/Kolkata`, warehouses, supplier, and planning defaults | Implemented in `OnboardingController` + verified in steps 1–2 of `e2e-journey.integration.spec.ts` | Static Pass / Pending Runtime | — |
| E2E-03 | Master Data CRUD | Create category (`SKIN`), product (`Audit Serum`), SKU (`SERUM-AUD-1`), and supplier-SKU link (`leadTimeDays: 10, moqUnits: 50, orderMultiple: 25`) | Persisted scoped to active `organizationId` | Verified in step 3 of `e2e-journey.integration.spec.ts` | Static Pass / Pending Runtime | — |
| E2E-04 | CSV Upload & Row Error Retention | Upload CSV containing valid `BLR-01`, `MUM-01` rows plus unknown `UNKNOWN-SKU` row and confirm sync | Valid rows create snapshots; invalid `UNKNOWN-SKU` row is never dropped and appears in `GET /api/v1/imports/:id/issues` | Verified in `imports/issues` assertions + `executeImportJob` atomic claim idempotency added in [`packages/database/src/imports/import-runner.ts`](../packages/database/src/imports/import-runner.ts) | Static Pass / Pending Runtime | — |
| E2E-05 | Overlapping Pool Anti-Double-Count | Upload overlapping `AMAZON_IN` snapshot at `MUM-01` (`40 onHand, 10 reserved`), configure `MIRRORED_POOL` with `UNICOMMERCE` primary, run reconciliation | `MUM-01` `availableQty` stays `30` (`40 - 10`), NOT `60` | Asserted (`expect(mumPos.availableQty).toBe(30)`) in step 6 of `e2e-journey.integration.spec.ts` | Static Pass / Pending Runtime | — |
| E2E-06 | Independent Inventory Math Cross-Check | `MUM-01` `SERUM-AUD-1`: `available=30`, `demand=10/day`, `leadTime=10d`, `safetyStockDays=7d`, `reviewPeriod=7d`, `MOQ=50`, `multiple=25` | `stockCover=3.0d`, `ROP=170`, `targetStock=240`, `netRequirement=210`, `recommendedOrderQty=225` | Independently computed and asserted (`toBeCloseTo` / `toBe`) in step 9 of `e2e-journey.integration.spec.ts` | Static Pass / Pending Runtime | — |
| E2E-07 | Downstream Decision Engines | Run forecasting, warehouse intelligence, purchase planning, excess inventory, and central recommendations | Recommendations generated deterministically without duplicate active items | Steps 10–14 executed via API endpoints in `e2e-journey.integration.spec.ts` | Static Pass / Pending Runtime | — |
| E2E-08 | PO Draft vs GRN Inventory Mutation | Create PO draft from recommendation, verify `inventoryMovement.count == 0`, confirm PO, post partial GRN (`100` accepted), check outcomes | PO draft never alters stock; only valid receipt creates movement and updates outcomes | Verified in steps 15–16 of `e2e-journey.integration.spec.ts` | Static Pass / Pending Runtime | — |
| E2E-09 | Alerts, Reports & AI Assistant | Sync alerts, preview `INVENTORY_HEALTH` report, ask `"Which SKU is likely to stock out first?"` | Report rows present; Assistant answers from deterministic backend tool referencing `SERUM-AUD-1` | Verified in steps 17–18 of `e2e-journey.integration.spec.ts` | Static Pass / Pending Runtime | — |
| E2E-10 | RBAC & Cross-Tenant Isolation | Invite `VIEWER` user to Org A (`POST /api/v1/recommendations/run` -> expect `403`); Outsider Org B requests Org A PO ID -> expect `404` & dashboard shows `0` units; Unauthenticated `/dashboard` -> expect `401` | Strict backend enforcement on mutations, tenant boundaries, and expired/missing auth | Verified in step 19 of `e2e-journey.integration.spec.ts` alongside 7 security specs in `apps/api` | Static Pass / Pending Runtime | — |
| UI-01 | Inventory Bucket Explorer Navigation | Navigate to `/app/inventory` from main desktop/mobile sidebar | Live SKU/warehouse stock bucket table showing separated On-Hand, Reserved, Damaged, Blocked, Available, and In-Transit quantities | **Defect Fixed**: Replaced `NotImplementedPanel` with live explorer querying `/api/v1/reconciliation/positions` | Fixed (Static Verified) | CRITICAL |
| UI-02 | Responsive Header & Viewport Fit | Render public and authenticated routes across `360px`, `390px`, `768px`, `1024px`, `1440px`, `1920px` | Zero horizontal overflow (`scrollWidth - clientWidth <= 1`) and usable mobile drawer toggle | **Defect Fixed**: Adjusted [`apps/web/src/components/app/app-shell.tsx`](../apps/web/src/components/app/app-shell.tsx) header widths/dropdown bounds; automated in [`apps/web/e2e/responsive.spec.ts`](../apps/web/e2e/responsive.spec.ts) | Fixed (Static Verified) | HIGH |

---

## 3. Defects Found & Fixed During Audit

1. **CRITICAL — `/app/inventory` Rendered Placeholder (`NotImplementedPanel`)**:
   - **Location**: [`apps/web/src/app/(app)/app/inventory/page.tsx`](../apps/web/src/app/(app)/app/inventory/page.tsx)
   - **Finding**: Sidebar entry **Inventory** routed to an unimplemented stub while the rest of the workspace had live backend screens.
   - **Fix**: Replaced stub with full **Inventory Bucket Explorer** backed by `GET /api/v1/reconciliation/positions` and `/warehouses`, enforcing distinct columns for `On-Hand`, `Reserved`, `Damaged`, `Blocked`, `Available`, and `In-Transit` quantities plus warehouse filtering and pagination. Verified zero remaining `NotImplementedPanel` imports anywhere else in the app.
2. **HIGH — Narrow Mobile Header Overflow (`360px` / `390px`)**:
   - **Location**: [`apps/web/src/components/app/app-shell.tsx`](../apps/web/src/components/app/app-shell.tsx)
   - **Finding**: Organization switcher button, user menu text, and dropdown panels exceeded small viewport widths on `< 400px` screens.
   - **Fix**: Added responsive truncation (`max-w-[145px] sm:max-w-none`, `max-w-[56px] sm:max-w-none`), bounded dropdown widths (`max-w-[calc(100vw-2rem)]`), and `min-w-0 overflow-x-hidden` on `<main>`. Added [`apps/web/e2e/responsive.spec.ts`](../apps/web/e2e/responsive.spec.ts) testing all 6 target widths.
3. **HIGH — Worker Import Retry Race Window**:
   - **Location**: [`packages/database/src/imports/import-runner.ts`](../packages/database/src/imports/import-runner.ts) & [`apps/api/src/imports/import-queue.service.ts`](../apps/api/src/imports/import-queue.service.ts)
   - **Finding**: Re-queued or retried import jobs needed strict state guard to prevent double-execution or partial duplication on retry.
   - **Fix**: Added early-exit idempotency check for `COMPLETED` / `COMPLETED_WITH_ERRORS` plus atomic `updateMany` claim transition before parsing, deterministic `imp-${payload.importJobId}` BullMQ job IDs, and `attempts: 3` exponential backoff.
4. **MEDIUM — Missing Endpoint Rate Limits & Unbounded Spreadsheet Parsing**:
   - **Location**: [`apps/api/src/common/rate-limit.guard.ts`](../apps/api/src/common/rate-limit.guard.ts), [`packages/shared/src/constants.ts`](../packages/shared/src/constants.ts), [`packages/database/src/imports/tabular-parser.ts`](../packages/database/src/imports/tabular-parser.ts)
   - **Finding**: Login, password reset, upload, and public inquiry endpoints lacked per-route throttling, and `.csv`/`.xlsx` parsers lacked explicit row/column caps.
   - **Fix**: Added `RateLimitGuard` (Redis + bounded memory fallback + `Retry-After`) and enforced `MAX_UPLOAD_ROWS = 50_000` and `MAX_UPLOAD_COLUMNS = 100`.

---

## 4. Test Suite Inventory

- **Unit Specs (`22` files)**: `apps/api/src/auth/{auth.security,crypto.util}.spec.ts`, `calculations/calculations.security.spec.ts`, `catalog/master-data.security.spec.ts`, `common/rate-limit.guard.spec.ts`, `health/health.controller.spec.ts`, `imports/imports.security.spec.ts`, `public/public-inquiries.controller.spec.ts`, `reconciliation/reconciliation.security.spec.ts`, `apps/worker/src/queues.spec.ts`, `packages/database/src/{imports/tabular-parser,seed}.spec.ts`, and `10` domain math specs in `packages/shared/src/`.
- **Integration Specs (`16` files)**: All 15 module integration suites in `apps/api/test/` plus [`apps/api/test/e2e-journey.integration.spec.ts`](../apps/api/test/e2e-journey.integration.spec.ts).
- **Playwright E2E Specs (`15` files)**: All module UI specs in `apps/web/e2e/` plus [`apps/web/e2e/responsive.spec.ts`](../apps/web/e2e/responsive.spec.ts).

---

## 5. Remaining Known Issues

- **Live Execution Pending Local Toolchain**: None of the 53 test specs or Next/Nest production builds could be executed inside this container because Node.js, pnpm, and Docker CLI are not installed locally here.
- **Unmapped External Provider Load Testing**: External AI LLM provider latency and external SMTP/WhatsApp channels remain intentionally unconfigured (`LLM_PROVIDER=deterministic`, in-app alerts active) until customer/production keys are provisioned.

---

## 6. Local Verification Commands (Windows PowerShell)

```powershell
pnpm install
docker compose up -d
pnpm db:generate
pnpm db:migrate:dev
pnpm db:seed
pnpm typecheck
pnpm lint
pnpm test
pnpm test:e2e
pnpm build
```
