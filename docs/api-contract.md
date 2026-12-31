# API Contract — Predixa

## 1. Conventions

- **Base URL**: `/api/v1` (except ops probes `/health` and `/ready` at root).
- **Transport**: REST over HTTP/JSON (`multipart/form-data` for file uploads in Stage 2+).
- **Browser Authentication & CSRF**:
  - Access token (`aii_access`) and rotating refresh token (`aii_refresh`) are issued as `HttpOnly`, `SameSite=Lax` cookies (`Secure` in production) — never returned in URLs or stored in `localStorage`.
  - State-changing cookie-authenticated requests require matching double-submit CSRF cookie (`aii_csrf`) and `X-CSRF-Token` header.
- **Tenant Derivation**: Every protected endpoint extracts `userId`, `sessionId`, and `orgId` from the verified token and verifies active `OrganizationMember` status in PostgreSQL on each request. Client-supplied `organizationId` parameters in bodies, query strings, or headers are never trusted.
- **Validation**: NestJS global `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`).

## 2. Implemented Endpoints

### Stage 0 — Operations Probes
- `GET /health` — API process liveness (`status: "ok"`, `service`, `environment`, `timestamp`).
- `GET /ready` — Dependency readiness executing `SELECT 1` against PostgreSQL via Prisma and `PING` against Redis when configured (`200` ready or `503` not_ready).

### Public Marketing Lead Persistence (Pre-Tenant)
- `POST /api/v1/public/contact` — Validates and persists public contact inquiries to `public_inquiries` (`@Public()`, `@SkipCsrf()`, honeypot check).
- `POST /api/v1/public/demo-requests` — Validates and persists demo walkthrough requests (`warehouseBand`, `skuBand`, operational focus) to `public_inquiries`.

### Stage 1 — Auth, Sessions, Organizations, Roles & Audit
- `GET /api/v1/auth/csrf` — Issues/refreshes double-submit CSRF cookie (`aii_csrf`).
- `POST /api/v1/auth/register` — Registers user, creates initial organization (`OWNER` membership), sets auth + CSRF cookies.
- `POST /api/v1/auth/login` — Verifies Argon2id password, establishes rotating refresh session, sets auth + CSRF cookies.
- `POST /api/v1/auth/refresh` — Rotates refresh token; detects reuse and revokes token family on replay.
- `POST /api/v1/auth/logout` — Revokes refresh token family and clears auth/CSRF cookies.
- `POST /api/v1/auth/forgot-password` — Generates hashed single-use password reset token (`devPreviewToken` returned strictly outside production).
- `POST /api/v1/auth/reset-password` — Verifies reset token, updates Argon2id hash, increments `tokenVersion`, and revokes active sessions.
- `GET /api/v1/auth/me` — Returns authenticated user profile, active organization, and all active memberships.
- `POST /api/v1/organizations` — Creates an additional organization (`OWNER` membership) and rotates session into it.
- `POST /api/v1/organizations/switch` — Verifies active `OrganizationMember` for requested org and rotates session into it.
- `GET /api/v1/organizations/current` — Returns active organization details.
- `PATCH /api/v1/organizations/current` — Updates organization settings (`OWNER`, `ADMIN`, `MANAGER`).
- `GET /api/v1/organizations/members` — Lists active members of the active organization.
- `PATCH /api/v1/organizations/members/:memberId/role` — Updates member role (`OWNER`, `ADMIN`; `OWNER` assignment restricted to `OWNER`).
- `POST /api/v1/organizations/invitations` — Creates hashed teammate invitation (`OWNER`, `ADMIN`; `devPreviewToken` strictly outside production).
- `GET /api/v1/organizations/invitations` — Lists invitations for the active organization (`OWNER`, `ADMIN`).
- `POST /api/v1/organizations/invitations/accept` — Accepts invitation matching authenticated user's email and rotates session to the organization.
- `PATCH /api/v1/auth/me` — Updates authenticated user profile (`fullName`).
- `GET /api/v1/onboarding` — Loads saved 6-step onboarding state and draft warehouses/suppliers.
- `PUT /api/v1/onboarding/progress` — Saves partial onboarding progress (`OWNER`, `ADMIN`, `MANAGER`).
- `POST /api/v1/onboarding/complete` — Finalizes onboarding inside transaction (`OWNER`, `ADMIN`, `MANAGER`).
- `GET/POST /api/v1/categories`, `GET/POST/PATCH /api/v1/products`, `PATCH /api/v1/products/:id/archive` — Product & category management (`OWNER`, `ADMIN`, `MANAGER` write; all roles read).
- `GET/POST/PATCH /api/v1/skus`, `PATCH /api/v1/skus/:id/archive` — SKU catalog management (archive/deactivate only, never hard-deleted).
- `GET/POST/PATCH /api/v1/warehouses`, `PATCH /api/v1/warehouses/:id/archive` — Warehouse management.
- `GET/POST/PATCH /api/v1/suppliers`, `PATCH /api/v1/suppliers/:id/archive` — Supplier management.
- `GET/PUT /api/v1/suppliers/:id/skus`, `PATCH /api/v1/suppliers/:id/skus/:mappingId/deactivate` — Supplier-to-SKU mappings (`unitCost`, `moqUnits`, `orderMultiple`, `leadTimeDays`).
- `GET /api/v1/organizations/audit-logs` — Returns latest audit entries scoped to active organization (`OWNER`, `ADMIN`).

### Stage 5 — Excel / CSV Data Imports (`/app/data-imports`)
- `POST /api/v1/imports/upload` — Multipart `.xlsx` / `.csv` upload (max 25 MB, extension + magic-byte validation), computes SHA-256 checksum, extracts sheet list, detects headers + mapping confidence (`HIGH` / `AMBIGUOUS` / `UNMAPPED`), creates `ImportJob` (`PENDING_CONFIRMATION`) + `ImportFilePayload` (`OWNER`, `ADMIN`, `MANAGER`).
- `POST /api/v1/imports/:id/analyze` — Switches Excel worksheet, report type (`DatasetType`), or saved mapping preset (`ImportMapping`) on an inspected upload and recomputes preview + mapping suggestions (`OWNER`, `ADMIN`, `MANAGER`).
- `POST /api/v1/imports/:id/validate` — Non-mutating dry-run validation returning accepted, rejected, warning, duplicate, unmapped SKU/warehouse counts, missing required mappings, and duplicate snapshot warnings (`OWNER`, `ADMIN`, `MANAGER`).
- `POST /api/v1/imports/:id/confirm` — Requires all required columns and explicit `confirmAmbiguousMappings: true` when ambiguous column headers are mapped; optionally saves reusable `ImportMapping`; enqueues BullMQ job on `import.process` (with synchronous execution for smaller uploads when no Redis worker is running outside strict queue mode) (`OWNER`, `ADMIN`, `MANAGER`).
- `POST /api/v1/imports/:id/retry` — Safely re-runs or re-queues an existing import job using idempotent snapshot/sales/PO keys (`OWNER`, `ADMIN`, `MANAGER`).
- `GET /api/v1/imports` — Paginated, filterable import job history scoped to `organizationId` (all authenticated roles).
- `GET /api/v1/imports/:id` — Detailed status and row counts for an import job (polled during `QUEUED` / `PROCESSING`).
- `GET /api/v1/imports/:id/issues` — Paginated row-level `DataQualityIssue` list (`ERROR` / `WARNING`, `rowNumber`, `errorCode`, `message`, `rawPayloadJson`).
- `GET /api/v1/imports/:id/failed-rows.csv` — Exports failed rows (and optionally warnings with `?includeWarnings=true`) with original columns and error explanations as RFC-4180 CSV.
- `GET /api/v1/imports/mappings` & `POST /api/v1/imports/mappings` — List and save reusable organization-scoped column mappings.

### Stage 6 — Data Reconciliation, Aliases & Source Ownership (`/app/reconciliation`)
- `GET /api/v1/reconciliation/sources` & `POST /api/v1/reconciliation/sources` — List and register source systems (`UNICOMMERCE`, `AMAZON_IN`, `FLIPKART`, `SHOPIFY`, etc.).
- `GET/POST /api/v1/reconciliation/sku-aliases`, `PATCH /api/v1/reconciliation/sku-aliases/:id`, `POST /api/v1/reconciliation/sku-aliases/suggest` — Multi-source external SKU alias management; name/barcode candidates are persisted as `PENDING_CONFIRMATION` and require explicit `OWNER`/`ADMIN`/`MANAGER` confirmation before activation.
- `GET/POST /api/v1/reconciliation/warehouse-aliases`, `PATCH /api/v1/reconciliation/warehouse-aliases/:id` — External warehouse code/name mapping preserving original source labels.
- `GET /api/v1/reconciliation/source-rules`, `PUT /api/v1/reconciliation/source-rules`, `DELETE /api/v1/reconciliation/source-rules/:id` — Configurable Source Ownership & Pool rules (warehouse scope, precedence priority, `FULL_SNAPSHOT` vs `MOVEMENT_DELTA`, `QuantityFieldMeaning`, `snapshotTimezone` + `DateInterpretation`, bucket inclusion flags, and `OVERLAPPING_POOL` / `SEPARATE_POOL` / `MIRRORED_POOL` relationships).
- `POST /api/v1/reconciliation/run` — Executes deterministic reconciliation across latest snapshots and movements, persisting `ReconciliationRun`, `ReconciledInventoryPosition`, and `ReconciliationConflict`.
- `POST /api/v1/reconciliation/reprocess-import/:importJobId` — Retries only the rejected rows of an import after aliases are confirmed. Rows already loaded, and anything a newer file changed, are left alone; raw records are untouched. Then runs the agents, as an upload does.
- `GET /api/v1/reconciliation/positions` — Returns authoritative inventory positions with full `ruleExplanation` and `provenanceJson`.
- `GET /api/v1/reconciliation/conflicts` & `POST /api/v1/reconciliation/conflicts/:id/resolve` — Lists side-by-side conflicting source snapshots and records audited `SELECT_SOURCE`, `MANUAL_OVERRIDE`, or `DISMISS` decisions.
- `GET /api/v1/reconciliation/raw-records` — Inspects preserved immutable `RawImportRecord` rows.

### Stage 7 — Central Deterministic Calculation Engine
- `POST /api/v1/calculations/run` — Triggers deterministic inventory calculation pipeline (`OWNER`, `ADMIN`, `MANAGER`; optional `asOfDate`, `skuId`, `warehouseId`; queues on BullMQ `calculation.run` when Redis worker is running or executes synchronously in dev/test fallback).
- `GET /api/v1/calculations/runs` — Paginated audit history of `CalculationRun` executions for active organization.
- `GET /api/v1/calculations/results` — Paginated computed positions (`status`, all 6 distinct stock buckets, eligible inbound, demand rate, safety stock, stock cover, lead-time demand, reorder point, target stock, net purchase requirement, stockout projection, excess units/value, and full step-by-step `traceJson`).

### Stage 8 — Demand Forecasting, WAPE & Stockout Intelligence (`/app/forecasting`, `/app/stockout-intelligence`)
- `POST /api/v1/forecasting/run` — Runs deterministic moving-average demand forecasting (`MA_7`, `MA_30`, `MA_60`, `MA_90`, or `WEIGHTED_MA`), holdout WAPE accuracy evaluation, and time-phased stockout risk evaluation (`OWNER`, `ADMIN`, `MANAGER`). Rejects invalid weighted configurations (`sum !== 1.0`).
- `GET /api/v1/forecasting` — Paginated, filterable latest `DemandForecast` results (`level=SKU|WAREHOUSE`, `warehouseId`, `categoryId`, `method`, `confidenceStatus`, `search`).
- `GET /api/v1/forecasting/accuracy` — Paginated `ForecastAccuracy` holdout backtest records including WAPE % and explicit `EXCLUDED_ZERO_DENOMINATOR` / `INSUFFICIENT_DATA` explanations.
- `GET /api/v1/forecasting/sku/:skuId` — SKU forecast breakdown (SKU-total + warehouse-scoped rows), clean daily sales/returns/suppression time series, and WAPE history.
- `GET /api/v1/stockout-intelligence` — Paginated `StockoutRiskSnapshot` list distinguishing simple stock cover from time-phased stockout dates and risk labels (`CRITICAL`, `HIGH`, `MEDIUM`, `HEALTHY`, `UNAVAILABLE`).
- `GET /api/v1/stockout-intelligence/sku/:skuId` — Warehouse-level stockout risk projections, open purchase orders/transfers (`PO`/`TRANSFER`), and warning flags for one SKU.
- `POST /api/v1/stockout-intelligence/simulate` — Pure ephemeral **Hypothetical Scenario Simulator** (`dailyDemandOverride`, `demandGrowthPct`, `supplierLeadTimeDaysOverride`, `safetyStockDaysOverride`, `planningHorizonDaysOverride`, `hypotheticalInboundQty`, `hypotheticalInboundDate`); returns `isHypothetical: true` and never modifies persisted DB records.

### Stage 9 — Warehouse Intelligence & Advisory Transfer Workflow (`/app/warehouse-intelligence`)
- `GET /api/v1/warehouse-intelligence/dashboard` — Warehouse-level inventory value (omitting missing-cost SKUs from numeric sum with `missingCostSkuCount`), distinct stock buckets, daily demand (`unattributedDemandSkuCount`), stock cover, critical/excess SKUs, and transfer opportunity counts.
- `GET /api/v1/warehouse-intelligence/comparison` — Paginated, filterable SKU × Warehouse comparison matrix showing `onHand`, `reserved`, `damaged`, `available`, `forecastDailyDemand`, `stockCoverDays`, `safetyStockQty`, `eligibleInboundQty`, `projectedShortageQty`, and `transferableSurplusQty`.
- `GET /api/v1/warehouse-intelligence/lanes`, `PUT /api/v1/warehouse-intelligence/lanes`, `DELETE /api/v1/warehouse-intelligence/lanes/:id` — Manage warehouse-to-warehouse transit time (`transitDays`), freight cost, `packSize`, and `minTransferQty` (`OWNER`, `ADMIN`, `MANAGER` write; all roles read).
- `PUT /api/v1/warehouse-intelligence/restrictions` — Configure source `WarehouseSKUConfiguration` transfer-out permissions, minimum reserve units, pack size, and minimum transfer threshold (`OWNER`, `ADMIN`, `MANAGER`).
- `POST /api/v1/warehouse-intelligence/run` — Generates deterministic inter-warehouse transfer recommendations with `RecommendationEvidence` and stockout-vs-transit feasibility classification (`OWNER`, `ADMIN`, `MANAGER`).
- `GET /api/v1/warehouse-intelligence/recommendations` & `GET /api/v1/warehouse-intelligence/recommendations/:id` — Inspect transfer recommendations, safety stock before/after, supplier comparisons, evidence, and action history.
- `POST /api/v1/warehouse-intelligence/recommendations/:id/review`, `PATCH .../edit`, `POST .../approve`, `POST .../reject`, `POST .../assign`, `POST .../create-draft` — Transactional review, quantity edit (strictly capped by `maxSafeTransferQty`), org-member assignment, approval/rejection, and advisory `StockTransfer` draft creation.
- `GET /api/v1/warehouse-intelligence/transfers`, `GET .../transfers/:id`, `POST .../dispatch`, `POST .../receipt`, `POST .../discrepancy` — Internal advisory transfer tracking lifecycle (`DRAFT` -> `IN_TRANSIT` -> `PARTIALLY_RECEIVED` / `RECEIVED` / `DISCREPANCY`); never executes external physical transfers automatically.

### Stage 10 — Purchase Planning & PO Lifecycle (`/app/purchase-planning`)
- `POST /api/v1/purchase-planning/run` — Evaluates SKU-warehouse replenishment across all active `SupplierSKU` options, separating confirmed inbound POs and approved transfers, enforcing MOQ / order-multiple / MOV upward adjustments, and computing actual PO receipt lead-time history (`OWNER`, `ADMIN`, `MANAGER`).
- `GET /api/v1/purchase-planning/recommendations` & `GET /api/v1/purchase-planning/recommendations/:id` — Returns planned replenishment lines, adjustment steps, multi-supplier comparisons, observed lead-time averages, and overdue PO alerts.
- `POST /api/v1/purchase-planning/recommendations/:id/review`, `PATCH .../edit`, `POST .../change-supplier`, `POST .../approve`, `POST .../reject`, `POST .../create-po-draft` — Transactional operator workflow culminating in internal advisory `UNCONFIRMED` PO drafts.
- `GET /api/v1/purchase-planning/purchase-orders`, `GET .../purchase-orders/:id`, `GET .../purchase-orders/:id/export` (RFC-4180 CSV), `POST .../mark-raised`, `POST .../confirm`, `POST .../dispatch`, `POST .../receipt`, `POST .../cancel` — Internal PO lifecycle; duplicate `receiptNumber` and over-receipts are blocked, and only `recordPoReceipt` writes `InventoryMovement(RECEIPT)` to update physical on-hand/available stock.

### Stage 11 — Excess & Slow-Moving Inventory Intelligence (`/app/excess-inventory`)
- `POST /api/v1/excess-inventory/run` — Evaluates excess, slow-moving, non-moving (`0` sales over verified history vs `MISSING_SALES_HISTORY`), declining demand (`<= -25%`), ageing buckets, and verified-cost valuation (`LATEST_SKU_COST`, `WEIGHTED_AVG_PO_COST`, `SUPPLIER_PRIMARY_COST`, `SNAPSHOT_UNIT_COST`) (`OWNER`, `ADMIN`, `MANAGER`).
- `GET /api/v1/excess-inventory/dashboard` (`?quantityBasis=AVAILABLE|ON_HAND&costBasisPreference=...`) — Aggregates excess units/capital (leaving uncosted SKUs out of numeric sums with `missingCostPositionsCount`), inventory value, slow/non-moving counts, ageing buckets, warehouse breakdown, and highest-value excess SKUs.
- `GET /api/v1/excess-inventory/items` — Paginated, filterable excess snapshots with cost/age basis, warnings, and decision suggestions (`STOP_OR_REDUCE_PURCHASING`, `CONSIDER_WAREHOUSE_TRANSFER`, `REVIEW_DEMAND`, `REVIEW_PRICING_OR_PROMOTIONS`, `INVESTIGATE_OBSOLETE_STOCK`).
- `POST /api/v1/excess-inventory/items/:id/action` — Records audited `REVIEWED`, `ACCEPTED`, or `DISMISSED` decisions (`OWNER`, `ADMIN`, `MANAGER`, `ANALYST`).

### Stage 12 — Central Recommendation Engine (`/app/recommendations`)
- `POST /api/v1/recommendations/run` — Ingests outputs across Stockout Intelligence, Warehouse Transfer Intelligence, Purchase Planning, Excess Inventory Intelligence, Data Quality Issues / Reconciliation Conflicts, and Supplier / PO Risks (`OWNER`, `ADMIN`, `MANAGER`). Deduplicates active issues by `(organizationId, issueKey)`: skips identical evidence, bumps `version` + appends `RecommendationEvidence` when evidence changes, and expires resolved open items.
- `GET /api/v1/recommendations` (`?type=&priorityBand=&lifecycleStatus=&warehouseId=&skuId=&search=&page=&pageSize=`) — Paginated, prioritized decision inbox scoped by `authContext.organizationId`.
- `GET /api/v1/recommendations/:id` — Returns full provenance (`latestEvidence`, versioned `evidenceHistory`, `priorityReason`, `currentCondition`, `recommendedAction`, `dataFreshness`, `warnings`, `actions`).
- `POST /api/v1/recommendations/:id/review` (`ANALYST`+), `PATCH .../edit` (`MANAGER`+), `POST .../approve`, `POST .../reject`, `POST .../start`, `POST .../complete`, `POST .../expire`, `POST .../assign`, `POST .../comment` (`ANALYST`+) — Audited lifecycle transitions (`NEW -> UNDER_REVIEW -> EDITED -> APPROVED -> IN_PROGRESS -> COMPLETED`, plus `REJECTED` / `EXPIRED`) and comments. Never executes external POs or transfers automatically.

### Stage 13 — Main Decision Dashboard (`/app/dashboard`)
- `GET /api/v1/dashboard` (`?startDate=&endDate=&warehouseId=&categoryId=&skuId=&channel=&recommendationStatus=&page=&pageSize=`) — Server-aggregated executive decision overview scoped by verified `authContext.organizationId`. Returns 10 backend-computed KPIs (`totalInventoryUnits`, `availableInventoryUnits`, `totalInventoryValue`, `criticalStockoutSkusCount`, `atRiskSkusCount`, `excessInventoryValue`, `averageStockCoverDays`, `openPurchaseOrdersCount`, `pendingTransfersCount`, `pendingRecommendationsCount`), missing-cost/missing-demand counts, explicit aggregation formulas, and all 8 operational dashboard sections.
- `GET /api/v1/dashboard/channels` — Lists distinct `SalesDaily.channel` values recorded for the active organization.

### Stage 14 — Purchase/Transfer Execution Tracking & Outcome Measurement (`/app/execution-outcomes`)
- `POST /api/v1/outcomes/sync` — Synchronizes `RecommendationOutcome` baseline snapshots, PO/transfer execution quantities, delays, discrepancies, and conservative impact stages (`OWNER`, `ADMIN`, `MANAGER`).
- `GET /api/v1/outcomes/summary` — Returns impact-stage funnel counts/values strictly distinguishing `ESTIMATED_OPPORTUNITY`, `APPROVED_ACTION`, `EXECUTED_ACTION`, `REALISED_IMPACT`, and `UNVERIFIED_IMPACT`, plus PO/transfer execution counters.
- `GET /api/v1/outcomes` & `GET /api/v1/outcomes/:recommendationId` — Paginated reconciliation rows with attribution (`createdBy`, `reviewedBy`, `editedBy`, `approvedBy`, `rejectedBy`, `completedBy`), preserved `originalRecommendedQty`, expected vs actual dates, and baseline vs actual formula explanations.
- `POST /api/v1/outcomes/:recommendationId/notes` — Records customer verification notes and evidence references (`ANALYST`+).
- `POST /api/v1/warehouse-intelligence/transfers/:id/cancel` — Cancels un-dispatched advisory transfer drafts cleanly (`MANAGER`+), while transfer dispatch/receipt record physical `InventoryMovement` (`TRANSFER_OUT`, `TRANSFER_IN`, `DAMAGE`) exclusively on verified movement events.

### Stage 15 — AI Decision Assistant (`/app/assistant`)
- `GET /api/v1/assistant/suggested-questions` — Curated inventory operational questions covering stockout risk, low cover `<10d`, warehouse needs, monthly purchases, delayed suppliers, excess capital, transfer vs PO, and criticality explainability.
- `GET /api/v1/assistant/conversations`, `POST /api/v1/assistant/conversations`, `GET .../conversations/:id`, `DELETE .../conversations/:id` — Tenant- & user-scoped Q&A conversation threads.
- `POST /api/v1/assistant/conversations/:id/messages` — Routes natural-language questions to whitelisted deterministic backend tools (`getStockoutRisksTool`, `getWarehouseNeedsAndComparisonTool`, `getPurchasePlanAndDelayTool`, `getExcessAndTiedUpCapitalTool`, `compareTransferVsPurchaseTool`, `getRecommendationDetailsTool`) and formats answers via configurable server-side `LlmExplanationProvider` without LLM arithmetic or arbitrary SQL.

### Stage 16 — Alerts Center, Reports & Operational Monitoring (`/app/alerts` & `/app/reports`)
- `POST /api/v1/alerts/sync` (`MANAGER`+), `GET /api/v1/alerts`, `GET /api/v1/alerts/summary`, `GET /api/v1/alerts/:id`, `POST .../:id/assign`, `POST .../:id/acknowledge` (`ANALYST`+), `POST .../:id/resolve`, `POST .../:id/dismiss` — Evaluates all 10 alert conditions with `(organizationId, issueKey)` deduplication, material-change updates, auto-reopen on recurrence, action history, and explicit in-app-only guard (external email/SMS/WhatsApp disabled).
- `GET /api/v1/reports/definitions`, `GET /api/v1/reports/:reportType/preview`, `GET /api/v1/reports/:reportType/export?format=csv|xlsx` — All 11 operational reports with server-side filters, currency/timezone/data-date metadata, and exact preview-to-export parity.
- `GET /api/v1/reports/monitoring` — Pipeline freshness (last inventory import, sales date, snapshot, failed imports, stale dataset age, unmapped aliases, open conflicts) plus BullMQ queue probe.

### Phase 1 — Agents & AI Operations Centre (`/app/ai-operations`)
- `GET /api/v1/agents` — Every agent with its status, last run, duration, records processed, findings, new recommendations, pending approvals and last error, plus the active workflow and schedule.
- `GET /api/v1/agents/runs` & `GET /api/v1/agents/runs/:id` — Paginated workflow history, and one workflow with its agent runs.
- `POST /api/v1/agents/workflows` — Runs all agents. `202` when started, `409` while another run is active. `OWNER`/`ADMIN`/`MANAGER`.
- `POST /api/v1/agents/runs/:id/retry` — `:id` is a failed agent run. Retries it, the agents that depend on it, and any that were skipped in that run. `OWNER`/`ADMIN`/`MANAGER`.
- `PATCH /api/v1/agents/:key/settings` — `isEnabled` (not for Data Intelligence or Demand Forecasting) and `dailyHour` (Data Intelligence only). `OWNER`/`ADMIN`.
- `POST /api/v1/agents/schedules/run-due` — For an external scheduler, not a browser. Needs the `x-cron-secret` header to equal `AGENT_CRON_SECRET`; returns `404` when that is unset, under 24 characters, or wrong.

Every import that commits stock, sales, orders, receipts, transfers or costs starts a workflow by itself. The same event starts only one.

## 3. Future Extensions (Post-MVP Integrations & External Messaging)
- Read-only external marketplace/ERP connectors (Shopify, Amazon IN, Unicommerce, Zoho/Tally) and opt-in email/SMS/WhatsApp alert delivery adapters once tenant credentials and consent workflows are added.
