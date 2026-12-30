import type {
  AliasConfidence,
  AliasMappingMethod,
  AliasMappingStatus,
  AssistantIntent,
  CalculationResultStatus,
  ConfidenceStatus,
  CostBasisPreference,
  DatasetType,
  DateInterpretation,
  ExcessActionType,
  ExcessClassification,
  ForecastAccuracyStatus,
  ForecastMethodCode,
  ImpactMeasurementStage,
  ImportBatchStatus,
  InventoryAgeBucket,
  InventoryAlertStatus,
  InvitationStatus,
  MappingConfidence,
  OrgRole,
  PoolRelationship,
  PoStatus,
  PoWorkflowStage,
  PriorityBand,
  StockoutRiskLabel,
  PublicInquiryType,
  QuantityFieldMeaning,
  RecommendationActionStatus,
  RecommendationLifecycleStatus,
  RecommendationType,
  ReconciliationConflictStatus,
  ReconciliationStatus,
  ReportGranularity,
  ReportType,
  SafetyStockMethod,
  SalesChannel,
  ScreenBriefTarget,
  SourceSystemType,
  TransferFeasibilityStatus,
  TransferStatus,
  TransferWorkflowStatus,
} from "./enums.js";

/**
 * Distinct physical and planning inventory buckets.
 * Missing fields remain `null` and are never coerced to `0`.
 */
export interface StockBuckets {
  onHandQty: number | null;
  reservedQty: number | null;
  damagedQty: number | null;
  blockedQty: number | null;
  availableQty: number | null;
  inTransitQty: number | null;
}

export interface ReconciledStockPosition extends StockBuckets {
  status: ConfidenceStatus;
  formulaOrRule: string;
  assumptions: string[];
  warnings: string[];
}

export interface PurchaseOrderLineInput {
  status: PoStatus;
  orderedQty: number;
  receivedQty: number;
  cancelledQty: number;
}

export interface RecommendationProvenance {
  inputs: Record<string, unknown>;
  formulaOrRule: string;
  assumptions: string[];
  sourceRecords: Record<string, string[]>;
  calculatedAt: string;
}

export interface RecommendationSummary {
  id: string;
  type: RecommendationType;
  priorityScore: number;
  priorityBand: PriorityBand;
  confidenceStatus: ConfidenceStatus;
  summary: string;
  recommendedQty: number | null;
  financialImpactAmount: number | null;
  provenance: RecommendationProvenance;
}

export interface HealthResponse {
  status: "ok";
  service: string;
  environment: string;
  timestamp: string;
}

export interface DependencyCheckStatus {
  status: "ok" | "skipped" | "error";
  message?: string;
}

export interface ReadinessResponse {
  status: "ready" | "not_ready";
  service: string;
  timestamp: string;
  checks: {
    database: DependencyCheckStatus;
    redis: DependencyCheckStatus;
  };
}

export interface OrgMembershipSummary {
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  currencyCode: string;
  timezone: string;
  role: OrgRole;
  isDefault: boolean;
  isDemoOrg: boolean;
  onboardingStep: number;
  onboardingCompletedAt: string | null;
}

export interface ColumnMappingSuggestion {
  sourceHeader: string;
  targetField: string | null;
  confidence: MappingConfidence;
  candidateTargets: string[];
  sampleValues: string[];
}

export interface ImportIssueItem {
  id: string;
  rowNumber: number | null;
  field: string | null;
  severity: "ERROR" | "WARNING";
  errorCode: string;
  message: string;
  rawPayloadJson: Record<string, unknown> | null;
}

export interface ImportJobSummary {
  id: string;
  datasetType: DatasetType;
  fileName: string;
  fileSizeBytes: number;
  fileHash: string;
  sheetName: string | null;
  sourceSystemName: string | null;
  snapshotAt: string | null;
  status: ImportBatchStatus;
  totalRows: number;
  validRows: number;
  errorRows: number;
  warningRows: number;
  duplicateRows: number;
  /** Rows that superseded an identical row from an earlier import. */
  replacedRows?: number;
  unmappedSkuRows: number;
  unmappedWarehouseRows: number;
  createdSnapshotsCount: number;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface ImportUploadInspection {
  importJob: ImportJobSummary;
  sheets: string[];
  selectedSheet: string | null;
  /** Set when a sheet or header row was chosen rather than assumed. */
  sheetChoiceReason?: string | null;
  headers: string[];
  previewRows: Record<string, string>[];
  suggestions: ColumnMappingSuggestion[];
  requiresAmbiguousConfirmation: boolean;
  duplicateFileWarning: {
    existingJobId: string;
    fileName: string;
    createdAt: string;
  } | null;
}

export interface ImportValidationResult {
  importJobId: string;
  totalRows: number;
  validRows: number;
  errorRows: number;
  warningRows: number;
  duplicateRows: number;
  /** Rows that superseded an identical row from an earlier import. */
  replacedRows?: number;
  unmappedSkuRows: number;
  unmappedWarehouseRows: number;
  missingRequiredMappings: string[];
  duplicateSnapshotWarning: string | null;
  sampleIssues: Omit<ImportIssueItem, "id">[];
  canConfirm: boolean;
}

export interface SavedImportMappingItem {
  id: string;
  name: string;
  datasetType: DatasetType;
  sourceSystemType: SourceSystemType | null;
  columnMapJson: Record<string, string>;
  isDefault: boolean;
  createdAt: string;
}

export interface OnboardingWarehouseDraft {
  name: string;
  code: string;
  city?: string;
  state?: string;
  address?: string;
}

export interface OnboardingSupplierDraft {
  name: string;
  code: string;
  skuCode?: string;
  defaultLeadTimeDays?: number | null;
}

export interface OnboardingStatePayload {
  organizationId: string;
  onboardingStep: number;
  onboardingCompletedAt: string | null;
  businessProfile: {
    businessName: string;
    industry: string;
    currencyCode: string;
    timezone: string;
  };
  salesChannels: SalesChannel[];
  warehouses: OnboardingWarehouseDraft[];
  suppliers: OnboardingSupplierDraft[];
  planningPreferences: {
    defaultReviewPeriodDays: number;
    targetStockCoverageDays: number;
    defaultSafetyStockDays: number;
    safetyStockMethod: SafetyStockMethod;
  };
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ProductCategoryItem {
  id: string;
  code: string;
  name: string;
  parentCategoryId: string | null;
}

export interface ProductItem {
  id: string;
  productCode: string;
  name: string;
  brand: string | null;
  description: string | null;
  categoryId: string | null;
  categoryName: string | null;
  skuCount: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SkuItem {
  id: string;
  productId: string | null;
  productName: string | null;
  categoryName: string | null;
  skuCode: string;
  name: string;
  variant: string | null;
  uom: string;
  barcode: string | null;
  costBasis: string | null;
  unitCost: number | null;
  sellingPrice: number | null;
  currencyCode: string;
  safetyStockDays: number | null;
  reorderHorizonDays: number | null;
  isActive: boolean;
  hasHistoricalReferences: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WarehouseItem {
  id: string;
  code: string;
  name: string;
  city: string | null;
  state: string | null;
  address: string | null;
  timezone: string | null;
  notes: string | null;
  countryCode: string;
  isFulfillmentEnabled: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SupplierSkuMappingItem {
  id: string;
  supplierId: string;
  skuId: string;
  skuCode: string;
  skuName: string;
  supplierSkuRef: string | null;
  unitCost: number | null;
  currencyCode: string;
  moqUnits: number | null;
  orderMultiple: number | null;
  minOrderValue: number | null;
  leadTimeDays: number | null;
  isPrimary: boolean;
  isActive: boolean;
}

export interface SupplierItem {
  id: string;
  code: string;
  name: string;
  contactPerson: string | null;
  contactEmail: string | null;
  phone: string | null;
  address: string | null;
  paymentTerms: string | null;
  currencyCode: string;
  defaultLeadTimeDays: number | null;
  defaultMoqUnits: number | null;
  minOrderValue: number | null;
  moqNotes: string | null;
  isActive: boolean;
  skuMappingsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationSettingsDetail {
  id: string;
  name: string;
  slug: string;
  industry: string | null;
  currencyCode: string;
  timezone: string;
  salesChannels: SalesChannel[];
  minHistoryDaysForForecast: number;
  defaultSafetyStockDays: number;
  defaultReviewPeriodDays: number;
  targetStockCoverageDays: number;
  safetyStockMethod: SafetyStockMethod;
  excessCoverDaysThreshold: number;
  slowMovingWindowDays: number;
  defaultForecastMethod?: ForecastMethodCode;
  stockoutHorizonDays?: number;
  stockoutHighRiskBufferPct?: number;
  weightedForecastConfig?: WeightedForecastWeights | null;
  onboardingCompletedAt: string | null;
}

export interface WeightedForecastWeights {
  ma7Weight: number;
  ma30Weight: number;
  ma60Weight: number;
}

export interface ColumnMappingSuggestion {
  sourceHeader: string;
  targetField: string | null;
  confidence: MappingConfidence;
  candidateTargets: string[];
  sampleValues: string[];
}

export interface ImportIssueItem {
  id: string;
  rowNumber: number | null;
  field: string | null;
  severity: "ERROR" | "WARNING";
  errorCode: string;
  message: string;
  rawPayloadJson: Record<string, unknown> | null;
}

export interface ImportJobSummary {
  id: string;
  datasetType: DatasetType;
  fileName: string;
  fileSizeBytes: number;
  fileHash: string;
  sheetName: string | null;
  sourceSystemName: string | null;
  snapshotAt: string | null;
  status: ImportBatchStatus;
  totalRows: number;
  validRows: number;
  errorRows: number;
  warningRows: number;
  duplicateRows: number;
  /** Rows that superseded an identical row from an earlier import. */
  replacedRows?: number;
  unmappedSkuRows: number;
  unmappedWarehouseRows: number;
  createdSnapshotsCount: number;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface ImportUploadInspection {
  importJob: ImportJobSummary;
  sheets: string[];
  selectedSheet: string | null;
  /** Set when a sheet or header row was chosen rather than assumed. */
  sheetChoiceReason?: string | null;
  headers: string[];
  previewRows: Record<string, string>[];
  suggestions: ColumnMappingSuggestion[];
  requiresAmbiguousConfirmation: boolean;
  duplicateFileWarning: {
    existingJobId: string;
    fileName: string;
    createdAt: string;
  } | null;
}

export interface ImportValidationResult {
  importJobId: string;
  totalRows: number;
  validRows: number;
  errorRows: number;
  warningRows: number;
  duplicateRows: number;
  /** Rows that superseded an identical row from an earlier import. */
  replacedRows?: number;
  unmappedSkuRows: number;
  unmappedWarehouseRows: number;
  missingRequiredMappings: string[];
  duplicateSnapshotWarning: string | null;
  sampleIssues: Omit<ImportIssueItem, "id">[];
  canConfirm: boolean;
}

export interface SavedImportMappingItem {
  id: string;
  name: string;
  datasetType: DatasetType;
  sourceSystemType: SourceSystemType | null;
  columnMapJson: Record<string, string>;
  isDefault: boolean;
  createdAt: string;
}

export interface AuthUserProfile {
  id: string;
  email: string;
  fullName: string;
  activeOrganization: OrgMembershipSummary | null;
  memberships: OrgMembershipSummary[];
}

export interface OrganizationMemberSummary {
  id: string;
  userId: string;
  email: string;
  fullName: string;
  role: OrgRole;
  isActive: boolean;
  createdAt: string;
}

export interface InvitationSummary {
  id: string;
  email: string;
  role: OrgRole;
  status: InvitationStatus;
  expiresAt: string;
  createdAt: string;
  devPreviewToken?: string;
}

export interface PublicInquiryResponse {
  id: string;
  type: PublicInquiryType;
  status: "NEW" | "REVIEWED" | "ARCHIVED";
  submittedAt: string;
  message: string;
}

export interface SourceSystemOption {
  id: string;
  code: string;
  name: string;
  type: SourceSystemType;
  isActive: boolean;
}

export interface SkuAliasItem {
  id: string;
  skuId: string | null;
  internalSkuCode: string | null;
  internalSkuName: string | null;
  externalCode: string;
  externalName: string | null;
  sourceSystemId: string | null;
  sourceSystemCode: string | null;
  sourceSystemName: string | null;
  sourceSystemType: SourceSystemType | null;
  channel: string | null;
  status: AliasMappingStatus;
  mappingMethod: AliasMappingMethod;
  confidence: AliasConfidence;
  confidenceScore: number | null;
  notes: string | null;
  confirmedAt: string | null;
  updatedAt: string;
  createdAt: string;
}

export interface WarehouseAliasItem {
  id: string;
  warehouseId: string | null;
  internalWarehouseCode: string | null;
  internalWarehouseName: string | null;
  externalCode: string;
  externalName: string | null;
  sourceSystemId: string | null;
  sourceSystemCode: string | null;
  sourceSystemName: string | null;
  sourceSystemType: SourceSystemType | null;
  status: AliasMappingStatus;
  mappingMethod: AliasMappingMethod;
  confidence: AliasConfidence;
  confidenceScore: number | null;
  notes: string | null;
  confirmedAt: string | null;
  updatedAt: string;
  createdAt: string;
}

export interface SourceOwnershipRuleItem {
  id: string;
  sourceSystemId: string;
  sourceSystemCode: string;
  sourceSystemName: string;
  sourceSystemType: SourceSystemType;
  warehouseId: string | null;
  warehouseCode: string | null;
  warehouseName: string | null;
  scopeKey: string;
  datasetType: DatasetType;
  priority: number;
  isPrimary: boolean;
  reportGranularity: ReportGranularity;
  quantityFieldMeaning: QuantityFieldMeaning;
  snapshotTimezone: string;
  dateInterpretation: DateInterpretation;
  includesReservedQty: boolean;
  includesBlockedQty: boolean;
  includesDamagedQty: boolean;
  includesInTransitQty: boolean;
  poolRelationship: PoolRelationship;
  relatedSourceSystemId: string | null;
  relatedSourceSystemCode: string | null;
  autoResolveConflicts: boolean;
  isActive: boolean;
  notes: string | null;
  updatedAt: string;
  createdAt: string;
}

export interface ConflictCandidateObservation {
  snapshotId: string;
  sourceSystemId: string;
  sourceSystemCode: string;
  sourceSystemName: string;
  sourceSystemType: SourceSystemType;
  snapshotAt: string;
  effectiveSnapshotAt: string;
  snapshotTimezone: string;
  importJobId: string | null;
  ruleId: string | null;
  rulePriority: number;
  isPrimaryRule: boolean;
  poolRelationship: PoolRelationship;
  onHandQty: number | null;
  reservedQty: number | null;
  damagedQty: number | null;
  blockedQty: number | null;
  availableQty: number | null;
  inTransitQty: number | null;
  interpretedAvailableQty: number | null;
  warnings: string[];
}

export interface ReconciliationConflictItem {
  id: string;
  skuId: string;
  skuCode: string;
  skuName: string;
  warehouseId: string;
  warehouseCode: string;
  warehouseName: string;
  status: ReconciliationConflictStatus;
  conflictHash: string;
  candidates: ConflictCandidateObservation[];
  selectedSourceSystemId: string | null;
  selectedSnapshotId: string | null;
  manualOverrideAvailableQty: number | null;
  resolutionReason: string | null;
  resolvedAt: string | null;
  updatedAt: string;
}

export interface ReconciledPositionItem {
  id: string;
  skuId: string;
  skuCode: string;
  skuName: string;
  warehouseId: string;
  warehouseCode: string;
  warehouseName: string;
  onHandQty: number | null;
  reservedQty: number | null;
  damagedQty: number | null;
  blockedQty: number | null;
  availableQty: number | null;
  inTransitQty: number | null;
  status: ReconciliationStatus;
  authoritativeSourceSystemId: string | null;
  authoritativeSourceCode: string | null;
  authoritativeSourceName: string | null;
  authoritativeSnapshotId: string | null;
  ruleExplanation: string;
  provenance: RecommendationProvenance;
  reconciledAt: string;
}

export interface ReconciliationRunSummary {
  id: string;
  triggerType: string;
  status: string;
  totalPositionsEvaluated: number;
  reconciledCount: number;
  ruleResolvedCount: number;
  openConflictCount: number;
  manuallyResolvedCount: number;
  unavailableCount: number;
  startedAt: string;
  completedAt: string | null;
}

export interface RawImportRecordItem {
  id: string;
  importJobId: string;
  fileName: string;
  datasetType: DatasetType;
  rowNumber: number;
  sourceSystemCode: string | null;
  sourceSystemName: string | null;
  externalSkuCode: string | null;
  externalSkuName: string | null;
  externalWarehouseCode: string | null;
  externalWarehouseName: string | null;
  rawTimestampText: string | null;
  rawPayloadJson: Record<string, unknown>;
  createdAt: string;
}

export interface CalculationRunSummary {
  id: string;
  triggerType: string;
  status: string;
  asOfDate: string;
  formulaVersion: string;
  totalPositionsEvaluated: number;
  computedCount: number;
  warningCount: number;
  unavailableCount: number;
  startedAt: string;
  completedAt: string | null;
}

export interface InventoryCalculationResultItem {
  id: string;
  calculationRunId: string;
  skuId: string;
  skuCode: string;
  skuName: string;
  warehouseId: string;
  warehouseCode: string;
  warehouseName: string;
  onHandQty: number | null;
  reservedQty: number | null;
  damagedQty: number | null;
  blockedQty: number | null;
  availableQty: number | null;
  inTransitQty: number | null;
  eligibleInboundQty: number;
  unconfirmedPoQty: number;
  historicalDailyDemand: number | null;
  forecastDailyDemand: number | null;
  safetyStockQty: number | null;
  safetyStockMethod: string;
  stockCoverDays: number | null;
  leadTimeDemandQty: number | null;
  reorderPointQty: number | null;
  targetStockQty: number | null;
  netPurchaseRequirementQty: number | null;
  recommendedOrderQty: number | null;
  stockoutDate: string | null;
  daysUntilStockout: number | null;
  hasPartialStockout: boolean;
  excessUnits: number | null;
  excessValueAmount: number | null;
  unitCost: number | null;
  costBasis: string | null;
  currencyCode: string;
  effectiveLeadTimeDays: number | null;
  status: CalculationResultStatus;
  calculatedAt: string;
  traceJson: Record<string, unknown>;
}

export interface DemandForecastItem {
  id: string;
  skuId: string;
  skuCode: string;
  skuName: string;
  categoryId: string | null;
  categoryName: string | null;
  warehouseId: string | null;
  warehouseCode: string | null;
  warehouseName: string | null;
  scopeKey: string;
  methodCode: string;
  expectedDailyQty: number | null;
  proj7d: number | null;
  proj15d: number | null;
  proj30d: number | null;
  proj60d: number | null;
  proj90d: number | null;
  windowStartDate: string | null;
  windowEndDate: string | null;
  historyDaysUsed: number;
  grossUnitsSold: number | null;
  returnedUnits: number | null;
  stockoutSuppressedDays: number;
  confidenceStatus: ConfidenceStatus;
  currentStock: number | null;
  daysOfStock: number | null;
  warnings: Array<{ code: string; message: string }>;
  calculatedAt: string;
}

export interface ForecastAccuracyItem {
  id: string;
  skuId: string;
  skuCode: string;
  skuName: string;
  warehouseId: string | null;
  warehouseCode: string | null;
  scopeKey: string;
  methodCode: string;
  periodStart: string;
  periodEnd: string;
  forecastedQty: number;
  actualQty: number;
  wape: number | null;
  bias: number | null;
  status: ForecastAccuracyStatus;
  explanation: string | null;
  calculatedAt: string;
}

export interface StockoutProjectionPoint {
  dayOffset: number;
  date: string;
  projectedAvailableQty: number;
  inboundDeliveredQty: number;
  demandUsed: number;
  reorderPointQty: number | null;
  safetyStockQty: number | null;
}

export interface StockoutRiskItem {
  id: string;
  skuId: string;
  skuCode: string;
  skuName: string;
  categoryId: string | null;
  categoryName: string | null;
  warehouseId: string;
  warehouseCode: string;
  warehouseName: string;
  riskLabel: StockoutRiskLabel;
  availableQty: number | null;
  eligibleInboundQty: number;
  forecastMethod: string;
  forecastDailyDemand: number | null;
  simpleStockCoverDays: number | null;
  timePhasedStockoutDate: string | null;
  daysUntilStockout: number | null;
  firstShortageBeforeInbound: boolean;
  supplierLeadTimeDays: number | null;
  feasibleReplenishmentDate: string | null;
  reorderPointQty: number | null;
  highRiskThresholdQty: number | null;
  planningHorizonDays: number;
  latestInventoryAt: string | null;
  latestSalesDate: string | null;
  projectedCurve: StockoutProjectionPoint[];
  thresholdExplanation: string;
  warnings: Array<{ code: string; message: string }>;
  calculatedAt: string;
}

/**
 * Counts for a single risk label. A "position" is one (SKU, warehouse) pair
 * (the StockoutRiskSnapshot unique key); "products" is the number of distinct
 * SKUs those positions cover. One SKU stocked in three warehouses is three
 * positions but one product.
 */
export interface StockoutRiskLabelBucket {
  positions: number;
  products: number;
}

/**
 * Totals for the whole stockout-risk dataset in the current scope
 * (warehouse / category / search filters applied, but NOT the riskLabel
 * filter — so the bands always add up to the full picture). Computed on the
 * server over every matching row, never from the paginated page, so the KPI
 * tiles stay accurate regardless of page size.
 */
export interface StockoutRiskSummary {
  /** Distinct (SKU, warehouse) positions across every risk band. */
  totalPositions: number;
  /** Distinct SKUs across every risk band. */
  totalProducts: number;
  /** Positions + distinct products per risk band. */
  byLabel: Record<StockoutRiskLabel, StockoutRiskLabelBucket>;
  /** Distinct SKUs with at least one CRITICAL position (matches the dashboard's "critical SKUs"). */
  criticalProducts: number;
  /** Distinct SKUs with at least one CRITICAL or HIGH position (matches the dashboard's "at-risk SKUs"). */
  atRiskProducts: number;
}

export interface StockoutRiskListResult
  extends PaginatedResult<StockoutRiskItem> {
  summary: StockoutRiskSummary;
}

/**
 * A short plain-English read-out of a screen, for people who do not want to
 * interpret the tiles themselves. `figures` are the verified, deterministically
 * computed numbers the narrative was written from — show them next to it so the
 * wording can always be checked against the real values. `providerUsed` names
 * who wrote the wording ("deterministic-template" when no model was used).
 */
export interface ScreenBriefResponse {
  screen: ScreenBriefTarget;
  narrative: string;
  providerUsed: string;
  figures: AssistantSupportingMetric[];
  warnings: string[];
  generatedAt: string;
}

export interface StockoutSimulationResponse {
  isHypothetical: true;
  persistenceNotice: string;
  baseline: {
    riskLabel: StockoutRiskLabel;
    forecastDailyDemand: number | null;
    simpleStockCoverDays: number | null;
    timePhasedStockoutDate: string | null;
    daysUntilStockout: number | null;
    curve: StockoutProjectionPoint[];
  };
  simulated: {
    riskLabel: StockoutRiskLabel;
    forecastDailyDemand: number | null;
    simpleStockCoverDays: number | null;
    timePhasedStockoutDate: string | null;
    daysUntilStockout: number | null;
    reorderPointQty: number | null;
    highRiskThresholdQty: number | null;
    thresholdExplanation: string;
    curve: StockoutProjectionPoint[];
  };
}

// ============================================================================
// STAGE 9: WAREHOUSE INTELLIGENCE & INTER-WAREHOUSE TRANSFERS
// ============================================================================

export interface WarehouseDashboardCard {
  warehouseId: string;
  warehouseCode: string;
  warehouseName: string;
  city: string | null;
  state: string | null;
  skuCount: number;
  inventoryValueAmount: number | null;
  missingCostSkuCount: number;
  availableUnits: number;
  onHandUnits: number;
  reservedUnits: number;
  damagedUnits: number;
  blockedUnits: number;
  inTransitUnits: number;
  totalDailyDemand: number | null;
  unattributedDemandSkuCount: number;
  stockCoverDays: number | null;
  criticalSkuCount: number;
  excessSkuCount: number;
  inboundTransferOpportunityCount: number;
  outboundSurplusOpportunityCount: number;
  transferableSurplusUnits: number;
}

export interface WarehouseComparisonItem {
  skuId: string;
  skuCode: string;
  skuName: string;
  categoryId: string | null;
  categoryName: string | null;
  warehouseId: string;
  warehouseCode: string;
  warehouseName: string;
  onHandQty: number | null;
  reservedQty: number | null;
  damagedQty: number | null;
  blockedQty: number | null;
  availableQty: number | null;
  inTransitQty: number | null;
  forecastDailyDemand: number | null;
  stockCoverDays: number | null;
  safetyStockQty: number | null;
  eligibleInboundQty: number;
  targetStockQty: number | null;
  projectedShortageQty: number | null;
  transferableSurplusQty: number;
  riskLabel: StockoutRiskLabel | null;
  timePhasedStockoutDate: string | null;
  excessUnits: number | null;
  unitCost: number | null;
  inventoryValueAmount: number | null;
  isTransferOutAllowed: boolean;
  minTransferReserveUnits: number;
  committedOutboundTransferQty: number;
}

export interface WarehouseTransferLaneItem {
  id: string;
  sourceWarehouseId: string;
  sourceWarehouseCode: string;
  sourceWarehouseName: string;
  destinationWarehouseId: string;
  destinationWarehouseCode: string;
  destinationWarehouseName: string;
  transitDays: number | null;
  transferCostPerUnit: number | null;
  fixedTransferCost: number | null;
  packSize: number | null;
  minTransferQty: number | null;
  isActive: boolean;
  notes: string | null;
  updatedAt: string;
}

export interface SupplierReplenishmentComparison {
  supplierId: string | null;
  supplierName: string | null;
  supplierLeadTimeDays: number | null;
  supplierExpectedArrivalDate: string | null;
  supplierUnitCost: number | null;
  supplierPurchaseCostEstimate: number | null;
  supplierMoqUnits: number | null;
  transferTransitDays: number | null;
  transferCostEstimate: number | null;
  fasterOption: "TRANSFER" | "SUPPLIER" | "TIE" | "UNKNOWN";
  leadTimeAdvantageDays: number | null;
  comparisonNote: string;
}

export interface WarehouseTransferRecommendationItem {
  id: string;
  skuId: string;
  skuCode: string;
  skuName: string;
  sourceWarehouseId: string;
  sourceWarehouseCode: string;
  sourceWarehouseName: string;
  destinationWarehouseId: string;
  destinationWarehouseCode: string;
  destinationWarehouseName: string;
  priorityScore: number;
  priorityBand: PriorityBand;
  confidenceStatus: ConfidenceStatus;
  workflowStatus: TransferWorkflowStatus;
  feasibilityStatus: TransferFeasibilityStatus;
  isFeasibleForImmediateShortage: boolean;
  feasibilityExplanation: string;
  recommendedQty: number;
  editedQty: number | null;
  effectiveQty: number;
  maxSafeTransferQty: number;
  sourceAvailableBefore: number;
  sourceAvailableAfter: number;
  sourceSafetyStockBefore: number;
  sourceSafetyStockAfter: number;
  sourceCoverBeforeDays: number | null;
  sourceCoverAfterDays: number | null;
  destinationShortageQty: number;
  destinationAvailableQty: number;
  destinationEligibleInboundQty: number;
  destinationTargetStockQty: number;
  destinationStockoutDate: string | null;
  destinationDaysUntilStockout: number | null;
  transitDays: number | null;
  expectedArrivalDate: string | null;
  transferCostPerUnit: number | null;
  fixedTransferCost: number | null;
  estimatedTransferCost: number | null;
  supplierComparison: SupplierReplenishmentComparison | null;
  warnings: Array<{ code: string; message: string }>;
  provenance: RecommendationProvenance;
  assignedToUserId: string | null;
  assignedToName: string | null;
  stockTransferId: string | null;
  stockTransferNumber: string | null;
  actions: Array<{
    id: string;
    status: string;
    actorName: string | null;
    note: string | null;
    actedAt: string;
  }>;
  calculatedAt: string;
}

export interface StockTransferRecordItem {
  id: string;
  transferNumber: string;
  status: TransferStatus;
  isAdvisoryOnly: boolean;
  advisoryNotice: string;
  sourceRecommendationId: string | null;
  sourceWarehouseId: string;
  sourceWarehouseCode: string;
  sourceWarehouseName: string;
  destinationWarehouseId: string;
  destinationWarehouseCode: string;
  destinationWarehouseName: string;
  assignedToUserId: string | null;
  assignedToName: string | null;
  estimatedTransitDays: number | null;
  estimatedTransferCost: number | null;
  requestedAt: string;
  expectedArrivalDate: string | null;
  approvedAt: string | null;
  dispatchedAt: string | null;
  receivedAt: string | null;
  notes: string | null;
  discrepancyNotes: string | null;
  items: Array<{
    id: string;
    skuId: string;
    skuCode: string;
    skuName: string;
    recommendedQty: number | null;
    requestedQty: number;
    shippedQty: number;
    receivedQty: number;
    damagedQty: number;
    discrepancyQty: number;
    discrepancyReason: string | null;
  }>;
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// STAGE 10: PURCHASE PLANNING & PO WORKFLOW
// ============================================================================

export interface SupplierComparisonCandidate {
  supplierId: string;
  supplierCode: string;
  supplierName: string;
  supplierSkuId: string;
  isPrimary: boolean;
  leadTimeDays: number | null;
  actualAvgLeadTimeDays: number | null;
  actualReceiptSamplesCount: number;
  delayedOpenPoCount: number;
  unitCost: number | null;
  currencyCode: string;
  moqUnits: number | null;
  orderMultiple: number | null;
  minOrderValue: number | null;
  targetStockQty: number | null;
  reorderPointQty: number | null;
  baseNetRequirementQty: number | null;
  suggestedQty: number | null;
  adjustmentSteps: string[];
  expectedArrivalDate: string | null;
  recommendedOrderByDate: string | null;
  arrivesBeforeStockout: boolean | null;
  estimatedPurchaseValue: number | null;
  warnings: Array<{ code: string; message: string }>;
}

export interface PurchasePlanRecommendationItem {
  id: string;
  skuId: string;
  skuCode: string;
  skuName: string;
  productName: string | null;
  warehouseId: string;
  warehouseCode: string;
  warehouseName: string;
  supplierId: string | null;
  supplierCode: string | null;
  supplierName: string | null;
  priorityScore: number;
  priorityBand: PriorityBand;
  confidenceStatus: ConfidenceStatus;
  workflowStatus: TransferWorkflowStatus;
  availableQty: number | null;
  forecastDailyDemand: number | null;
  stockCoverDays: number | null;
  leadTimeDays: number | null;
  actualAvgLeadTimeDays: number | null;
  delayedOpenPoCount: number;
  safetyStockQty: number | null;
  reorderPointQty: number | null;
  targetStockQty: number | null;
  eligibleInboundPoQty: number;
  eligibleInboundTransferQty: number;
  totalEligibleInboundQty: number;
  baseNetRequirementQty: number;
  moqUnits: number | null;
  orderMultiple: number | null;
  minOrderValue: number | null;
  recommendedQty: number;
  editedQty: number | null;
  effectiveQty: number;
  unitCost: number | null;
  currencyCode: string;
  estimatedPurchaseValue: number | null;
  expectedArrivalDate: string | null;
  recommendedOrderByDate: string | null;
  adjustmentSteps: string[];
  supplierCandidates: SupplierComparisonCandidate[];
  warnings: Array<{ code: string; message: string }>;
  provenance: RecommendationProvenance;
  purchaseOrderId: string | null;
  purchaseOrderNumber: string | null;
  actions: Array<{
    id: string;
    status: string;
    actorName: string | null;
    note: string | null;
    actedAt: string;
  }>;
  calculatedAt: string;
}

export interface PurchaseOrderLifecycleItem {
  id: string;
  poNumber: string;
  status: PoStatus;
  workflowStage: PoWorkflowStage;
  isAdvisoryOnly: boolean;
  advisoryNotice: string;
  isOverdue: boolean;
  supplierId: string;
  supplierCode: string;
  supplierName: string;
  destinationWarehouseId: string;
  destinationWarehouseCode: string;
  destinationWarehouseName: string;
  orderDate: string;
  expectedDeliveryDate: string | null;
  markedRaisedAt: string | null;
  confirmedAt: string | null;
  dispatchedAt: string | null;
  notes: string | null;
  totalOrderedQty: number;
  totalReceivedQty: number;
  totalOpenQty: number;
  estimatedTotalValue: number | null;
  currencyCode: string;
  items: Array<{
    id: string;
    skuId: string;
    skuCode: string;
    skuName: string;
    recommendedQty: number | null;
    orderedQty: number;
    receivedQty: number;
    cancelledQty: number;
    openQty: number;
    unitCost: number | null;
    adjustmentNotes: string | null;
  }>;
  receipts: Array<{
    id: string;
    receiptNumber: string;
    acceptedQty: number;
    damagedQty: number;
    receivedAt: string;
    notes: string | null;
  }>;
}

// ============================================================================
// STAGE 11: EXCESS & SLOW-MOVING INVENTORY INTELLIGENCE
// ============================================================================

export interface ExcessActionSuggestion {
  actionType: ExcessActionType;
  title: string;
  reason: string;
  formulaOrRule: string;
  isAdvisoryOnly: true;
}

export interface ExcessInventorySnapshotItem {
  id: string;
  skuId: string;
  skuCode: string;
  skuName: string;
  productName: string | null;
  categoryName: string | null;
  warehouseId: string;
  warehouseCode: string;
  warehouseName: string;
  classification: ExcessClassification;
  isExcess: boolean;
  isSlowMoving: boolean;
  isNonMoving: boolean;
  isHighCover: boolean;
  isDecliningDemand: boolean;
  hasNoRecentSales: boolean;
  availableQty: number | null;
  onHandQty: number | null;
  targetStockQty: number | null;
  excessUnits: number | null;
  stockCoverDays: number | null;
  unitCost: number | null;
  costBasis: string | null;
  currencyCode: string;
  excessValueAmount: number | null;
  availableInventoryValue: number | null;
  onHandInventoryValue: number | null;
  recentDailyDemand: number | null;
  priorDailyDemand: number | null;
  demandTrendPct: number | null;
  lastSaleDate: string | null;
  daysSinceLastSale: number | null;
  lastReceiptDate: string | null;
  inventoryAgeDays: number | null;
  ageBasis: string | null;
  ageBucket: InventoryAgeBucket;
  latestInventoryAt: string | null;
  latestSalesDate: string | null;
  suggestedActions: ExcessActionSuggestion[];
  warnings: Array<{ code: string; message: string }>;
  trace: {
    inputs: Record<string, unknown>;
    formulaOrRule: string;
    assumptions: string[];
    sourceRecords: Record<string, string[]>;
  };
  calculatedAt: string;
}

export interface ExcessDashboardSummary {
  quantityBasis: "AVAILABLE" | "ON_HAND";
  costBasisPreference: CostBasisPreference;
  currencyCode: string;
  totalExcessUnits: number;
  totalExcessValue: number | null;
  totalSelectedInventoryValue: number | null;
  missingCostPositionsCount: number;
  excessSkuCount: number;
  slowMovingSkuCount: number;
  nonMovingSkuCount: number;
  missingHistoryCount: number;
  decliningDemandCount: number;
  ageingBuckets: Array<{
    bucket: InventoryAgeBucket;
    positionCount: number;
    units: number;
    valueAmount: number | null;
  }>;
  warehouseBreakdown: Array<{
    warehouseId: string;
    warehouseCode: string;
    warehouseName: string;
    excessUnits: number;
    excessValueAmount: number | null;
    selectedInventoryValue: number | null;
    slowMovingCount: number;
    nonMovingCount: number;
    missingCostCount: number;
  }>;
  highestValueExcessSkus: ExcessInventorySnapshotItem[];
}

// ============================================================================
// STAGE 12 & 13: CENTRAL RECOMMENDATION ENGINE & MAIN DECISION DASHBOARD
// ============================================================================

export interface CentralRecommendationItem {
  id: string;
  organizationId: string;
  type: RecommendationType;
  issueKey: string | null;
  version: number;
  priorityScore: number;
  priorityBand: PriorityBand;
  priorityReason: string;
  confidenceStatus: ConfidenceStatus;
  lifecycleStatus: RecommendationLifecycleStatus;
  workflowStatus: string;
  skuId: string | null;
  skuCode: string | null;
  skuName: string | null;
  productName: string | null;
  warehouseId: string | null;
  warehouseCode: string | null;
  warehouseName: string | null;
  sourceWarehouseId: string | null;
  sourceWarehouseCode: string | null;
  supplierId: string | null;
  supplierName: string | null;
  assignedToUserId: string | null;
  assignedToName: string | null;
  currentCondition: string;
  recommendedAction: string;
  recommendedQty: number | null;
  editedQty: number | null;
  effectiveQty: number | null;
  financialImpactAmount: number | null;
  currencyCode: string;
  summary: string;
  ruleVersion: string;
  dataFreshness: {
    latestInventoryAt?: string | null;
    latestSalesDate?: string | null;
    evaluatedAt?: string;
  };
  warnings: Array<{ code: string; message: string }>;
  latestEvidence: RecommendationProvenance;
  evidenceHistory: Array<{
    id: string;
    version: number;
    formulaOrRule: string;
    inputsJson: Record<string, unknown>;
    assumptionsJson: string[];
    sourceRecordsJson: Record<string, string[]>;
    calculatedAt: string;
  }>;
  actions: Array<{
    id: string;
    status: RecommendationActionStatus;
    actorName: string | null;
    note: string | null;
    actedAt: string;
  }>;
  calculatedAt: string;
  createdAt: string;
}

export interface DashboardKpiSummary {
  totalInventoryUnits: number;
  availableInventoryUnits: number;
  totalInventoryValue: number | null;
  valuedInventoryPositionsCount: number;
  totalInventoryPositionsCount: number;
  missingCostInventoryPositionsCount: number;
  criticalStockoutSkusCount: number;
  atRiskSkusCount: number;
  excessInventoryValue: number | null;
  missingCostExcessCount: number;
  averageStockCoverDays: number | null;
  averageStockCoverMethod: string;
  stockCoverIncludedPositions: number;
  stockCoverExcludedPositions: number;
  openPurchaseOrdersCount: number;
  openPurchaseOrderUnits: number;
  pendingTransfersCount: number;
  pendingTransferUnits: number;
  pendingRecommendationsCount: number;
}

/**
 * Units sold per day across the filtered scope.
 *
 * The window ends at the newest sales date that is actually in scope rather
 * than at today: if the last upload was a fortnight ago, anchoring to today
 * would draw a fortnight of flat zeros and read as "demand collapsed" when
 * what happened is "nobody uploaded". `status` is `INSUFFICIENT_HISTORY`
 * whenever fewer than two days carry sales, because one point is not a trend.
 *
 * A day inside the covered range with no sales row is reported as zero units
 * sold, which is what the uploaded data says; `daysWithSales` is carried
 * alongside so the reader can see how much of the window that covers.
 */
export interface DashboardSalesTrend {
  status: "OK" | "INSUFFICIENT_HISTORY";
  granularity: "DAY";
  /** Inclusive window bounds, `YYYY-MM-DD`, or null when nothing is in scope. */
  rangeStart: string | null;
  rangeEnd: string | null;
  /** Days in the window, including days with no sales row. */
  windowDays: number;
  /** Days in the window that carry at least one sales row. */
  daysWithSales: number;
  totalUnits: number;
  points: Array<{ date: string; units: number }>;
}

export interface DashboardOverviewResponse {
  currencyCode: string;
  filtersApplied: {
    startDate: string | null;
    endDate: string | null;
    warehouseId: string | null;
    categoryId: string | null;
    skuId: string | null;
    channel: string | null;
    recommendationStatus: RecommendationLifecycleStatus | null;
  };
  aggregationMethodology: {
    totalInventoryValue: string;
    excessInventoryValue: string;
    averageStockCover: string;
  };
  kpis: DashboardKpiSummary;
  inventoryHealthDistribution: Array<{
    status: string;
    count: number;
    units: number;
  }>;
  warehouseComparison: Array<{
    warehouseId: string;
    warehouseCode: string;
    warehouseName: string;
    onHandUnits: number;
    availableUnits: number;
    inventoryValue: number | null;
    criticalSkuCount: number;
    atRiskSkuCount: number;
    excessValue: number | null;
    stockCoverDays: number | null;
  }>;
  criticalStockoutDecisions: {
    items: StockoutRiskItem[];
    total: number;
    page: number;
    pageSize: number;
  };
  purchaseRecommendations: {
    items: Array<{
      id: string;
      skuId: string;
      skuCode: string;
      skuName: string;
      warehouseCode: string;
      warehouseName: string;
      supplierName: string | null;
      recommendedQty: number;
      estimatedValue: number | null;
      currencyCode: string;
      priorityBand: PriorityBand;
      lifecycleStatus: RecommendationLifecycleStatus;
    }>;
    total: number;
  };
  excessInventoryExposure: {
    totalExcessUnits: number;
    totalExcessValue: number | null;
    missingCostCount: number;
    topItems: Array<{
      id: string;
      skuId: string;
      skuCode: string;
      skuName: string;
      warehouseCode: string;
      warehouseName: string;
      excessUnits: number | null;
      excessValueAmount: number | null;
      classification: ExcessClassification;
      currencyCode: string;
    }>;
  };
  salesTrend: DashboardSalesTrend;
  supplierAndInboundWarnings: Array<{
    id: string;
    kind: "OVERDUE_PO" | "UNCONFIRMED_URGENT_PO" | "ALERT";
    severity: PriorityBand;
    referenceNumber: string;
    message: string;
    warehouseCode: string | null;
    skuCode: string | null;
  }>;
  recentRecommendationActions: Array<{
    id: string;
    recommendationId: string;
    recommendationSummary: string;
    recommendationType: RecommendationType;
    status: RecommendationActionStatus;
    actorName: string | null;
    note: string | null;
    actedAt: string;
  }>;
  dataFreshnessAndQuality: {
    latestInventorySnapshotAt: string | null;
    oldestInventorySnapshotAt: string | null;
    latestSalesDate: string | null;
    openReconciliationConflictsCount: number;
    importJobsWithErrorsCount: number;
    missingUnitCostSkusCount: number;
    missingSalesHistoryPositionsCount: number;
    lastCalculationRunAt: string | null;
    warnings: Array<{ code: string; message: string; href: string }>;
  };
}

// ============================================================================
// STAGE 14: EXECUTION TRACKING & OUTCOME MEASUREMENT
// ============================================================================

export interface RecommendationOutcomeItem {
  id: string;
  organizationId: string;
  recommendationId: string;
  recommendationType: RecommendationType;
  recommendationSummary: string;
  lifecycleStatus: RecommendationLifecycleStatus;
  priorityBand: PriorityBand;
  skuId: string | null;
  skuCode: string | null;
  skuName: string | null;
  warehouseId: string | null;
  warehouseCode: string | null;
  sourceWarehouseCode: string | null;
  supplierName: string | null;
  purchaseOrderId: string | null;
  purchaseOrderNumber: string | null;
  purchaseOrderStatus: string | null;
  stockTransferId: string | null;
  stockTransferNumber: string | null;
  stockTransferStatus: string | null;
  impactStage: ImpactMeasurementStage;
  suggestedQty: number | null;
  originalRecommendedQty: number | null;
  editedQty: number | null;
  approvedQty: number | null;
  draftQty: number | null;
  actualExecutedQty: number | null;
  confirmedQty: number | null;
  receivedQty: number | null;
  discrepancyQty: number | null;
  expectedDate: string | null;
  actualDate: string | null;
  delayDays: number | null;
  finalExecutionStatus: string;
  baselineAvailableQty: number | null;
  baselineDailyDemand: number | null;
  baselineStockCoverDays: number | null;
  baselineUnitCost: number | null;
  currencyCode: string;
  estimatedOpportunityValue: number | null;
  realisedImpactValue: number | null;
  measurementRuleVersion: string;
  measurementExplanation: string;
  verificationWarnings: Array<{ code: string; message: string }>;
  customerNotes: string | null;
  customerEvidenceRef: string | null;
  attribution: {
    createdByName: string | null;
    createdAt: string;
    reviewedByName: string | null;
    reviewedAt: string | null;
    editedByName: string | null;
    editedAt: string | null;
    approvedByName: string | null;
    approvedAt: string | null;
    rejectedByName: string | null;
    rejectedAt: string | null;
    rejectionReason: string | null;
    completedByName: string | null;
    completedAt: string | null;
    completionNote: string | null;
  };
  measuredAt: string;
}

export interface ExecutionOutcomeSummaryStats {
  currencyCode: string;
  totalTrackedCount: number;
  byImpactStage: {
    ESTIMATED_OPPORTUNITY: number;
    APPROVED_ACTION: number;
    EXECUTED_ACTION: number;
    REALISED_IMPACT: number;
    UNVERIFIED_IMPACT: number;
  };
  estimatedOpportunityTotal: number | null;
  approvedValueTotal: number | null;
  executedValueTotal: number | null;
  realisedImpactTotal: number | null;
  purchaseExecutionStats: {
    totalLinkedPos: number;
    partialReceiptsCount: number;
    fullyReceivedCount: number;
    cancelledCount: number;
    delayedPosCount: number;
    averageDelayDays: number | null;
  };
  transferExecutionStats: {
    totalLinkedTransfers: number;
    dispatchedCount: number;
    receivedCount: number;
    discrepancyCount: number;
    cancelledCount: number;
  };
}

// ============================================================================
// STAGE 15: AI DECISION ASSISTANT
// ============================================================================

export interface AssistantCitation {
  entityType: "SKU" | "WAREHOUSE" | "RECOMMENDATION" | "PURCHASE_ORDER" | "REPORT";
  id: string;
  label: string;
  href: string;
}

export interface AssistantSupportingMetric {
  label: string;
  value: string;
  context?: string;
}

export interface AssistantToolCallRecord {
  toolName: string;
  argumentsSummary: Record<string, unknown>;
  recordCount: number;
  dataTimestamp: string | null;
}

export interface AssistantMessageItem {
  id: string;
  conversationId: string;
  role: "USER" | "ASSISTANT";
  content: string;
  intent: AssistantIntent | null;
  toolCalls: AssistantToolCallRecord[];
  citations: AssistantCitation[];
  supportingValues: AssistantSupportingMetric[];
  recommendedAction: string | null;
  calculationExplanation: string | null;
  dataTimestamp: string | null;
  assumptions: string[];
  warnings: string[];
  providerUsed: string | null;
  createdAt: string;
}

export interface AssistantConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
  createdAt: string;
  lastMessagePreview: string | null;
}

export interface AssistantConversationDetail {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: AssistantMessageItem[];
}

export interface AssistantSuggestedQuestion {
  id: string;
  intent: AssistantIntent;
  question: string;
  category: string;
}

// ============================================================================
// STAGE 16: ALERTS, REPORTS & OPERATIONAL MONITORING
// ============================================================================

export interface InventoryAlertItem {
  id: string;
  organizationId: string;
  issueKey: string | null;
  alertType: string;
  severity: PriorityBand;
  status: InventoryAlertStatus;
  skuId: string | null;
  skuCode: string | null;
  skuName: string | null;
  warehouseId: string | null;
  warehouseCode: string | null;
  warehouseName: string | null;
  supplierId: string | null;
  supplierName: string | null;
  purchaseOrderId: string | null;
  purchaseOrderNumber: string | null;
  assignedToUserId: string | null;
  assignedToName: string | null;
  acknowledgedByName: string | null;
  acknowledgedAt: string | null;
  resolvedByName: string | null;
  resolvedAt: string | null;
  dismissedReason: string | null;
  reopenedCount: number;
  message: string;
  recommendedAction: string | null;
  evidence: Record<string, unknown>;
  sourceData: Record<string, unknown>;
  relatedPath: string;
  actions: Array<{
    id: string;
    action: string;
    actorName: string | null;
    note: string | null;
    actedAt: string;
  }>;
  lastEvaluatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AlertsSummaryStats {
  totalOpen: number;
  totalAcknowledged: number;
  totalResolved: number;
  totalDismissed: number;
  criticalOpen: number;
  highOpen: number;
  externalNotificationsEnabled: boolean;
  externalNotificationsNotice: string;
}

export interface ReportDefinitionMeta {
  reportType: ReportType;
  title: string;
  description: string;
  primaryRoute: string;
  columns: Array<{ key: string; label: string }>;
}

export interface ReportPreviewResponse {
  reportType: ReportType;
  title: string;
  description: string;
  generatedAt: string;
  organizationName: string;
  currencyCode: string;
  timezone: string;
  dataDates: {
    latestInventorySnapshotAt: string | null;
    latestSalesDate: string | null;
    lastCalculationRunAt: string | null;
  };
  filtersApplied: Record<string, string | null>;
  columns: Array<{ key: string; label: string }>;
  rows: Array<Record<string, string | number | boolean | null>>;
  totalRows: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface OperationalMonitoringStatus {
  generatedAt: string;
  lastSuccessfulInventoryImportAt: string | null;
  lastSuccessfulInventoryImportFile: string | null;
  lastSalesDate: string | null;
  lastInventorySnapshotAt: string | null;
  failedImportsCount: number;
  recentFailedImports: Array<{
    id: string;
    datasetType: string;
    fileName: string;
    status: string;
    errorRows: number;
    createdAt: string;
  }>;
  staleDatasets: Array<{
    dataset: string;
    lastTimestamp: string | null;
    ageHours: number | null;
    isStale: boolean;
    thresholdHours: number;
  }>;
  unresolvedMappingIssues: {
    unmappedSkuAliases: number;
    unmappedWarehouseAliases: number;
    openReconciliationConflicts: number;
  };
  backgroundQueueHealth: {
    status: "CONNECTED" | "UNAVAILABLE";
    queues: Array<{
      name: string;
      waiting: number;
      active: number;
      failed: number;
      delayed: number;
    }>;
    note: string;
  };
}

// ---------------------------------------------------------------------------
// Data readiness (GET /data-readiness)
//
// A plain-language answer to "what does Predixa still need from me?". Mirrors
// DataReadinessResult in @aii/database/readiness; every field is read from
// committed rows, and a missing input is reported as missing, never as zero.
// ---------------------------------------------------------------------------

export type ReadinessLevel = "READY" | "PARTIAL" | "MISSING";

export interface ReadinessBlocker {
  code: string;
  title: string;
  detail: string;
  actionLabel: string;
  actionHref: string;
  severity: "BLOCKING" | "DEGRADED";
}

export interface DataReadinessSummary {
  organizationId: string;
  calculatedAt: string;
  overall: ReadinessLevel;
  canForecast: boolean;
  stock: {
    level: ReadinessLevel;
    lastSnapshotAt: string | null;
    snapshotAgeHours: number | null;
    positionCount: number;
    warehouseCount: number;
    skuCount: number;
    openConflictCount: number;
    hasSourcePriority: boolean;
    sourceSystemCount: number;
  };
  sales: {
    level: ReadinessLevel;
    firstSalesDate: string | null;
    lastSalesDate: string | null;
    daysSpanned: number | null;
    daysWithSales: number;
    monthsSpanned: number | null;
    skusWithSales: number;
    totalActiveSkus: number;
    skusWithoutSales: number;
    minHistoryDaysRequired: number;
    freshnessGapDays: number | null;
  };
  masters: {
    level: ReadinessLevel;
    skuCount: number;
    warehouseCount: number;
    supplierCount: number;
    productCount: number;
    skusLinkedToProduct: number;
    skusWithUnitCost: number;
    suppliersWithLeadTime: number;
  };
  calculations: {
    level: ReadinessLevel;
    lastRunAt: string | null;
    lastRunStatus: string | null;
    isStale: boolean;
    staleReason: string | null;
  };
  blockers: ReadinessBlocker[];
}
