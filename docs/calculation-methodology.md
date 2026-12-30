# Deterministic Calculation Methodology

All calculations run strictly in deterministic backend TypeScript (`packages/shared`, `apps/api`, `apps/worker`). **LLMs are never used for arithmetic or forecasting.**

## 1. Fundamental Integrity Guards

1. **Missing Data (`null`) Is Never `0`**:
   - Missing `unitCost` prevents monetary valuation (`financialImpactAmount = null`, `confidenceStatus = UNAVAILABLE`) rather than reporting `INR 0`.
   - Missing `leadTimeDays` prevents deterministic order-by-date calculations (`UNAVAILABLE` with explicit missing-input reason).
   - Missing `availableQty` and `onHandQty` prevents stockout calculation (`UNAVAILABLE`).
2. **Stock Bucket Separation & No Double Counting**:
   - Physical buckets (`onHand`, `reserved`, `damaged`, `blocked`, `available`, `inTransit`) are stored and reported separately.
   - If `availableQty` is not explicitly provided in an import, and `onHandQty` is provided, deterministic reconciliation computes:
     `availableQty = max(0, onHandQty - (reservedQty ?? 0) - (damagedQty ?? 0) - (blockedQty ?? 0))`
     while recording which sub-buckets were absent in `assumptions`.
   - If both `availableQty` and component buckets are supplied and diverge (`availableQty != onHand - reserved - damaged - blocked`), an explicit reconciliation warning is attached.
   - `inTransitQty` is **never** added to `availableQty` at the destination before receipt.
3. **Inbound PO Non-Double-Counting**:
   - Only `CONFIRMED` and `PARTIALLY_RECEIVED` PO lines contribute to open scheduled inbound supply:
     `openInboundQty = max(0, orderedQty - receivedQty - cancelledQty)`
   - `UNCONFIRMED`, `CANCELLED`, and `FULLY_RECEIVED` POs contribute `0` to confirmed inbound supply (`UNCONFIRMED` orders are surfaced separately under Inbound Risk).
   - Once a `GoodsReceipt` updates `receivedQty` (and warehouse `onHand`/`available`), `openInboundQty` decreases by the same quantity, preventing double counting.
   - If an inventory upload includes `inTransitQty` for a warehouse while open PO lines also target that warehouse, `inTransitQty` is surfaced as a separate bucket and never stacked blindly on top of `openInboundQty` for the same PO shipment.
4. **History Sufficiency Thresholds**:
   - Lookback window: trailing `30` days (primary velocity) and `90` days (slow-moving/excess context), anchored to the latest demand observation or evaluation timestamp in the org timezone (`Asia/Kolkata` by default).
   - Observed coverage days = distinct calendar days with sales coverage (requires `>= minHistoryDaysForForecast`, default `14` days).
   - `< 7` days of sales history -> `confidenceStatus = UNAVAILABLE`; no stockout days or reorder qty issued.
   - `7` to `minHistoryDaysForForecast - 1` days -> `confidenceStatus = INSUFFICIENT_HISTORY`; emits explicit warning rather than confident forecast.

---

## 2. Answering the 9 Business Questions

### Q1. How much stock do I have for each SKU at each warehouse?
- Returns latest `InventorySnapshot` per `(skuId, warehouseId)` showing all 6 distinct quantities: `onHandQty`, `reservedQty`, `damagedQty`, `blockedQty`, `availableQty`, and `inTransitQty`, plus `openConfirmedPoQty` separately.

### Q2. Which SKUs may stock out before replenishment arrives?
- Inputs: `availableQty`, `avgDailyDemand` (trailing 30-day units sold / active observation days), `effectiveLeadTimeDays` (`SupplierSkuTerm.leadTimeDays ?? Supplier.defaultLeadTimeDays`), `safetyStockDays`, and `CONFIRMED` / `PARTIALLY_RECEIVED` open POs ordered by `expectedDeliveryDate`.
- `daysOfCover = availableQty / avgDailyDemand` (when `avgDailyDemand > 0`).
- `projectedStockoutDate = asOfDate + floor(daysOfCover) days`.
- Risk triggers if `daysOfCover < effectiveLeadTimeDays + safetyStockDays` AND no confirmed inbound PO with sufficient `openInboundQty` arrives on or before `projectedStockoutDate`.

### Q3. Which warehouse needs stock?
- Evaluates each `(skuId, warehouseId)` using warehouse-scoped demand (`SalesRecord` where `warehouseId` is known; otherwise marks warehouse-level demand attribution as `UNAVAILABLE` unless explicit warehouse allocation exists):
  `targetStockQty = ceil(avgDailyDemand * (effectiveLeadTimeDays + safetyStockDays + reviewPeriodDays))`
  `netWarehouseDeficit = max(0, targetStockQty - availableQty - scheduledConfirmedInboundWithinHorizon)`
- Warehouses with `netWarehouseDeficit > 0` are flagged as needing stock.

### Q4. Can I transfer stock from another warehouse instead of buying more?
- Before recommending a purchase order, check sibling active warehouses in the **same organization** (`donorWarehouseId != targetWarehouseId`):
  `donorTargetQty = ceil(donorAvgDailyDemand * (donorSafetyStockDays + reviewPeriodDays + transferBufferDays))`
  `donorSurplusQty = max(0, donorAvailableQty - donorTargetQty)`
- If `donorSurplusQty > 0` and `netWarehouseDeficit > 0`:
  `recommendedTransferQty = min(donorSurplusQty, netWarehouseDeficit)`
- Transfers are strictly advisory; remaining uncovered deficit (`netWarehouseDeficit - recommendedTransferQty`) passes to purchasing evaluation.

### Q5. How much should I purchase, when and from which supplier?
- `uncoveredNeedQty = max(0, netNeedQty - recommendedTransferQty)`
- Supplier selection: active `SupplierSkuTerm` marked `isPrimary` (fallback: active supplier with shortest verified `leadTimeDays`, then highest `reliabilityScore`).
- Apply MOQ constraint when defined:
  `recommendedOrderQty = moqUnits != null && uncoveredNeedQty > 0 ? max(uncoveredNeedQty, moqUnits) : uncoveredNeedQty`
- `recommendedOrderByDate = projectedStockoutDate - effectiveLeadTimeDays` (clamped to today if already past due, flagged as `URGENT_OVERDUE`).
- `estimatedSpend = unitCost != null ? recommendedOrderQty * unitCost : null`.

### Q6. Which SKUs have excess or slow-moving inventory?
- **Slow-Moving**: Valid sales coverage exists over `slowMovingWindowDays` (default `60` days), `availableQty > 0`, and `unitsSoldInWindow == 0` (or `avgDailyDemand < slowMovingThreshold`, e.g. `< 0.1` units/day).
- **Excess Inventory**: `avgDailyDemand > 0` and `daysOfCover > excessCoverDaysThreshold` (default `90` days):
  `healthyMaxStockQty = ceil(avgDailyDemand * excessCoverDaysThreshold)`
  `excessQty = max(0, availableQty - healthyMaxStockQty)`

### Q7. How much money is tied up in excess inventory?
- Per SKU/warehouse:
  `tiedUpCapital = (unitCost != null) ? excessQty * unitCost : null`
- Organization total only sums rows with non-null `unitCost`, and explicitly reports the count/list of SKUs excluded due to missing `unitCost`.

### Q8. Which supplier or inbound order creates replenishment risk?
- Flags risk when any of these deterministic conditions hold:
  1. `UNCONFIRMED` PO within `leadTimeDays` of expected need.
  2. `CONFIRMED` / `PARTIALLY_RECEIVED` PO with `expectedDeliveryDate < today` (overdue) or missing `expectedDeliveryDate`.
  3. PO `expectedDeliveryDate > projectedStockoutDate` for a critical SKU.
  4. Supplier historical short-receipt rate (`sum(receivedQty) / sum(orderedQty)` on closed POs `< 0.90`) or late-delivery rate above threshold.

### Q9. Which inventory decisions should the business prioritise today?
- Deterministic composite score (`0..100`) ranked descending:
  - Stockout urgency (already stocked out or `daysOfCover <= leadTimeDays`): up to `50` pts
  - Financial exposure (`revenueAtRisk` or `tiedUpCapital` in org currency): up to `30` pts
  - Inbound/supplier risk multiplier or transfer opportunity bonus (cash saved by transferring instead of buying): up to `20` pts
- Priority bands: `CRITICAL` (`>= 80`), `HIGH` (`60..79`), `MEDIUM` (`35..59`), `LOW` (`1..34`), `INFO` (`0` / warning).

---

## 3. Mandatory Recommendation Provenance Contract

Every persisted and API-returned recommendation includes:
- `inputs`: exact JSON object of all quantities, dates, rates, and costs used.
- `formulaOrRule`: deterministic identifier and readable mathematical expression.
- `assumptions`: lookback window, safety days, MOQ rounding, missing fields, and currency/timezone.
- `sourceRecords`: references (`snapshotIds`, `poIds`, `importBatchIds`, `supplierTermId`) for auditability.
- `calculatedAt`: UTC ISO-8601 timestamp.

---

## 4. Multi-Source Reconciliation & Conflict Resolution (Stage 6)

1. **Alias Safety**:
   - External SKU and warehouse codes resolve strictly against `CONFIRMED` alias records (`SKUAlias`, `WarehouseAlias`). Name-similarity candidates (`NAME_CANDIDATE`) stay in `PENDING_CONFIRMATION` and are excluded from stock/sales resolution until an authorized operator confirms them.
2. **Source Ownership Normalization**:
   - `QuantityFieldMeaning` (`STANDARD_BUCKETS`, `AVAILABLE_ONLY`, `ON_HAND_ONLY`, `SELLABLE_PLUS_RESERVED`, `PHYSICAL_EXACT`) and inclusion toggles (`includesReservedQty`, `includesBlockedQty`, `includesDamagedQty`, `includesInTransitQty`) normalize buckets via `reconcileStockBuckets` without deducting already-excluded buckets twice or coercing missing values to `0`.
   - Date-only source reports adjust deterministically to UTC according to the rule's configured `snapshotTimezone` and `dateInterpretation` (`EXACT_TIMESTAMP`, `START_OF_DAY`, `END_OF_DAY`).
   - `MOVEMENT_DELTA` feeds adjust only chronologically after a baseline `FULL_SNAPSHOT`; movements without a baseline snapshot return `UNAVAILABLE`.
3. **No Auto-Sum & Conflict Holding**:
   - Active overlapping snapshots targeting the same `(skuId, warehouseId)` are only combined when **every** contributing source is explicitly configured as `SEPARATE_POOL`. Otherwise pools are never summed.
   - When sources disagree:
     - If a strict `SourceOwnershipRule` precedence winner exists (unique lowest numeric `priority` or `isPrimary` with `autoResolveConflicts: true`), the winner is recorded under `RULE_RESOLVED_CONFLICT` with all competing candidates preserved on `ReconciliationConflict`.
     - If priorities tie or auto-resolution is disabled, the position enters `CONFLICT_UNRESOLVED` (`availableQty = null`) until an authorized operator resolves it (`SELECT_SOURCE` or `MANUAL_OVERRIDE`) with a mandatory audit reason.

---

## 5. Central Calculation Engine Functions & Version Contract (Stage 7)

All 13 deterministic functions in `packages/shared/src/inventory-calculations.ts` carry `CALCULATION_ENGINE_VERSION = "2026.12.1"` and emit `CalculationTraceResult<T>`:
1. `calculateAvailableStock` — keeps all 6 buckets distinct, checks source exclusion semantics to prevent double subtraction, excludes `inTransitQty`, applies signed count corrections, flags `STALE` snapshots (`> staleAfterDays`), and refuses to guess on `CONFLICT_UNRESOLVED`.
2. `calculateEligibleInbound` — aggregates only `CONFIRMED` / `PARTIALLY_RECEIVED` PO lines (`max(0, ordered - received - cancelled)`) and `APPROVED` / `IN_TRANSIT` transfers, excluding lines marked already counted inside destination stock.
3. `calculateHistoricalDailyDemand` — nets `SalesDaily` minus non-excluded `SalesReturn` over lookback window (`30` days default); suppresses `< 7` days (`UNAVAILABLE`), warns `< minHistoryDays` (`INSUFFICIENT_HISTORY`), preserves verified `0` demand (`ZERO_DEMAND`), and warns/clamps when returns exceed sales (`NEGATIVE_NET_DEMAND`).
4. `calculateForecastDailyDemand` — typed input contract supporting `TRAILING_MEAN`, `WEIGHTED_RECENT_MEAN`, and `MANUAL_OVERRIDE`, never inventing a rate when historical demand is `UNAVAILABLE`.
5. `calculateSafetyStock` — implements MVP configurable `DAYS_OF_COVER` (`forecastDailyDemand * safetyStockDays`) while refusing to mimic unimplemented statistical models.
6. `calculateStockCover` — `availableStock / forecastDailyDemand`; returns `ZERO_DEMAND` (`coverDays: null`) instead of `Infinity` when forecast demand is `0`.
7. `calculateLeadTimeDemand` — `forecastDailyDemand * supplierLeadTimeDays`; returns `UNAVAILABLE` if lead time is missing.
8. `calculateReorderPoint` — `leadTimeDemand + safetyStock`.
9. `calculateTargetStock` — `forecastDailyDemand * (supplierLeadTimeDays + reviewPeriodDays) + safetyStock`.
10. `calculateNetPurchaseRequirement` — `max(0, targetStock - availableStock - eligibleInbound - otherApprovedIncomingSupply)`.
11. `calculateStockoutDate` — chronological consumption & inbound arrival simulation detecting partial stockout gaps prior to PO arrival.
12. `calculateExcessUnits` — `max(0, availableStock - targetStock)`.
13. `calculateExcessValue` — `excessUnits * verifiedUnitCost` (`SKU_UNIT_COST`, `SUPPLIER_PRIMARY_COST`, `SNAPSHOT_UNIT_COST`); returns `UNAVAILABLE` when verified cost is missing.

---

## 6. Demand Forecasting, WAPE Accuracy & Stockout Intelligence (Stage 8)

Implemented deterministically in `packages/shared/src/forecasting-stockout.ts` and persisted via `packages/database/src/forecasting/forecasting-engine.ts`:

1. **Demand Quality & Series Construction (`buildCleanDemandSeries`)**:
   - Excludes `CANCELLED` `SalesOrder` entries completely.
   - Deducts `SalesReturn` quantities separately so `grossUnitsSold`, `returnedUnits`, and `netUnitsSold = max(0, grossUnitsSold - returnedUnits)` remain transparent.
   - Flags `stockoutSuppressedDays` when a day has recorded `0` available stock overlapping zero/suppressed sales.
   - Never fills dates before the first recorded sales date with `0` (`PARTIAL_WINDOW_SPAN` warning prevents longer `MA_60`/`MA_90` windows from diluting recent velocity over unimported history).
   - Evaluates warehouse-level (`warehouseId`) demand strictly from warehouse-attributed sales; in multi-warehouse organizations where sales lack `warehouseId`, warehouse-level demand stays `UNAVAILABLE` (`WAREHOUSE_DEMAND_UNATTRIBUTED`).

2. **Transparent Moving Average Forecasts (`computeMovingAverageForecast`)**:
   - Supports `MA_7`, `MA_30`, `MA_60`, `MA_90`, and configurable `WEIGHTED_MA` (`ma7Weight * MA_7 + ma30Weight * MA_30 + ma60Weight * MA_60` where weights must be non-negative and sum strictly to `1.0 ± 0.001`).
   - Emits daily demand plus `7d`, `15d`, `30d`, `60d`, and `90d` projections, window bounds, confidence status (`AVAILABLE`, `LOW_CONFIDENCE`, `INSUFFICIENT_HISTORY`, `UNAVAILABLE`), and `CALCULATION_ENGINE_VERSION`.

3. **WAPE Holdout Backtesting (`calculateForecastWape`)**:
   - Uses historical train-vs-holdout windows (`sum(|actual - forecast|) / sum(|actual|) * 100`).
   - Returns `EXCLUDED_ZERO_DENOMINATOR` (`wapePct: null`) with an explicit explanation when `sum(|actual|) === 0`, or `INSUFFICIENT_DATA` when history cannot form aligned holdout windows.

4. **Simple Stock Cover vs Time-Phased Stockout Projection & Risk Labels (`evaluateTimePhasedStockout`)**:
   - Distinguishes **Simple Stock Cover** (`availableQty / forecastDailyDemand`) from a day-by-day **Time-Phased Projected Inventory Curve** (`projectedAvailableQty` applying daily demand and adding confirmed eligible PO/transfer receipts on `expectedDate`).
   - **Documented Risk Label Thresholds** (with org-configurable `stockoutHorizonDays` and `stockoutHighRiskBufferPct`):
     - **`CRITICAL`**: `availableQty <= 0` (with positive demand), OR `timePhasedStockoutDate <= feasibleReplenishmentDate` (`asOfDate + supplierLeadTimeDays`), i.e., a projected shortage occurs before a feasible replenishment can arrive.
     - **`HIGH`**: Not Critical, and `availableQty <= reorderPointQty * (1 + highRiskBufferPct / 100)` OR the pre-replenishment trough drops at/below `reorderPointQty`.
     - **`MEDIUM`**: Not Critical/High, and a projected depletion occurs within `planningHorizonDays`.
     - **`HEALTHY`**: Available stock and confirmed receipts sustain active demand across `planningHorizonDays` above the high-risk ROP buffer (or forecast demand is `0`).
     - **`UNAVAILABLE`**: Missing stock position, unavailable demand rate, unattributed multi-warehouse demand, or missing supplier lead time when stock > `0`.

5. **Hypothetical Scenario Simulator (`simulateHypotheticalScenario`)**:
   - Allows testing demand overrides/growth shocks, supplier lead-time shifts, safety stock days, planning horizons, and hypothetical inbound receipts.
   - Marked `isHypothetical: true` and computed strictly in memory without modifying `DemandForecast`, `StockoutRiskSnapshot`, `InventorySnapshot`, or `PurchaseOrder` tables.

---

## 7. Inter-Warehouse Transfer & Feasibility Engine (Stage 9)

Implemented deterministically in `packages/shared/src/warehouse-transfer.ts` and persisted via `packages/database/src/warehouse-intelligence/warehouse-engine.ts`:

1. **Source Transferable Surplus (`calculateTransferableSurplus`)**:
   - `transferableSurplus = floor(max(0, sourceAvailable - sourceSafetyStock - committedOutboundTransferQty - minTransferReserveUnits))`.
   - Enforces `isTransferOutAllowed` and preserves `sourceSafetyStock` (if source safety stock is `UNAVAILABLE` due to unattributed demand, automatic surplus is `0`).
   - Deducts open outbound `APPROVED` transfers and pre-snapshot `IN_TRANSIT` dispatches as `committedOutboundTransferQty`, without double-subtracting `reservedQty` already excluded from `availableQty`.
   - Guarantees `sourceAvailableAfter >= sourceSafetyStock` across single or multi-destination splits and edited recommendation quantities.

2. **Destination Requirement & Constraints (`calculateDestinationRequirement`, `evaluateTransferProposal`)**:
   - `destinationRequirement = ceil(max(0, destinationTargetStock - (destinationAvailable + destinationEligibleInbound)))`.
   - `initialTransferQty = min(transferableSurplus, destinationRequirement)`, rounded **down** (`floor(initial / packSize) * packSize`) when pack size > `1` so constraints never violate source safety stock, and suppressed if below `minTransferQty`.

3. **Transit Feasibility vs Immediate Stockout & Supplier Comparison**:
   - Compares `expectedArrivalDate = asOfDate + transitDays` against `destinationTimePhasedStockoutDate`:
     - **`LATE_FOR_SHORTAGE`**: `expectedArrivalDate > destinationTimePhasedStockoutDate` -> `isFeasibleForImmediateShortage = false` (explicitly marked infeasible for immediate shortage).
     - **`FEASIBLE_TIMELY`**: Arrival precedes stockout (or destination remains solvent through arrival).
     - **`TRANSIT_TIME_UNKNOWN`**: Lane `transitDays` not configured (never fabricated).
   - Compares transfer freight estimate (`fixedTransferCost + qty * transferCostPerUnit` only when configured) and transit days against primary active `SupplierSKU` lead time and unit cost when present.

---

## 8. Purchase Intelligence & Supplier Rules (Stage 10)

Implemented deterministically in `packages/shared/src/purchase-planning.ts` and persisted via `packages/database/src/purchase-planning/purchase-engine.ts`:

1. **Base Net Requirement**:
   - `baseNetRequirement = ceil(max(0, targetStock - availableStock - eligibleConfirmedPoInbound - approvedIncomingTransfersNotInStock))`.
   - Excludes `UNCONFIRMED`, `CANCELLED`, and `FULLY_RECEIVED` POs from inbound supply; subtracts `receivedQty` and `cancelledQty` from open lines to prevent double-counting.
2. **Upward Supplier Constraint Adjustments (`applySupplierOrderConstraints`)**:
   - Applied sequentially only when `baseNetRequirement > 0`:
     1. **MOQ**: `qty = max(qty, moqUnits)`
     2. **Order Multiple**: `qty = ceil(qty / orderMultiple) * orderMultiple`
     3. **Minimum Order Value (MOV)**: when verified `unitCost > 0` and `qty * unitCost < minOrderValue`, bumps to `ceil(minOrderValue / unitCost)` and re-aligns upward by `orderMultiple`. Missing unit cost records `MOV_UNVERIFIED_MISSING_COST` without fabricating price.
3. **Supplier Comparison & Observed Lead-Time History**:
   - Ranks active mapped suppliers deterministically without preferring unverified/missing lead times or costs over verified terms. Computes `actualAvgLeadTimeDays` from historical `PurchaseOrder.orderDate -> PurchaseOrderReceipt.receivedAt` and tracks overdue open PO counts.
4. **Receipt-Driven On-Hand Updates**:
   - Creating a PO draft, marking raised, recording supplier confirmation, or marking dispatched never increases on-hand stock. Only `PurchaseOrderReceipt` records with `acceptedQty > 0` append `InventoryMovement(RECEIPT)`.

---

## 9. Excess, Slow-Moving & Inventory Ageing (Stage 11)

Implemented deterministically in `packages/shared/src/excess-inventory.ts` and persisted via `packages/database/src/excess-inventory/excess-engine.ts`:

1. **Missing History vs Zero-Demand Separation**:
   - Positions without minimum observed sales coverage (or with unattributed multi-warehouse demand) stay classified as `MISSING_SALES_HISTORY` (`excessUnits = null`) rather than non-moving `0`-sale stock.
2. **Classification & Excess Math**:
   - `excessUnits = max(0, availableQty - targetStockQty)`.
   - `NON_MOVING`: verified coverage over `slowMovingWindowDays` with `unitsSoldInWindow == 0` and `forecastDailyDemand == 0`.
   - `SLOW_MOVING`: high stock cover (`> excessCoverDaysThreshold`) or very low positive velocity (`< 0.2/day` & cover `> 45d`).
   - `isDecliningDemand`: trailing 14-day rate dropped `<= -25%` vs prior window (`priorDailyDemand > 0`).
   - `ageBucket`: calculated strictly from `LAST_RECEIPT_AGE` or `LAST_MOVEMENT_AGE` (`0-30 days`, `31-60 days`, `61-90 days`, `90+ days`), or `UNKNOWN` if unrecorded.
3. **Verified Cost Basis & Honest Valuation**:
   - Supports `LATEST_SKU_COST`, `WEIGHTED_AVG_PO_COST`, `SUPPLIER_PRIMARY_COST`, and `SNAPSHOT_UNIT_COST` (`excessValueAmount = excessUnits * verifiedUnitCost`; `inventoryValue = selectedQtyBasis * verifiedUnitCost`). Missing cost preserves numeric `excessUnits` while keeping monetary values `null` (`Unavailable` + `MISSING_UNIT_COST`).

---

## 10. Central Recommendation Priority & Deduplication (Stage 12)

Implemented deterministically in `packages/shared/src/recommendations-engine.ts` and persisted via `packages/database/src/recommendations/recommendation-engine.ts`:

1. **Deterministic Priority Score (`0..100`) & Reason**:
   - Computed solely in backend TypeScript (`computeDeterministicPriority`), never via LLM:
     - **Urgency & Stockout Timing (`0..40`)**: `40` at 0d cover, `35` when stockout `<= leadTimeDays`, `24` within `planningHorizonDays`, `30` for urgent/overdue supplier risk, `28` for blocking data quality issues, `22` for verified non-moving excess, `4` for `MONITOR_NO_ACTION`.
     - **Replenishment Feasibility (`0..20`)**: `20` when timely feasible action exists, `6` when constrained/late, `0` for `MONITOR_NO_ACTION`.
     - **Verified Financial Exposure (`0..25`)**: `25` (`>= 100,000`), `20` (`>= 25,000`), `14` (`>= 5,000`), `8` (`> 0`), and strictly `0` when cost/price is unavailable.
     - **Demand Velocity Baseline (`0..15`)**: `15` (`>= 20/day`), `11` (`>= 5/day`), `7` (`> 0/day`), `3` baseline (`1` monitor).
   - Bands (`INFO` for `MONITOR_NO_ACTION`, `CRITICAL >= 80`, `HIGH >= 60`, `MEDIUM >= 35`, `LOW < 35`) and full breakdown string are stored in `Recommendation.priorityReason`.
2. **Duplicate Prevention & Evidence Versioning**:
   - Each finding builds a deterministic `issueKey` (`STOCKOUT:...`, `TRANSFER:...`, `PURCHASE:...`, `EXCESS:...`, `SUPPLIER_RISK:...`, `DQ:...`, `MONITOR:...`) and `computeEvidenceFingerprint`.
   - Unchanged active findings skip insert; changed findings bump `version`, append a new `RecommendationEvidence(version)` row, and record audit history; resolved open issues transition to `EXPIRED`.

---

## 11. Main Decision Dashboard Aggregations (Stage 13)

Implemented server-side in `packages/database/src/dashboard/dashboard-engine.ts`:

1. **Total Inventory Value & Excess Inventory Value**:
   - Summed over distinct `(skuId, warehouseId)` positions with verified unit costs only when at least **50%** of scoped positions have verified cost (`valuedPositions * 2 >= totalPositions`); otherwise returns `null` (`Unavailable`) while surfacing `missingCostInventoryPositionsCount` and `missingCostExcessCount`.
2. **Average Stock Cover (`DEMAND_WEIGHTED_COVER`)**:
   - `sum(availableQty where forecastDailyDemand > 0) / sum(forecastDailyDemand where forecastDailyDemand > 0)`. Missing-demand and zero-demand positions are excluded and reported explicitly in `stockCoverExcludedPositions` so infinite cover is never displayed.

---

## 12. Execution Tracking & Outcome Measurement Rules (Stage 14)

Implemented deterministically in `packages/shared/src/outcomes-math.ts` and persisted via `packages/database/src/outcomes/outcomes-engine.ts`:

1. **Strict Impact Separation (`ImpactMeasurementStage`)**:
   - `ESTIMATED_OPPORTUNITY`: Baseline exposure at recommendation proposal time only.
   - `APPROVED_ACTION`: Customer approved/edited quantity (original `originalRecommendedQty` never erased). Still zero realised impact.
   - `EXECUTED_ACTION`: Advisory PO raised/confirmed/dispatched or Transfer drafted/in-transit, prior to physical receipt. Still zero realised impact.
   - `REALISED_IMPACT`: Assigned **only after** verified physical receipt (`PurchaseOrderReceipt` accepted units or `StockTransfer` destination accepted units) when verified unit cost is present:
     - PO realised value = `min(receivedQty, approvedQty ?? suggestedQty ?? receivedQty) * baselineUnitCost`.
     - Transfer realised value = `acceptedDestinationQty * baselineUnitCost`.
   - `UNVERIFIED_IMPACT`: Cancelled, rejected, completed without receipt verification, zero accepted units with discrepancy, or physical receipts missing verified unit cost.
2. **Schedule Delay & Physical Inventory Movements**:
   - `delayDays = round((actualDate - expectedDate) / 86_400_000)` when actual receipt arrives (or today minus expected date while open and overdue).
   - Draft PO/transfer creation never changes physical stock; only `PurchaseOrderReceipt` (`RECEIPT`), `StockTransfer` dispatch (`TRANSFER_OUT`), and transfer receipt (`TRANSFER_IN` / `DAMAGE`) write `InventoryMovement`.

---

## 13. AI Decision Assistant Grounding & Alerts Deduplication (Stages 15 & 16)

1. **Zero LLM Arithmetic**: `AssistantToolsService` runs read-only, `organizationId`-scoped queries and returns verified numbers, formulas, timestamps, assumptions, and warnings. `LlmExplanationProvider` (`DeterministicTemplateProvider` by default, swappable via `LLM_PROVIDER`) only renders natural-language phrasing from those tool results.
2. **Alert Deduplication & Reopening**: `syncOrganizationAlerts` keys alerts by `(organizationId, issueKey)`, skips duplicate inserts when conditions remain active and unchanged, updates `evidenceJson` when metrics change, auto-resolves cleared signals, and reopens (`RESOLVED`/`DISMISSED` -> `OPEN`, incrementing `reopenedCount`) when material evidence changes after resolution.
