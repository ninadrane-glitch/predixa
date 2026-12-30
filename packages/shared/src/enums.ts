export const ORG_ROLES = ["OWNER", "ADMIN", "MANAGER", "ANALYST", "VIEWER"] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export const ORG_ROLE_RANK: Record<OrgRole, number> = {
  OWNER: 5,
  ADMIN: 4,
  MANAGER: 3,
  ANALYST: 2,
  VIEWER: 1,
};

export const INVITATION_STATUSES = ["PENDING", "ACCEPTED", "REVOKED", "EXPIRED"] as const;
export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

export const DATASET_TYPES = [
  "SKUS",
  "WAREHOUSES",
  "SUPPLIERS",
  "INVENTORY_SNAPSHOT",
  "SALES_HISTORY",
  "PURCHASE_ORDERS",
  "GOODS_RECEIPTS",
  "STOCK_TRANSFERS",
  "PRODUCT_COSTS",
] as const;
export type DatasetType = (typeof DATASET_TYPES)[number];

export const IMPORT_BATCH_STATUSES = [
  "PENDING_CONFIRMATION",
  "QUEUED",
  "PROCESSING",
  "COMPLETED",
  "COMPLETED_WITH_ERRORS",
  "FAILED",
] as const;
export type ImportBatchStatus = (typeof IMPORT_BATCH_STATUSES)[number];

export const SOURCE_SYSTEM_TYPES = [
  "FILE_UPLOAD",
  "SHOPIFY",
  "AMAZON_IN",
  "FLIPKART",
  "UNICOMMERCE",
  "EASYECOM",
  "ZOHO_BOOKS",
  "TALLY",
  "CUSTOM_ERP",
] as const;
export type SourceSystemType = (typeof SOURCE_SYSTEM_TYPES)[number];

export const MAPPING_CONFIDENCES = ["HIGH", "AMBIGUOUS", "UNMAPPED"] as const;
export type MappingConfidence = (typeof MAPPING_CONFIDENCES)[number];

export const PO_STATUSES = [
  "UNCONFIRMED",
  "CONFIRMED",
  "PARTIALLY_RECEIVED",
  "FULLY_RECEIVED",
  "CANCELLED",
] as const;
export type PoStatus = (typeof PO_STATUSES)[number];

export const RECOMMENDATION_TYPES = [
  "STOCKOUT_RISK",
  "WAREHOUSE_NEED",
  "INTER_WAREHOUSE_TRANSFER",
  "PURCHASE_ORDER",
  "EXCESS_INVENTORY",
  "SLOW_MOVING",
  "SUPPLIER_RISK",
  "DATA_QUALITY_ISSUE",
  "MONITOR_NO_ACTION",
] as const;
export type RecommendationType = (typeof RECOMMENDATION_TYPES)[number];

export const RECOMMENDATION_LIFECYCLE_STATUSES = [
  "NEW",
  "UNDER_REVIEW",
  "APPROVED",
  "REJECTED",
  "EDITED",
  "IN_PROGRESS",
  "COMPLETED",
  "EXPIRED",
] as const;
export type RecommendationLifecycleStatus =
  (typeof RECOMMENDATION_LIFECYCLE_STATUSES)[number];

export const RECOMMENDATION_ACTION_STATUSES = [
  "PROPOSED",
  "REVIEWED",
  "ACCEPTED",
  "DISMISSED",
  "EXPORTED",
  "EDITED",
  "ASSIGNED",
  "IN_PROGRESS",
  "COMPLETED",
  "EXPIRED",
  "COMMENTED",
] as const;
export type RecommendationActionStatus =
  (typeof RECOMMENDATION_ACTION_STATUSES)[number];

export const PRIORITY_BANDS = [
  "CRITICAL",
  "HIGH",
  "MEDIUM",
  "LOW",
  "INFO",
] as const;
export type PriorityBand = (typeof PRIORITY_BANDS)[number];

export const CONFIDENCE_STATUSES = [
  "AVAILABLE",
  "LOW_CONFIDENCE",
  "INSUFFICIENT_HISTORY",
  "UNAVAILABLE",
] as const;
export type ConfidenceStatus = (typeof CONFIDENCE_STATUSES)[number];

export const PUBLIC_INQUIRY_TYPES = ["CONTACT", "DEMO_REQUEST"] as const;
export type PublicInquiryType = (typeof PUBLIC_INQUIRY_TYPES)[number];

export const WAREHOUSE_BANDS = ["1", "2-5", "6-15", "16+"] as const;
export type WarehouseBand = (typeof WAREHOUSE_BANDS)[number];

export const SKU_BANDS = [
  "Under 250",
  "250-1,000",
  "1,000-5,000",
  "5,000+",
] as const;
export type SkuBand = (typeof SKU_BANDS)[number];

export const SALES_CHANNELS = [
  "AMAZON",
  "FLIPKART",
  "SHOPIFY",
  "WEBSITE",
  "RETAIL",
  "OTHER",
] as const;
export type SalesChannel = (typeof SALES_CHANNELS)[number];

export const SAFETY_STOCK_METHODS = [
  "DAYS_OF_COVER",
  "FIXED_UNITS",
  "SERVICE_LEVEL",
] as const;
export type SafetyStockMethod = (typeof SAFETY_STOCK_METHODS)[number];

export const COST_BASES = [
  "LANDED",
  "EX_FACTORY",
  "WEIGHTED_AVG",
  "ESTIMATED",
] as const;
export type CostBasis = (typeof COST_BASES)[number];

export const ALIAS_MAPPING_STATUSES = [
  "UNMAPPED",
  "PENDING_CONFIRMATION",
  "CONFIRMED",
  "REJECTED",
] as const;
export type AliasMappingStatus = (typeof ALIAS_MAPPING_STATUSES)[number];

export const ALIAS_MAPPING_METHODS = [
  "MANUAL",
  "EXACT_CODE",
  "IMPORT_DISCOVERED",
  "BARCODE_MATCH",
  "NAME_CANDIDATE",
] as const;
export type AliasMappingMethod = (typeof ALIAS_MAPPING_METHODS)[number];

export const ALIAS_CONFIDENCES = ["HIGH", "MEDIUM", "LOW", "UNCERTAIN"] as const;
export type AliasConfidence = (typeof ALIAS_CONFIDENCES)[number];

export const REPORT_GRANULARITIES = ["FULL_SNAPSHOT", "MOVEMENT_DELTA"] as const;
export type ReportGranularity = (typeof REPORT_GRANULARITIES)[number];

export const QUANTITY_FIELD_MEANINGS = [
  "STANDARD_BUCKETS",
  "AVAILABLE_ONLY",
  "ON_HAND_ONLY",
  "SELLABLE_PLUS_RESERVED",
  "PHYSICAL_EXACT",
] as const;
export type QuantityFieldMeaning = (typeof QUANTITY_FIELD_MEANINGS)[number];

export const DATE_INTERPRETATIONS = [
  "EXACT_TIMESTAMP",
  "END_OF_DAY",
  "START_OF_DAY",
] as const;
export type DateInterpretation = (typeof DATE_INTERPRETATIONS)[number];

export const POOL_RELATIONSHIPS = [
  "OVERLAPPING_POOL",
  "SEPARATE_POOL",
  "MIRRORED_POOL",
] as const;
export type PoolRelationship = (typeof POOL_RELATIONSHIPS)[number];

export const RECONCILIATION_STATUSES = [
  "RECONCILED",
  "RULE_RESOLVED_CONFLICT",
  "CONFLICT_UNRESOLVED",
  "MANUALLY_RESOLVED",
  "UNAVAILABLE",
] as const;
export type ReconciliationStatus = (typeof RECONCILIATION_STATUSES)[number];

export const RECONCILIATION_CONFLICT_STATUSES = [
  "OPEN",
  "RESOLVED_BY_RULE",
  "RESOLVED_MANUALLY",
  "DISMISSED",
] as const;
export type ReconciliationConflictStatus =
  (typeof RECONCILIATION_CONFLICT_STATUSES)[number];

export const CALCULATION_RESULT_STATUSES = [
  "COMPUTED",
  "LOW_CONFIDENCE",
  "INSUFFICIENT_HISTORY",
  "ZERO_DEMAND",
  "UNAVAILABLE",
  "STALE",
] as const;
export type CalculationResultStatus =
  (typeof CALCULATION_RESULT_STATUSES)[number];

export const FORECAST_METHOD_CODES = [
  "MA_7",
  "MA_30",
  "MA_60",
  "MA_90",
  "WEIGHTED_MA",
  "EXP_SMOOTHING",
] as const;
export type ForecastMethodCode = (typeof FORECAST_METHOD_CODES)[number];

export const STOCKOUT_RISK_LABELS = [
  "CRITICAL",
  "HIGH",
  "MEDIUM",
  "HEALTHY",
  "UNAVAILABLE",
] as const;
export type StockoutRiskLabel = (typeof STOCKOUT_RISK_LABELS)[number];

export const FORECAST_ACCURACY_STATUSES = [
  "COMPUTED",
  "EXCLUDED_ZERO_DENOMINATOR",
  "INSUFFICIENT_DATA",
] as const;
export type ForecastAccuracyStatus =
  (typeof FORECAST_ACCURACY_STATUSES)[number];

export const TRANSFER_STATUSES = [
  "DRAFT",
  "RECOMMENDED",
  "APPROVED",
  "IN_TRANSIT",
  "PARTIALLY_RECEIVED",
  "RECEIVED",
  "DISCREPANCY",
  "CANCELLED",
  "REJECTED",
] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

export const TRANSFER_WORKFLOW_STATUSES = [
  "PROPOSED",
  "IN_REVIEW",
  "APPROVED",
  "REJECTED",
  "DRAFT_CREATED",
] as const;
export type TransferWorkflowStatus =
  (typeof TRANSFER_WORKFLOW_STATUSES)[number];

export const TRANSFER_FEASIBILITY_STATUSES = [
  "FEASIBLE_TIMELY",
  "LATE_FOR_SHORTAGE",
  "TRANSIT_TIME_UNKNOWN",
] as const;
export type TransferFeasibilityStatus =
  (typeof TRANSFER_FEASIBILITY_STATUSES)[number];

export const PO_WORKFLOW_STAGES = [
  "DRAFT",
  "RAISED",
  "SUPPLIER_CONFIRMED",
  "DISPATCHED",
  "PARTIALLY_RECEIVED",
  "FULLY_RECEIVED",
  "CANCELLED",
  "IMPORTED",
] as const;
export type PoWorkflowStage = (typeof PO_WORKFLOW_STAGES)[number];

export const EXCESS_CLASSIFICATIONS = [
  "HEALTHY",
  "EXCESS",
  "SLOW_MOVING",
  "NON_MOVING",
  "MISSING_SALES_HISTORY",
] as const;
export type ExcessClassification = (typeof EXCESS_CLASSIFICATIONS)[number];

export const INVENTORY_AGE_BUCKETS = [
  "0-30 days",
  "31-60 days",
  "61-90 days",
  "90+ days",
  "UNKNOWN",
] as const;
export type InventoryAgeBucket = (typeof INVENTORY_AGE_BUCKETS)[number];

export const EXCESS_ACTION_TYPES = [
  "STOP_OR_REDUCE_PURCHASING",
  "CONSIDER_WAREHOUSE_TRANSFER",
  "REVIEW_DEMAND",
  "REVIEW_PRICING_OR_PROMOTIONS",
  "INVESTIGATE_OBSOLETE_STOCK",
] as const;
export type ExcessActionType = (typeof EXCESS_ACTION_TYPES)[number];

export const COST_BASIS_PREFERENCES = [
  "LATEST_SKU_COST",
  "WEIGHTED_AVG_PO_COST",
  "SUPPLIER_PRIMARY_COST",
  "SNAPSHOT_UNIT_COST",
] as const;
export type CostBasisPreference = (typeof COST_BASIS_PREFERENCES)[number];

export const IMPACT_MEASUREMENT_STAGES = [
  "ESTIMATED_OPPORTUNITY",
  "APPROVED_ACTION",
  "EXECUTED_ACTION",
  "REALISED_IMPACT",
  "UNVERIFIED_IMPACT",
] as const;
export type ImpactMeasurementStage = (typeof IMPACT_MEASUREMENT_STAGES)[number];

export const ALERT_TYPES = [
  "CRITICAL_STOCKOUT",
  "LOW_STOCK_REORDER_THRESHOLD",
  "EXCESS_INVENTORY",
  "DELAYED_PURCHASE_ORDER",
  "SUPPLIER_LEAD_TIME_ISSUE",
  "STALE_INVENTORY_DATA",
  "CONFLICTING_INVENTORY_SOURCES",
  "FAILED_IMPORT",
  "UNMAPPED_SKU_OR_WAREHOUSE",
  "INSUFFICIENT_FORECAST_HISTORY",
] as const;
export type InventoryAlertType = (typeof ALERT_TYPES)[number];

export const ALERT_STATUSES = [
  "OPEN",
  "ACKNOWLEDGED",
  "RESOLVED",
  "DISMISSED",
] as const;
export type InventoryAlertStatus = (typeof ALERT_STATUSES)[number];

export const ALERT_ACTION_TYPES = [
  "CREATED",
  "UPDATED",
  "REOPENED",
  "ASSIGNED",
  "ACKNOWLEDGED",
  "RESOLVED",
  "DISMISSED",
] as const;
export type InventoryAlertActionType = (typeof ALERT_ACTION_TYPES)[number];

export const REPORT_TYPES = [
  "INVENTORY_HEALTH",
  "WAREHOUSE_STOCK",
  "STOCKOUT_RISK",
  "EXCESS_INVENTORY",
  "SLOW_MOVING_INVENTORY",
  "PURCHASE_PLAN",
  "TRANSFER_RECOMMENDATIONS",
  "SUPPLIER_PERFORMANCE",
  "FORECAST_VS_ACTUAL",
  "RECOMMENDATION_OUTCOMES",
  "DATA_QUALITY",
] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const REPORT_EXPORT_FORMATS = ["CSV", "XLSX"] as const;
export type ReportExportFormat = (typeof REPORT_EXPORT_FORMATS)[number];

export const ASSISTANT_INTENTS = [
  "STOCKOUT_FIRST",
  "WAREHOUSE_NEED",
  "MONTHLY_PURCHASE_PLAN",
  "EXCESS_STOCK",
  "LOW_COVER_SKUS",
  "TRANSFER_VS_PO",
  "DELAYED_SUPPLIERS",
  "EXCESS_CAPITAL",
  "WHY_CRITICAL",
  "GENERAL_SUMMARY",
] as const;
export type AssistantIntent = (typeof ASSISTANT_INTENTS)[number];

/**
 * Screens that can ask for a plain-English brief of what their numbers mean.
 * The figures are always computed deterministically on the server first; the
 * language model only rewords them (AGENTS.md: never an LLM for arithmetic).
 */
export const SCREEN_BRIEF_TARGETS = [
  "stockout",
  "forecast",
  "excess",
  "purchase",
  "warehouse",
] as const;
export type ScreenBriefTarget = (typeof SCREEN_BRIEF_TARGETS)[number];
