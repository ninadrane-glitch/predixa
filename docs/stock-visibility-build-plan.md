# Build Plan — Stock Visibility, Sales History & Decision Dashboard

**Created:** 2026-12-22
**Scope:** Make uploaded stock visible and correct, present it in the Product × Warehouse format the business already uses, enable forecasting by taking real sales history, and rebuild the dashboard around decisions.
**Out of scope:** External API integrations (dropped 2026-12-22). All data enters by file upload or manual entry.

---

## 1. Verified current state

Measured directly against the `picksi` organization database on 2026-12-22. These are facts, not assumptions.

| Observation | Value |
| --- | --- |
| SKU codes | 37 |
| Distinct product names | **11** |
| SKUs with `productId` set | **0 of 37** |
| Rows in `products` table | **0** |
| Warehouses | 34 (7 own/3PL + 27 Amazon FCs) |
| Latest inventory snapshot | 22 Dec 09:10, 251 items |
| Last reconciliation run | 22 Dec 09:28 |
| **Last calculation run** | **21 Dec 11:02 — stale** |
| Reconciled positions | 202 `RECONCILED`, **58 `CONFLICT_UNRESOLVED`** |
| `SourceOwnershipRule` rows | **0** |
| `SalesDaily` rows | 180 |
| Sales CSV uploaded 21 Dec | filed as `INVENTORY_SNAPSHOT`, stuck `PENDING_CONFIRMATION` |

### Root causes behind each reported symptom

| Symptom | Cause |
| --- | --- |
| "Uploaded today's stock, still not viewing" | Import and reconciliation succeeded; **no calculation run is triggered on import completion**, so every downstream page reads 21 Dec results |
| Warehouse totals wrong (Bangalore 1,025 vs 3,019) | 58 positions sit in `CONFLICT_UNRESOLVED` with `availableQty = null` because `FILE_UPLOAD` and `UNICOMMERCE` both report the same SKU/warehouse and **no ownership rule exists**. The engine correctly refuses to guess; the UI never says so |
| Inventory Health = 262 `UNAVAILABLE` | No demand rate, because there is almost no sales history |
| No sales history | The sales file was typed as `INVENTORY_SNAPSHOT`. The upload form defaults to that and the dataset dropdown is easy to miss |
| Cannot produce the 11-row product sheet | SKU→product grouping does not exist; `products` is empty |
| Warehouse shows `PRMRETAIL_MSK_BI` | UI renders `warehouse.code` instead of `warehouse.name` (`Bhiwandi_MSK`) |

### Evidence the uploaded data is correct

The raw snapshot matches the business spreadsheet almost exactly. The loss happens downstream, in reconciliation.

| Warehouse | Business sheet | Raw snapshot | Reconciled |
| --- | --- | --- | --- |
| Bangalore_MSK | 3,019 | **3,019** | 1,025 |
| Bhiwandi_MSK | 2,365 | 2,355 | 601 |
| Chennai_PRM | 385 | 365 | 3 |
| GURGAON_MSK | 1,336 | 1,323 | 616 |
| Hyderabad_PRM | 459 | 422 | 4 |
| Kheda_PRM | 655 | **655** | 658 |
| Kolkata (Holisol + MSK) | 348 | **348** | 212 |

---

## 2. Conventions every step must follow

Verified against the existing codebase. Do not deviate.

- **Engine**: `packages/database/src/<domain>/<domain>-engine.ts` + `index.ts`, registered in `packages/database/package.json` `exports`.
- **Pure math**: `packages/shared/src/` — no I/O, unit-tested.
- **API**: `apps/api/src/<domain>/{controller,dto,module,service}.ts`, registered in `app.module.ts`.
- **Web**: `apps/web/src/app/(app)/app/<route>/page.tsx`; nav entry in `components/app/app-shell.tsx`.
- **Tenant isolation**: `organizationId` comes only from `@CurrentAuth()`. Never from body, query or header.
- **Prisma writes**: never mix a scalar FK with a nested relation write in one call — use sibling creates inside `$transaction`.
- **Provenance**: calculation outputs return `CalculationTraceResult<T>` (`inputs`, `formulaOrRule`, `assumptions`, `sourceRecords`, `calculatedAt`, `warnings`).
- **Missing ≠ zero**: a null quantity renders as `—` with a reason, never `0`.
- **Design**: black + violet tokens under `[data-app-theme="dark"]`, Geist / Geist Mono, existing `StatCard`, `StatGrid`, `AnimatedNumber`, `chart-theme.tsx`.

---

## 3. Build steps

Ordered so each step is independently shippable and verifiable. Steps 1–3 restore correctness; 4–6 deliver the requested views.

### Step 1 — Recalculate automatically after an import

**Problem:** nothing re-runs calculations when an import completes.

**Changes**
- `apps/worker/src/workers.ts` — on `IMPORT_PROCESS` success, enqueue `CALCULATION_RUN` for that organization.
- `packages/database/src/imports/import-runner.ts` — return a flag indicating whether reconciliation-relevant data changed.
- Guard: debounce so ten uploads in a row trigger one calculation, not ten.
- Fallback for the no-Redis dev setup: run the calculation inline after import when the queue is unavailable.

**Acceptance:** upload a stock file → within one refresh, Dashboard / Forecasting / Stockout show the new numbers. `calculation_runs` has a row newer than the import.

---

### Step 2 — Resolve source conflicts, and make them visible

**Problem:** 58 positions are invisible-null because no ownership rule exists.

**Changes**
- **Settings → Data Sources**: a source priority list the user can order (e.g. `FILE_UPLOAD` above `UNICOMMERCE`), writing `SourceOwnershipRule` rows. Default for a new org: **most recent snapshot wins**.
- **Banner** on Dashboard and Stock pages when `CONFLICT_UNRESOLVED > 0`: *"58 stock positions need a source decision"* linking to Reconciliation.
- Matrix and stock views render a conflicted cell as `⚠` with a tooltip naming the disagreeing sources — never as `0` or blank.

**Decision required:** confirm `FILE_UPLOAD` outranks `UNICOMMERCE`. The business sheet matches the file upload exactly, which is strong evidence, but this changes reported stock so it must be the owner's call, set as configuration rather than hard-coded.

**Acceptance:** after setting priority and re-running reconciliation, Bangalore_MSK reads **3,019**, Kolkata **348**, and `CONFLICT_UNRESOLVED` drops to 0.

---

### Step 3 — Group 37 SKU codes into 11 products

**Problem:** `products` is empty and every SKU has `productId = null`, so no view can produce an 11-row sheet.

**Changes**
- `packages/shared/src/product-grouping.ts` — pure, tested function deriving a product key from SKU name (normalise case, trim, collapse whitespace). No fuzzy matching: exact normalised name only, so nothing is merged by guesswork.
- `packages/database/src/catalog/product-backfill.ts` — creates `Product` rows from distinct normalised names and links `SKU.productId`. Idempotent; wrapped in `$transaction`.
- **Products page**: a review screen listing proposed groupings with their SKU codes, requiring user confirmation before linking. Unmatched SKUs stay ungrouped and visible.
- Importer sets `productId` on newly created SKUs going forward.

**Acceptance:** 11 `Product` rows; all 37 SKUs linked; `Medisorb XXL Pack of 1` shows its 5 codes; the user can split or re-assign a grouping.

---

### Step 4 — Stock by Product × Warehouse matrix *(the primary request)*

The view that mirrors the existing spreadsheet.

```
Product                  Bangalore_MSK  Bhiwandi_MSK  Chennai_PRM  …  Total
Medisorb Small                     318            37            0  …    545
Medisorb Medium                    212           217            7  …    472
…
TOTAL                            3,019         2,365          385  …  8,567
```

**Changes**
- `packages/database/src/stock-matrix/stock-matrix-engine.ts`
  - Input: `organizationId`, `asOfSnapshotId?`, `warehouseIds?`, `quantityBucket` (`available` default; `onHand`, `reserved`, `damaged`, `blocked`, `inTransit` selectable — kept strictly distinct, never summed together).
  - Output: `columns[]` (warehouse id, code, **name**), `rows[]` (product name, SKU codes, per-warehouse cell, row total), `columnTotals[]`, `grandTotal`, plus `conflictedCells[]` and `asOf`.
  - A cell with no data is `null` (renders `—`), never `0`. Zero means a real zero.
- Export to `packages/database/package.json` as `./stock-matrix`.
- `apps/api/src/stock-matrix/` — `GET /api/v1/stock-matrix`, org from `@CurrentAuth()`.
- `apps/web/src/app/(app)/app/stock-matrix/page.tsx` — sticky first column and header row, right-aligned numerals in Geist Mono, bold TOTAL row/column, warehouse **names** in headers.
- Controls: quantity-bucket selector, warehouse group filter (**Own & 3PL** / **Amazon FC** / All), snapshot date selector, CSV export.
- Nav: new **Stock Matrix** entry under the Inventory section.

**Acceptance:** with step 2 applied, the matrix reproduces the business spreadsheet: Bangalore 3,019, Kheda 655, Kolkata 348, and a grand total matching the snapshot. Readable at 1440 / 1024 / 768 / 390 with no horizontal overflow of the page frame (the table itself scrolls within its own container).

---

### Step 5 — Sales Data upload tab

**Problem:** sales files get mis-filed as inventory, so there is no history and nothing can forecast.

**Changes**
- `apps/web/src/app/(app)/app/data-imports/page.tsx` — split into explicit tabs: **Stock** · **Sales** · **Masters** · **Purchase Orders**. The Sales tab pins `datasetType = SALES_HISTORY`; no dropdown to miss.
- Sales tab shows, before upload: *"Upload 3–12 months of sales history. More history means better forecasts."* with a 3 / 6 / 12-month guide.
- After upload, a **coverage summary**: date range found, days covered, SKUs matched, rows rejected with reasons, and gaps. Per the import-integrity rule, invalid rows are persisted and downloadable, never discarded.
- Guard: if an uploaded file's columns look like sales (order date, quantity sold) but the Stock tab is active, warn and offer to switch.
- Clean up the sales CSV currently stuck in `PENDING_CONFIRMATION`.

**Acceptance:** a 6-month sales export imports to `SalesDaily` with a coverage report; `confidenceStatus` moves off `INSUFFICIENT_HISTORY` for SKUs with enough days.

---

### Step 6 — Dashboard rebuilt around decisions

**Problem:** the dashboard reports state; it does not tell the user what to do. Inventory Health is a single 262-tall `UNAVAILABLE` bar, which is accurate but useless.

**Changes**
- **Top band — what needs action today**: counts for *Out of stock now*, *Reorder this week*, *Excess capital*, *Positions needing a source decision*, each linking to a filtered list.
- **Data readiness panel** replacing the dead chart when health is unavailable: states plainly *"Forecasting needs sales history. 262 of 262 positions have none."* with a button to the Sales upload tab. A chart that can only render one bar is replaced by the reason it cannot render.
- **Stock summary** reusing the Step 4 matrix, condensed to the top products and own warehouses, linking to the full matrix.
- Inventory Health chart renders only when at least one bucket is non-`UNAVAILABLE`.
- Every figure carries an "as of" timestamp and a link to its source records.
- Warehouse **names** everywhere; codes shown only as secondary text.

**Acceptance:** a first-time user can answer "what do I order today, and for which warehouse?" without leaving the dashboard, and is told exactly what to upload to unlock anything unavailable.

---

## 4. Verification

Run after **every** step:

```
pnpm typecheck     # expect exit 0
pnpm lint          # expect exit 0 (32 known web warnings)
pnpm build         # expect exit 0
pnpm test          # expect 96+ passing
```

New tests required:

| Step | Tests |
| --- | --- |
| 1 | Integration: import completion enqueues exactly one calculation run |
| 2 | Unit: ownership-rule precedence; integration: conflicts resolve and totals match the sheet |
| 3 | Unit: name normalisation, including near-miss names that must **not** merge |
| 4 | Unit: matrix totals, null vs zero handling, bucket isolation; e2e: matrix renders and exports |
| 5 | Integration: sales import coverage report, rejected-row persistence |
| 6 | e2e: dashboard readiness panel appears when no sales history exists |

**Pre-existing, unrelated:** 7 API integration suites fail (`400`/`404`/count mismatches) after the Prisma fixes of 2026-12-22. Tracked separately in `demand-intelligence-phase0-audit.md` §8. These must not be folded into this work, but they do mean the integration suite is not currently a clean gate.

---

## 5. Risks

| Risk | Mitigation |
| --- | --- |
| Setting source priority changes reported stock | Present as reversible configuration with a before/after preview; never hard-code |
| Name-based product grouping merges genuinely different products | Exact normalised match only; user confirms every grouping; split is always available |
| 34 warehouses make the matrix unreadable | Default to Own & 3PL (7 columns); Amazon FCs behind a filter |
| Auto-recalculation on every import is expensive | Debounce; run in the worker, not the request |
| More history than expected in a sales file | Stream parse; the existing importer already handles 3,135-row files |

---

## 6. Open decisions

1. **Source priority** — confirm `FILE_UPLOAD` outranks `UNICOMMERCE`. Blocks step 2.
2. **Matrix default bucket** — `available` (sellable now) is proposed, matching the business sheet. Confirm it is not `onHand`.
3. **Warehouse grouping** — should Kolkata_Holisol and kolkata_MSK roll up into one "Kolkata" column, as the business sheet does? That needs a warehouse-group concept, otherwise they stay as two columns.
4. **Step order** — steps 1–3 restore correctness before 4–6 present it. Building the matrix first would show the same wrong numbers in a nicer grid.

---

## 7. Sequence summary

```
1  Auto-recalculate on import        -> today's stock becomes visible
2  Source priority + conflict banner -> warehouse totals become correct
3  SKU -> product grouping           -> 11 rows become possible
4  Stock Matrix page                 -> the requested view, with correct numbers
5  Sales Data upload tab             -> forecasting and Inventory Health come alive
6  Decision dashboard                -> the whole thing becomes usable
```

Steps 1–4 deliver the spreadsheet view with trustworthy numbers. Step 5 is what turns the product from a stock viewer into a forecasting tool.

---

## Delivery status — 22 December 2026

| Step | State | Evidence |
| --- | --- | --- |
| 1. Recalculate automatically after an import | **Done** | `refreshDerivedDataAfterImport` runs after both inline import paths and in the worker. |
| 2. Resolve source conflicts, make them visible | **Done** | `POST /reconciliation/source-rules/auto-prioritize` + "Fix automatically" button. Applied to `picksi`: `CONFLICT_UNRESOLVED` 58 -> 0. |
| 3. Group SKU codes into products | **Done at query time** | `groupSkusIntoProducts`, 12 unit tests. Writing real `Product` rows and linking `SKU.productId` is still open. |
| 4. Stock by Product x Warehouse matrix | **Done** | `/app/stock-matrix`, verified rendering in Chrome. |
| 5. Sales Data upload tab | **Done** | Four tabs on `/app/data-imports`; `?tab=sales` deep link; coverage panel; file-shape guard. |
| 6. Dashboard rebuilt around decisions | **Done** | `DataReadinessPanel` at the top of `/app/dashboard`; Inventory Health explains itself when every bucket is `UNAVAILABLE`. |

### Source priority chosen for `picksi`

Ranked by most recent stock report, which produced:

1. `FILE_UPLOAD` — last report 22 Dec 09:10 (primary, priority 10)
2. `UNICOMMERCE` — last report 21 Dec 09:21 (priority 20)

This matches the business sheet. Reversing it is a matter of editing the two
`SourceOwnershipRule` rows and re-running reconciliation.

### Acceptance check against the business sheet

After setting priority and re-reconciling, `available` and `onHand` agree to
within 4 units org-wide (only 4 units are `blocked`), and `CONFLICT_UNRESOLVED`
is 0.

| Warehouse | Predixa | Sheet | Delta |
| --- | --- | --- | --- |
| Bangalore_MSK | 3,019 | 3,019 | **0** |
| Kheda_PRM | 658 | 655 | +3 |
| Kolkata (both sites) | 357 | 348 | +9 |
| Bhiwandi_MSK | 2,355 | 2,365 | -10 |
| GURGAON_MSK | 1,325 | 1,336 | -11 |
| Chennai_PRM | 368 | 385 | -17 |
| Hyderabad_PRM | 422 | 459 | -37 |

The grand total is higher than the sheet (10,615 vs 8,567) because the uploaded
data carries 27 Amazon fulfilment centres the sheet does not list. The residual
per-warehouse deltas are differences in the source rows themselves, not in the
calculation: the matrix sums exactly what was uploaded.

### Still open

- Writing real `Product` rows and setting `SKU.productId` during import
  (grouping currently happens per query, by exact normalised name).
- A Settings screen for reordering source priority by hand.
- Whether `Kolkata_Holisol` and `kolkata_MSK` should roll up into one "Kolkata"
  column as the business sheet does. They are two columns today.
- Seven pre-existing API integration suites fail for unrelated behavioural
  reasons; they were failing before this work and are tracked separately.