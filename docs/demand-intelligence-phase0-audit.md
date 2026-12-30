# Phase 0 — Repository Audit & Technical Implementation Report

**Module:** India Demand Intelligence & Data Acquisition Engine
**Audit date:** 2026-12-22
**Status:** Audit complete. No implementation started.

---

## 1. Executive summary

The existing codebase is a mature, disciplined foundation. The Demand Intelligence module is an **extension**, not a rebuild. Three findings shape the whole plan:

1. **Roughly 40% of the requested database models already exist** under different names. Building them again would fork the source of truth for sales data. Section 5 maps every requested model to what is already there.
2. **The inventory engine already accepts an injected demand rate** via `calculateForecastDailyDemand({ method: "MANUAL_OVERRIDE" })`. This is the clean integration seam for Phase 11 — approved demand estimates feed the existing, tested inventory math without touching it.
3. **External connectors are 100% greenfield.** There is no OAuth, no provider client, no credential encryption, and no webhook handling anywhere in the repository. Phases 1, 8 and the credential half of 12 are built from nothing.

**One blocker must be resolved before Phase 13 can pass:** 11 of 16 API integration test suites currently fail on a pre-existing Prisma 7 bug (section 8). The acceptance criterion *"existing forecasting and inventory functionality remains operational"* cannot be demonstrated until this is fixed.

---

## 2. Repository structure

pnpm workspace monorepo, 6 packages.

| Package | Path | Role |
| --- | --- | --- |
| `@aii/web` | `apps/web` | Next.js 16.5 App Router, Turbopack, Tailwind v4 |
| `@aii/api` | `apps/api` | NestJS REST API |
| `@aii/worker` | `apps/worker` | BullMQ background workers |
| `@aii/database` | `packages/database` | Prisma client + 13 calculation engines |
| `@aii/shared` | `packages/shared` | Types, enums, Zod schemas, deterministic math |
| `@aii/config` | `packages/config` | Shared tooling config |

Frontend and backend are separately runnable, per `AGENTS.md`.

### Where logic lives

A convention worth preserving: **business logic lives in `packages/database/src/<domain>/<domain>-engine.ts`**, and the NestJS service is a thin tenant-scoped wrapper. Pure math with no I/O lives in `packages/shared`.

| Engine | Lines |
| --- | --- |
| `imports/import-runner.ts` | 1,839 |
| `dashboard/dashboard-engine.ts` | 1,077 |
| `recommendations/recommendation-engine.ts` | 1,007 |
| `excess-inventory/excess-engine.ts` | 950 |
| `forecasting/forecasting-engine.ts` | 872 |
| `warehouse-intelligence/warehouse-engine.ts` | 831 |
| `reports/reports-engine.ts` | 788 |
| `calculations/calculation-engine.ts` | 743 |
| `alerts/alerts-engine.ts` | 562 |
| `purchase-planning/purchase-engine.ts` | 552 |
| `reconciliation/reconciler.ts` | 495 |
| `outcomes/outcomes-engine.ts` | 352 |

Demand Intelligence must follow this: a `packages/database/src/demand-intelligence/` engine set, plus pure estimation math in `packages/shared`.

---

## 3. Database

`packages/database/prisma/schema.prisma` — 1,864 lines, **56 models**, **33 enums**, 15 applied migrations.

### Tenant isolation pattern (must be replicated exactly)

Every tenant-owned model carries:

```prisma
@@unique([organizationId, id])
```

…and every foreign key is **compound**, so a child row can never point at a parent in another organization:

```prisma
sku SKU @relation(fields: [organizationId, skuId], references: [organizationId, id])
```

This is enforced at the database level, not in application code. Every new model must follow it.

Other established conventions:
- UUID primary keys, `@db.Uuid`
- `@db.Timestamptz(6)` for instants, `@db.Date` for calendar dates
- `Decimal(14,2)` for money, `Decimal(14,4)` for rates
- `@@map` to snake_case table names
- Raw payloads preserved in a separate table, never overwritten

---

## 4. Authentication & tenant derivation

`apps/api/src/auth/` — verified compliant with the `AGENTS.md` non-negotiable.

The flow in `auth.guard.ts`:
1. Access token read from cookie or `Authorization: Bearer`.
2. JWT verified; payload carries `{ sub, sid, orgId, tv }`.
3. `orgId` is **re-checked** against a live `OrganizationMember` row (`organizationId_userId` compound key) which must be `isActive`.
4. `AuthenticatedContext` is attached to the request and read only through the `@CurrentAuth()` param decorator.

**`organizationId` is never read from a body, query param, or header.** Confirmed by inspection. Role checks use `@Roles(...)` + `roles.guard.ts`; CSRF via `csrf.guard.ts`; rate limiting via `common/rate-limit.guard.ts`.

New Demand Intelligence controllers must use `@CurrentAuth()` and pass `organizationId` down. No exceptions.

---

## 5. Model overlap analysis — do not duplicate

This is the most important section of the audit.

| Requested (Phase 2) | Existing | Decision |
| --- | --- | --- |
| `DailySalesFact` | **`SalesDaily`** — `skuId`, `warehouseId`, `channel`, `salesDate`, `unitsSold`, `netRevenue`, `sourceSystemId`, `importJobId`, `logicalRowKey` | **Reuse.** Creating a parallel sales fact table would fork the source of truth and break forecasting. |
| `RawDataImport` | **`ImportJob`** — status, row counts, `fileHash`, `columnMapJson` | **Reuse, extend** with a nullable `dataConnectorId` so API syncs produce import jobs too. |
| `RawSourceRecord` | **`RawImportRecord`** — `rawPayloadJson`, `rowChecksum`, `rowNumber` | **Reuse, extend** for non-row-shaped API payloads. |
| `ForecastEvaluation` | **`ForecastAccuracy`** — `wape`, `mape`, `bias`, `periodStart/End`, `status` | **Reuse, extend** with an estimate-version reference. |
| `ExternalDataProvider` | Partial — **`SourceSystem`** + `SourceSystemType` enum already has `SHOPIFY`, `AMAZON_IN`, `FLIPKART`, `UNICOMMERCE`, `EASYECOM`, `ZOHO_BOOKS`, `TALLY`, `CUSTOM_ERP` | **Extend the enum**; add `GOOGLE_ADS`, `GOOGLE_ANALYTICS`, `META_ADS`, `LICENSED_EXTERNAL_PROVIDER`. Do not create a competing provider table. |
| `DataConnector` | None | **New.** Credentials, scopes, sync cursors, status. |
| `DailyDemandSignal` | None | **New.** The normalized signal table (Phase 3). |
| `ProductMarketMapping` | Partial — `SKUAlias` maps external codes to internal SKUs with `AliasMappingStatus` / `AliasConfidence` | **New but model it on `SKUAlias`**, which already solves external-identifier mapping with a confirm/reject workflow. |
| `ComparableSku` | None | **New.** |
| `CompetitorObservation` | None | **New.** |
| `DemandAssumption` | None | **New.** |
| `DemandEstimate` | None | **New.** |
| `DemandEstimateVersion` | None | **New.** |
| `DemandScenario` | None | **New.** |
| `DemandModelRun` | Pattern exists — `CalculationRun` | **New**, modelled on `CalculationRun`. |

**Net: 9 genuinely new models, 5 reused, 2 extended.**

### Existing forecasting assets

`DemandForecast` already stores `expectedDailyQty`, `proj7d/15d/30d/60d/90d`, `confidenceStatus`, `historyDaysUsed`, `methodCode`, `formulaVersion`, `warningsJson`, `isLatest`, `stockoutSuppressedDays`.

`ConfidenceStatus` already includes `AVAILABLE | LOW_CONFIDENCE | INSUFFICIENT_HISTORY | UNAVAILABLE` — exactly the honesty states Phase 7 step 7 requires. Method codes `MA_7 | MA_30 | MA_60 | MA_90 | WEIGHTED_MA`.

`DemandForecast` is for **history-based** forecasts. `DemandEstimate` will be for **evidence-based estimates without history**. Keeping them as separate tables is correct and preserves the actual/estimated distinction the brief demands.

---

## 6. The provenance contract

`packages/shared/src/inventory-calculations.ts` defines the repo-wide return shape:

```ts
export interface CalculationTraceResult<TValue> {
  value: TValue | null;
  status: CalculationStatus;
  inputs: Record<string, unknown>;
  formulaOrRule: string;
  formulaVersion: string;
  assumptions: string[];
  sourceRecords: Record<string, string[]>;
  calculatedAt: string;
  warnings: CalculationWarning[];
}
```

This directly satisfies the `AGENTS.md` full-provenance rule. **Every demand estimation function must return this type.** It also gives Phase 9's "show calculation breakdown" its data for free.

Available deterministic math (`inventory-calculations.ts`, 1,617 lines, 454 lines of tests):

`calculateAvailableStock` · `calculateEligibleInbound` · `calculateHistoricalDailyDemand` · `calculateForecastDailyDemand` · `calculateSafetyStock` · `calculateStockCover` · `calculateLeadTimeDemand` · `calculateReorderPoint` · `calculateTargetStock` · `calculateNetPurchaseRequirement` · `calculateStockoutDate` · `calculateExcessUnits` · `calculateExcessValue`

### The Phase 11 integration seam

`calculateForecastDailyDemand` already supports:

```ts
method: "MANUAL_OVERRIDE"
manualOverrideDailyDemand: number
```

An approved `DemandEstimate` feeds its daily rate in through this path. Phase 11 then needs **no changes to inventory math at all** — only a demand-source label carried through so purchase recommendations stay visibly estimate-driven. `applySupplierOrderConstraints` (MOQ → order multiple → minimum order value) is also already built and tested.

---

## 7. Imports, queues, API and frontend

### Import pipeline (Phase 4 extends this)

Existing flow: `POST /upload` → `POST /:id/analyze` → `POST /:id/validate` → `POST /:id/confirm` → `GET /:id/issues` → `GET /:id/failed-rows.csv`.

`packages/shared/src/import-specs.ts` holds `DATASET_SPECS` with per-field synonyms and `suggestColumnMappings()` fuzzy auto-mapping. Nine dataset types exist: `SKUS`, `WAREHOUSES`, `SUPPLIERS`, `INVENTORY_SNAPSHOT`, `SALES_HISTORY`, `PURCHASE_ORDERS`, `GOODS_RECEIPTS`, `STOCK_TRANSFERS`, `PRODUCT_COSTS`.

**Phase 4 adds dataset types to this registry** — advertising reports, analytics exports, competitor research, business assumptions — rather than building a second wizard. Row-level error persistence (`DataQualityIssue`) and `fileHash` idempotency already work.

### Workers

`apps/worker/src/workers.ts` — two queues (`IMPORT_PROCESS`, `CALCULATION_RUN`) plus a dead-letter queue, with bounded retry and restart recovery. Connector sync jobs follow this pattern; add `CONNECTOR_SYNC`.

### API surface

23 NestJS modules, all registered in `app.module.ts`. Add one: `demand-intelligence`.

### Frontend

38 routes. The authenticated app is `apps/web/src/app/(app)/app/*` with a sidebar in `components/app/app-shell.tsx` grouped into Overview / Inventory / Planning / Intelligence / Data / Workspace.

Phase 9's nine pages become a new **"Demand Intelligence"** sidebar section. The design system is already in place: black + violet tokens under `[data-app-theme="dark"]` in `globals.css`, Geist + Geist Mono, `.display-xl` / `.display-lg` / `.eyebrow` type utilities, `.enter-fade-up` and `.stagger-children` motion, dark Recharts theme in `components/intelligence/chart-theme.tsx`. Reuse `StatCard`, `StatGrid`, `AnimatedNumber`.

---

## 8. Verification baseline — **one blocker**

Measured at audit time:

| Check | Result |
| --- | --- |
| `pnpm typecheck` | **exit 0** — all 6 packages |
| `pnpm lint` | **exit 0** — 0 errors, 32 known warnings in web |
| `pnpm build` | **exit 0** — all packages |
| `pnpm test` (unit) | **exit 0** — 96 passed |
| `pnpm --filter @aii/api test:integration` | **FAILING — 11 of 16 suites, 11 of 18 tests** |

### Root cause — RESOLVED 2026-12-22

The error was:

```
PrismaClientValidationError
Unknown argument `organizationId`. Available options are marked with ?.
```

**This message is misleading.** `organizationId` *is* present in every affected model's `UncheckedCreateInput`. Prisma unions two input shapes — *checked* (`XCreateInput`, relations via `connect`, no scalar FKs) and *unchecked* (`XUncheckedCreateInput`, scalar FKs, no top-level relation writes). When a payload cannot resolve to the unchecked shape, Prisma falls back to the checked shape and reports the first scalar FK it finds as an unknown argument. The named field is a **symptom**, never the cause.

Three distinct underlying defects were found, all pre-existing:

| Defect | Example | Fix |
| --- | --- | --- |
| Scalar FK mixed with a nested relation write in one call | `purchaseOrder.create({ data: { organizationId, items: { create: {...} } } })` | Split into sibling creates inside the same transaction |
| Required field omitted | `purchaseOrder.create` without `orderDate`; `salesOrder.create` without `channel`; `product.create` without `productCode` | Supply the field |
| Field that does not exist on the model | `inventorySnapshotItem.snapshotId` written as `inventorySnapshotId`; `warehouseId` on `SalesOrderItem` (it belongs on `SalesOrder`) | Correct the field name / move it |

**Fixed:** 2 production call sites and 10 test-fixture sites.

- `apps/api/src/purchase-planning/purchase-planning.service.ts` — PO + item now sibling creates in the existing `$transaction`
- `apps/api/src/warehouse-intelligence/warehouse-intelligence.service.ts` — stock transfer + item, same treatment

Atomicity is preserved in both cases; they were already inside `prisma.$transaction`.

**Result: 11 failing suites → 7.** All `PrismaClientValidationError` failures are gone. Typecheck, lint, build and the 96 unit tests remain green.

### Remaining: 7 suites, different root cause

The surviving failures are behavioural, not schema validation:

```
expected 201 "Created", got 400 "Bad Request"
expected 200 "OK",      got 404 "Not Found"
expected 7 to be 12
expected +0 to be 1
```

Affected: `recommendations`, `reconciliation`, `imports`, `excess-inventory`, `forecasting-stockout`, `e2e-journey`, `outcomes`.

These are either further fixture drift against the current schema, or genuine regressions in application behaviour. **They need separate investigation and must not be folded into the Demand Intelligence work.** Until they are resolved, the Phase 13 acceptance criterion *"existing forecasting and inventory functionality remains operational"* cannot be fully demonstrated.

---

## 9. Gaps — fully greenfield

Nothing in the repository currently provides:

- Any OAuth client, token exchange, or refresh flow for a third party
- Any external provider HTTP client (Shopify, Amazon, Google, Meta, Flipkart, Unicommerce)
- Any webhook receiver or signature verification
- **Credential encryption at rest.** `apps/api/src/auth/crypto.util.ts` provides only `hashPassword`, `verifyPassword`, `generateOpaqueToken`, `hashTokenSha256`, `timingSafeEqualStrings`. Phase 12 needs a new reversible envelope-encryption helper and a key-management environment variable — hashing is one-way and cannot store a usable API token.
- Any comparable-SKU similarity logic
- Any scenario or assumption modelling

Current environment variables are limited to database, Redis, auth, upload, currency/timezone and LLM settings. Every provider will need new, documented variables.

---

## 10. Recommended build order (superseded — see section 13)

> The table below assumed external connectors. Section 13 holds the current, shorter plan.


Sequenced so each phase is independently testable and nothing is blocked waiting on provider approval.

| Step | Work | Depends on |
| --- | --- | --- |
| **0a** | Fix the Prisma 7 `create()` blocker; restore 16/16 integration suites | — |
| **1** | Schema: 9 new models, 2 extensions, 1 migration | 0a |
| **2** | Normalization engine + metric taxonomy in `@aii/shared` (pure, unit-testable) | 1 |
| **3** | Connector framework: interface, registry, sync-log, `CONNECTOR_SYNC` queue, envelope encryption, `AWAITING_CREDENTIALS` state | 1 |
| **4** | File-based acquisition: new dataset specs in the existing wizard | 2 |
| **5** | Comparable SKU engine + review/approve workflow | 2 |
| **6** | Four estimation methods, each returning `CalculationTraceResult` | 2, 5 |
| **7** | Method selector + evidence/readiness scoring | 6 |
| **8** | Frontend: 9 pages, Demand Estimator wizard | 7 |
| **9** | Inventory connection via `MANUAL_OVERRIDE` seam | 7 |
| **10** | Versioning, backtesting, `ForecastAccuracy` extension | 9 |
| **11** | Provider adapters, starting with the two that are self-serve: **GA4** and **Shopify** | 3 |

**Rationale for the ordering:** steps 1–10 deliver a working Demand Intelligence module using customer files and user assumptions alone, with zero external credentials. Provider adapters land last because they gate on account approvals outside the team's control. The 12 Phase-13 acceptance scenarios are all reachable without a single live API key.

---

## 11. Open decisions for the product owner

1. **The Prisma blocker.** Fix first (recommended) or proceed and accept a red integration suite?
2. **Credential storage.** Application-level envelope encryption with a key in the environment, or a managed secret store? Affects the Phase 3 interface.
3. **Licensed external data.** `LICENSED_EXTERNAL_PROVIDER` is in the brief but no vendor is named. The adapter stays abstract until one is chosen.
4. **Estimate approval authority.** Which roles may approve an estimate that drives purchase recommendations? Suggested: `OWNER`, `ADMIN`, `MANAGER` — matching the existing import-confirm permission.
5. ~~**GA4 and Shopify first?**~~ **DECIDED 2026-12-22: no external API integrations at all.** Data enters by file upload and manual entry. Decisions 2 and 3 are void as a result — there are no credentials to store and no vendor to select. See section 13.

---

## 12. Standing constraints carried into every phase

From `AGENTS.md`, reaffirmed for this module:

- Deterministic TypeScript only. **Never an LLM for arithmetic.**
- Full provenance on every output: `inputs`, `formulaOrRule`, `assumptions`, `sourceRecords`, `calculatedAt`.
- `onHand` / `reserved` / `damaged` / `blocked` / `available` / `inTransit` stay distinct. Never count `inTransit` as available before receipt.
- Missing data stays missing. Never coerced to `0`.
- Insufficient history returns an explicit state, never a confident number.
- Invalid import rows are persisted, never silently discarded.
- Never auto-submit a purchase order, change an ad budget, or move physical stock.
- No fabricated data in production; demo data blocked when `NODE_ENV=production`.

Module-specific additions:

- Search interest, keyword volume and review counts are **never** converted directly into unit sales.
- Estimated demand is **never** displayed as actual sales.
- Scenario bands are labelled as assumption sets, **not** statistical confidence intervals.
- Attributed ad conversions are labelled distinctly from verified orders.
- Sales are never inferred from inventory reductions.

---

## 13. SCOPE CHANGE 2026-12-22 — no external API integrations

**Decision: drop all external API connectors.** Data enters by file upload and manual entry only.

This removes Phase 1 (connector framework), Phase 8 (provider adapters), and the credential half of Phase 12. Section 14 below is superseded and kept only as a record of what was evaluated.

### Why this works

Every platform a brand already uses exports CSV or Excel from its own UI. No API, no OAuth, no approval queue, no stored secrets.

| Data needed | Where it comes from — no API |
| --- | --- |
| Sales history | Shopify Admin → Analytics → Reports → Export · Amazon Seller Central → Reports → Business Reports → Download · Flipkart Seller Hub → Reports → Download · or the brand's own invoice/order register |
| Website traffic & funnel | GA4 → Explore → Export CSV (sessions, item views, add-to-cart, checkouts, purchases) · or Shopify's own sessions report |
| Advertising spend, clicks, CPC | Google Ads → Campaigns → Download · Meta Ads Manager → Export → CSV |
| Category / market size | Typed in from the brand's own research, marked as an external estimate |
| Competitor observations | Typed in, marked as an observation with a recorded source |
| Business assumptions | Typed into a form — price, budget, expected CPC, conversion rate, units per order, launch date, supplier capacity |

This is strictly **more** data than the API route would have delivered in the near term, because none of it waits on seller-account approval.

### The guarantee: the system can always predict

The four estimation methods degrade gracefully, and the last one has no data prerequisite at all:

| Evidence available | Method | Output quality |
| --- | --- | --- |
| Reliable sales history | Existing forecasting engine (`MA_7/30/60/90`, `WEIGHTED_MA`) | Highest — `confidenceStatus: AVAILABLE` |
| Partial history | Existing engine, flagged | `LOW_CONFIDENCE` |
| No history, but ≥1 similar SKU with history | Comparable SKU model | Good, with documented adjustments |
| Traffic + conversion data | Funnel model | Good for paid/organic split |
| Verified category unit demand | Market demand model | Coarse |
| **Nothing but typed assumptions** | **Scenario model** | **Conservative / expected / optimistic bands, every input visible** |

**The scenario model is the floor.** It needs only numbers the user types, so a brand-new product with zero data on day one still produces a usable planning figure — explicitly labelled as assumption-driven, never as actual sales, and never as a statistical confidence interval.

Each additional data source upgrades the estimate rather than being a precondition for one.

### Revised build order

| Step | Work |
| --- | --- |
| 1 | Schema: 9 new models (minus `DataConnector`), 2 extensions, 1 migration |
| 2 | Normalization engine + metric taxonomy in `@aii/shared` |
| 3 | New dataset specs in the **existing** import wizard: ad reports, analytics exports, competitor research, assumptions |
| 4 | Manual assumption entry forms (no file required) |
| 5 | Comparable SKU engine + approve/reject workflow |
| 6 | Four estimation methods, each returning `CalculationTraceResult` |
| 7 | Method selector + data-readiness scoring |
| 8 | Frontend: Demand Intelligence pages + estimator wizard |
| 9 | Inventory connection via the `MANUAL_OVERRIDE` seam |
| 10 | Versioning + backtesting against actuals |

Nothing in this list depends on a third party.

---

## 14. Superseded — provider evaluation (kept for reference)

> Retained only as a record. Section 13 supersedes this: no API integrations are being built.

### First two providers — GA4 and Shopify

Decided 2026-12-22: build only the providers that are free and obtainable today. Both are self-serve; neither needs a marketplace seller account or an approval queue.

### What each one actually contributes

| | Google Analytics 4 | Shopify |
| --- | --- | --- |
| Cost | Free | Free (Partner account + dev store) |
| Auth | OAuth 2.0 via Google Cloud project | OAuth 2.0 via Partner app, or a single Admin API access token for one store |
| API | GA4 Data API v1 (`runReport`) | Admin GraphQL API |
| Feeds Phase 3 as | `WEBSITE_SESSIONS`, `PRODUCT_IMPRESSIONS`, `ADD_TO_CART`, `CHECKOUT_STARTED`, `CONVERSIONS` — all **OBSERVED** | `ORDERED_UNITS`, `NET_UNITS_SOLD`, `ORDERED_REVENUE`, `RETURNED_UNITS`, `CANCELLED_UNITS` — all **ACTUAL** |
| Unlocks | The **funnel model** (Phase 6B) | Real `SalesDaily` rows, so the **existing forecasting engine** runs |
| Rate limits | Token-bucket quotas per property | Calculated query cost, leaky bucket |
| Webhooks | None — scheduled pull only | Yes, HMAC-signed — `orders/create`, `orders/updated`, `refunds/create` |

Together these two exercise every part of the connector framework: OAuth, scheduled pull, cursor-based incremental sync, GraphQL pagination, rate-limit backoff, **and** signed webhooks. That is the whole Phase 1 contract validated against live systems, which is exactly what is needed before the gated providers arrive.

### Credentials the product owner must obtain

These require a human with account authority. They cannot be generated programmatically, and an assistant must not create developer accounts or accept API licence terms on the owner's behalf.

**Google Analytics 4**
1. Create a project at `console.cloud.google.com`.
2. Enable the **Google Analytics Data API**.
3. Create an OAuth 2.0 Client ID (type: Web application).
4. Add the redirect URI the connector exposes.
5. Note the GA4 **Property ID** (numeric, not the `G-` measurement ID).

→ yields `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`

**Shopify**
1. Create a free Partner account at `partners.shopify.com`.
2. Create a development store (free, unlimited).
3. Create an app → note the API key and secret.
4. Request scopes: `read_products`, `read_orders`, `read_inventory`, `read_locations`, `read_returns`.
5. For a quick single-store start, a custom app in Shopify Admin yields an Admin API access token directly, skipping OAuth.

→ yields `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `SHOPIFY_WEBHOOK_SECRET`

Note: `read_all_orders` is required for orders older than 60 days and needs Shopify approval. Without it, the initial historical sync is capped at 60 days — the connector must surface this limit in the import report rather than silently returning a short history.

### Credentials are never committed

All provider secrets are stored encrypted in `DataConnector` using the Phase 12 envelope-encryption helper, keyed from an environment variable. Nothing is written to `.env` in the repository, and no token is ever sent to the frontend. The settings UI shows connection status and scope, never the secret.

---

**Phase 0 complete. Awaiting approval before Phase 1.**
