# Data Dictionary — Predixa

All tables live in PostgreSQL via [schema.prisma](../packages/database/prisma/schema.prisma).

## Global Data & Integrity Rules

1. **Tenant Key & Cross-Organization FK Prevention**:
   - Every tenant-owned table carries a non-null `organizationId` (`UUID`).
   - Parent tables expose `@@unique([organizationId, id])`, and tenant-scoped child/join relations use composite foreign keys `(organizationId, parentId) -> (organizationId, id)`. PostgreSQL rejects any cross-organization foreign-key linkage at the database constraint layer.
2. **Organization-Scoped Business Uniqueness**:
   - `SKU.skuCode`, `SKUAlias.aliasCode`, `Product.productCode`, `ProductCategory.code`, `Warehouse.code`, `Supplier.code`, `SourceSystem.code`, `PurchaseOrder.poNumber`, `SalesOrder.orderNumber`, and `StockTransfer.transferNumber` are unique within `organizationId`.
3. **Money & Precision**:
   - Unit costs, prices, revenues, and financial impacts use `Decimal(14, 2)` paired with ISO `currencyCode` (default `INR`). Missing costs stay `null`, never coerced to `0`.
4. **UTC Timestamps**:
   - All timestamps use PostgreSQL `TIMESTAMPTZ(6)` in UTC and render in the organization's configured IANA timezone (default `Asia/Kolkata`).
5. **Immutable Historical Snapshots & Auditability**:
   - `InventorySnapshot` and `InventorySnapshotItem` records are append-only historical observations referencing `SourceSystem`, `ImportJob`, and `sourceRef`.

---

## 1. Tenancy, Identity & Authentication

| Model | Table | Key Columns & Purpose |
| :--- | :--- | :--- |
| `Organization` | `organizations` | Tenant root (`id`, `name`, `slug`, `currencyCode='INR'`, `timezone='Asia/Kolkata'`, `isDemoOrg`, planning thresholds) |
| `User` | `users` | Global user identity (`id`, `email` unique, Argon2id `passwordHash`, `fullName`, `isActive`, `tokenVersion`, `lastLoginAt`) |
| `OrganizationMember` | `organization_members` | Maps `User` to `Organization` with role `OWNER \| ADMIN \| MANAGER \| ANALYST \| VIEWER`, `isDefault`, `isActive` |
| `Invitation` | `invitations` | SHA-256 hashed invite tokens scoped to `organizationId`, invited `email`, `role`, `status`, `expiresAt` |
| `RefreshTokenSession` | `refresh_token_sessions` | Opaque SHA-256 hashed refresh tokens with `familyId`, `activeOrganizationId`, `revokedAt`, `replacedBySessionId` for rotation & reuse detection |
| `PasswordResetToken` | `password_reset_tokens` | Single-use SHA-256 hashed reset tokens with `expiresAt` and `usedAt` |

---

## 2. Source Governance & Ingestion

| Model | Table | Key Columns & Purpose |
| :--- | :--- | :--- |
| `SourceSystem` | `source_systems` | Registered upload or future connector sources (`FILE_UPLOAD`, `SHOPIFY`, `AMAZON_IN`, `FLIPKART`, `UNICOMMERCE`, `EASYECOM`, `ZOHO_BOOKS`, `TALLY`, `CUSTOM_ERP`) |
| `SourceOwnershipRule` | `source_ownership_rules` | Source precedence (`priority`, `isPrimary`), `warehouseId` (`scopeKey`), `reportGranularity`, `quantityFieldMeaning`, `snapshotTimezone`, `dateInterpretation`, bucket inclusion flags, and `poolRelationship` |
| `ImportMapping` | `import_mappings` | Saved column mappings (`columnMapJson`, `isDefault`) per `(organizationId, datasetType, name)` |
| `ImportJob` | `import_jobs` | Upload batch lifecycle (`PENDING_CONFIRMATION`, `QUEUED`, `PROCESSING`, `COMPLETED`, `COMPLETED_WITH_ERRORS`, `FAILED`), `datasetType` (all 9 report types), `fileHash`, `sheetName`, `sourceSystemName`, `snapshotAt`, `logicalKey`, row & snapshot counts |
| `ImportFilePayload` | `import_file_payloads` | Stored raw upload bytes (`contentBytes`, `mimeType`) linked 1:1 to `ImportJob` by `(organizationId, importJobId)` for inspect/retry/worker execution |
| `RawImportRecord` | `raw_import_records` | Immutable per-row archive of uploaded files (`externalSkuCode`, `externalSkuName`, `externalWarehouseCode`, `externalWarehouseName`, `rawTimestampText`, `rawPayloadJson`, `rowChecksum`) enabling repeatable reprocessing |
| `DataQualityIssue` | `data_quality_issues` | Non-silent row-level `ERROR` / `WARNING` records (`rowNumber`, `field`, `errorCode`, `message`, `rawPayloadJson`) |

---

## 3. Product, SKU, Warehouse & Supplier Master Data

| Model | Table | Key Columns & Purpose |
| :--- | :--- | :--- |
| `ProductCategory` | `product_categories` | Hierarchical org-scoped categories (`code`, `name`, `parentCategoryId`) |
| `Product` | `products` | Parent catalog product (`productCode`, `name`, `brand`, `categoryId`, `sourceRef`) |
| `SKU` | `skus` | Sellable/planned SKU (`skuCode`, `name`, `uom`, `unitCost`, `sellingPrice`, `currencyCode`, `safetyStockDays`, `reorderHorizonDays`, `sourceRef`) |
| `SKUAlias` | `sku_aliases` | Maps external SKU codes & preserved names (`aliasCode`, `externalName`, `sourceSystemId`, `status`, `mappingMethod`, `confidence`, `confirmedAt`) to canonical `SKU` without auto-merging similar names |
| `Warehouse` | `warehouses` | Stocking/fulfillment locations (`code`, `name`, `city`, `state`, `countryCode='IN'`, `isFulfillmentEnabled`) |
| `WarehouseAlias` | `warehouse_aliases` | Maps external warehouse codes & original names (`externalCode`, `externalName`, `sourceSystemId`, `status`, `mappingMethod`, `confidence`) to canonical `Warehouse` |
| `WarehouseSKUConfiguration` | `warehouse_sku_configurations` | Per-warehouse SKU overrides (`safetyStockDays`, `minReorderQty`, `maxStockQty`, `isStockingEnabled`, `isTransferOutAllowed`, `minTransferReserveUnits`, `transferPackSize`, `minTransferQty`) |
| `WarehouseTransferLane` | `warehouse_transfer_lanes` | Inter-warehouse lane settings (`sourceWarehouseId`, `destinationWarehouseId`, `transitDays`, `transferCostPerUnit`, `fixedTransferCost`, `packSize`, `minTransferQty`, `isActive`) |
| `Supplier` | `suppliers` | Vendor master (`code`, `name`, `contactEmail`, `defaultLeadTimeDays`, `defaultMoqUnits`, `minOrderValue`, `reliabilityScore`) |
| `SupplierSKU` | `supplier_skus` | Vendor-SKU pricing & rules (`supplierSkuRef`, `unitCost`, `moqUnits`, `orderMultiple`, `minOrderValue`, `leadTimeDays`, `isPrimary`) |
| `SupplierLeadTime` | `supplier_lead_times` | Time-effective lead time records (`leadTimeDays`, `effectiveFrom`) per `SupplierSKU` |

---

## 4. Inventory Snapshots, Movements & Reservations

| Model | Table | Key Columns & Purpose |
| :--- | :--- | :--- |
| `InventorySnapshot` | `inventory_snapshots` | Immutable snapshot header (`snapshotAt`, `warehouseId`, `sourceSystemId`, `importJobId`, `logicalSnapshotKey` unique per org, `externalRef`) |
| `InventorySnapshotItem` | `inventory_snapshot_items` | Immutable stock buckets (`onHandQty`, `reservedQty`, `damagedQty`, `blockedQty`, `availableQty`, `inTransitQty` nullable) + `unitCost` |
| `InventoryMovement` | `inventory_movements` | Ledger of stock movements (`RECEIPT`, `DISPATCH`, `ADJUSTMENT`, `TRANSFER_OUT`, `TRANSFER_IN`, `RETURN`, `DAMAGE`, `BLOCK`, `UNBLOCK`) |
| `InventoryReservation` | `inventory_reservations` | Active/fulfilled/released/expired stock allocations linked optionally to `SalesOrder` |
| `ReconciliationRun` | `reconciliation_runs` | Audit log of deterministic reconciliation executions (`triggerType`, evaluated/reconciled/conflict counts) |
| `ReconciledInventoryPosition` | `reconciled_inventory_positions` | Authoritative reconciled quantities per `(organizationId, skuId, warehouseId)` with `status`, `authoritativeSourceSystemId`, `ruleExplanation`, and `provenanceJson` |
| `ReconciliationConflict` | `reconciliation_conflicts` | Competing source observations (`candidatesJson`, `conflictHash`, `status`: `OPEN \| RESOLVED_BY_RULE \| RESOLVED_MANUALLY \| DISMISSED`), selected source or manual override quantity, and mandatory resolution reason |

---

## 5. Demand, Orders, Purchase Orders & Transfers

| Model | Table | Key Columns & Purpose |
| :--- | :--- | :--- |
| `SalesDaily` | `sales_daily` | Aggregated daily sales (`salesDate`, `channel`, `unitsSold`, `netRevenue`, optional `warehouseId`, `sourceSystemId`, `importJobId`, `logicalRowKey` unique per org for idempotency) |
| `SalesOrder` | `sales_orders` | Order header (`orderNumber`, `channel`, `orderDate`, `status`, `totalNetAmount`, `sourceSystemId`, `importJobId`) |
| `SalesOrderItem` | `sales_order_items` | Line items per `SalesOrder` and `SKU` (`quantity`, `unitPrice`, `netLineTotal`) |
| `SalesReturn` | `sales_returns` | Customer returns (`returnedQty`, `isResellable`, `returnDate`, `reason`) |
| `PurchaseOrder` | `purchase_orders` | Inbound supplier PO header (`poNumber`, `status`: `UNCONFIRMED \| CONFIRMED \| PARTIALLY_RECEIVED \| FULLY_RECEIVED \| CANCELLED`, `workflowStage`, `isAdvisoryOnly`, `markedRaisedAt`, `confirmedAt`, `dispatchedAt`, `expectedDeliveryDate`) |
| `PurchaseOrderItem` | `purchase_order_items` | PO line (`recommendedQty`, `orderedQty`, `receivedQty`, `cancelledQty`, `unitCost`, `adjustmentNotes`) |
| `PurchaseOrderReceipt` | `purchase_order_receipts` | Inward receipts (`receiptNumber`, `acceptedQty`, `damagedQty`, `receivedAt`, `receivedByUserId`, `notes`) preventing inbound double-counting and strictly driving `RECEIPT` stock movements |
| `StockTransfer` | `stock_transfers` | Advisory transfer tracking header (`status`: `DRAFT \| RECOMMENDED \| APPROVED \| IN_TRANSIT \| PARTIALLY_RECEIVED \| RECEIVED \| DISCREPANCY \| CANCELLED \| REJECTED`, `isAdvisoryOnly=true`, `sourceRecommendationId`, `assignedToUserId`, dispatch & receipt timestamps, `estimatedTransitDays`, `estimatedTransferCost`, `discrepancyNotes`) |
| `StockTransferItem` | `stock_transfer_items` | Transfer line quantities & variances (`recommendedQty`, `requestedQty`, `shippedQty`, `receivedQty`, `damagedQty`, `discrepancyQty`, `discrepancyReason`) |

---

## 6. Forecasts, Recommendations, Alerts & Audit Log

| Model | Table | Key Columns & Purpose |
| :--- | :--- | :--- |
| `DemandForecast` | `demand_forecasts` | Versioned deterministic demand forecasts (`scopeKey`: `'SKU_TOTAL'` or `warehouseId`, `methodCode`, `expectedDailyQty`, `proj7d`, `proj15d`, `proj30d`, `proj60d`, `proj90d`, `windowStartDate`, `windowEndDate`, `grossUnitsSold`, `returnedUnits`, `stockoutSuppressedDays`, `confidenceStatus`, `formulaVersion`, `warningsJson`, `isLatest`) |
| `ForecastAccuracy` | `forecast_accuracies` | Backtest accuracy per `(organizationId, skuId, scopeKey, methodCode, periodStart, periodEnd)` recording `forecastedQty`, `actualQty`, `wape`, `mape`, `bias`, `status` (`COMPUTED \| EXCLUDED_ZERO_DENOMINATOR \| INSUFFICIENT_DATA`), `explanation`, and `sourceDatesJson` |
| `StockoutRiskSnapshot` | `stockout_risk_snapshots` | Latest time-phased stockout projection per `(organizationId, skuId, warehouseId)` storing `riskLabel` (`CRITICAL \| HIGH \| MEDIUM \| HEALTHY \| UNAVAILABLE`), `availableQty`, `eligibleInboundQty`, `simpleStockCoverDays`, `timePhasedStockoutDate`, `daysUntilStockout`, `firstShortageBeforeInbound`, `supplierLeadTimeDays`, `feasibleReplenishmentDate`, `reorderPointQty`, `highRiskThresholdQty`, `planningHorizonDays`, `latestInventoryAt`, `latestSalesDate`, `projectedCurveJson`, `thresholdExplanation`, and `warningsJson` |
| `ExcessInventorySnapshot` | `excess_inventory_snapshots` | Excess, slow-moving, non-moving & ageing snapshot per `(organizationId, skuId, warehouseId)` (`classification`, `excessUnits`, `unitCost`, `costBasis`, `excessValueAmount`, `availableInventoryValue`, `onHandInventoryValue`, `demandTrendPct`, `inventoryAgeDays`, `ageBasis`, `ageBucket`, `suggestedActionsJson`, `warningsJson`, `traceJson`) |
| `CalculationRun` | `calculation_runs` | Audit log of central deterministic calculation executions (`triggerType`, `asOfDate`, `formulaVersion`, computed/warning/unavailable counts) |
| `InventoryCalculationResult` | `inventory_calculation_results` | Latest deterministic position metrics per `(organizationId, skuId, warehouseId)`: distinct stock buckets, eligible inbound, historical/forecast demand, safety stock, stock cover, lead-time demand, ROP, target stock, net purchase requirement, stockout projection, excess units/value, `costBasis`, `effectiveLeadTimeDays`, `status`, and `traceJson` |
| `Recommendation` | `recommendations` | Unified prioritized decision item (`type`, `issueKey`, `version`, `priorityScore`, `priorityBand`, `priorityReason`, `confidenceStatus`, `lifecycleStatus`, `workflowStatus`, `assignedToUserId`, `createdByUserId`, `reviewedByUserId`, `editedByUserId`, `approvedByUserId`, `rejectedByUserId`, `completedByUserId`, `originalRecommendedQty`, `recommendedQty`, `editedQty`, `approvedQty`, `stockTransferId`, `purchaseOrderId`, `financialImpactAmount`, `currentCondition`, `recommendedAction`, `ruleVersion`, `dataFreshnessJson`, `warningsJson`, `metadataJson`, `isLatest`, `expiresAt`, `calculatedAt`) |
| `RecommendationOutcome` | `recommendation_outcomes` | Stage 14 outcome measurement per recommendation (`impactStage`: `ESTIMATED_OPPORTUNITY \| APPROVED_ACTION \| EXECUTED_ACTION \| REALISED_IMPACT \| UNVERIFIED_IMPACT`, `suggestedQty`, `approvedQty`, `draftQty`, `actualExecutedQty`, `confirmedQty`, `receivedQty`, `discrepancyQty`, `delayDays`, `finalExecutionStatus`, `baselineAvailableQty`, `baselineUnitCost`, `estimatedOpportunityValue`, `realisedImpactValue`, `measurementExplanation`, `customerNotes`, `customerEvidenceRef`) |
| `RecommendationEvidence` | `recommendation_evidences` | Versioned mandatory provenance (`version`, `inputsJson`, `formulaOrRule`, `assumptionsJson`, `sourceRecordsJson`, `calculatedAt`) |
| `RecommendationAction` | `recommendation_actions` | User decision workflow (`PROPOSED`, `REVIEWED`, `ACCEPTED`, `DISMISSED`, `EXPORTED`, `EDITED`, `ASSIGNED`, `IN_PROGRESS`, `COMPLETED`, `EXPIRED`, `COMMENTED`) |
| `InventoryAlert` | `inventory_alerts` | Deduplicated operational alerts (`issueKey`, `alertType`, `severity`, `status`: `OPEN \| ACKNOWLEDGED \| RESOLVED \| DISMISSED`, `assignedToUserId`, `resolvedByUserId`, `resolvedAt`, `dismissedReason`, `reopenedCount`, `recommendedAction`, `evidenceJson`, `sourceDataJson`, `lastEvaluatedAt`) |
| `InventoryAlertAction` | `inventory_alert_actions` | Audit history on alerts (`CREATED`, `UPDATED`, `REOPENED`, `ASSIGNED`, `ACKNOWLEDGED`, `RESOLVED`, `DISMISSED`, `actorUserId`, `note`, `actedAt`) |
| `AssistantConversation` | `assistant_conversations` | User & tenant-scoped AI assistant threads (`organizationId`, `userId`, `title`) |
| `AssistantMessage` | `assistant_messages` | Grounded assistant turn history (`role`, `intent`, `toolCallsJson`, `citationsJson`, `supportingValuesJson`, `recommendedAction`, `calculationExplanation`, `dataTimestamp`, `assumptionsJson`, `warningsJson`, `providerUsed`) |
| `AuditLog` | `audit_logs` | Security and business audit trail (`organizationId`, `actorUserId`, `action`, `entityType`, `entityId`, `metadataJson`, `ipAddress`, `userAgent`) |

---

## 7. Pre-Tenant Public Inquiries

| Model | Table | Key Columns & Purpose |
| :--- | :--- | :--- |
| `PublicInquiry` | `public_inquiries` | Public contact & demo walkthrough submissions (`type`: `CONTACT \| DEMO_REQUEST`, `status`: `NEW \| REVIEWED \| ARCHIVED`, `fullName`, `workEmail`, `companyName`, `warehouseBand`, `skuBand`, `message`, `sourcePath`) |
