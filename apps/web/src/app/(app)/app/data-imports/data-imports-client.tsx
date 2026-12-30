"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from "react";
import {
  ALLOWED_UPLOAD_EXTENSIONS,
  DATASET_SPECS,
  DATASET_TYPES,
  IMPORT_BATCH_STATUSES,
  MAX_UPLOAD_SIZE_BYTES,
  SOURCE_SYSTEM_TYPES,
  describeMappingGaps,
  findDuplicateTargetMappings,
  type DataReadinessSummary,
  type DatasetType,
  type ImportBatchStatus,
  type ImportJobSummary,
  type ImportUploadInspection,
  type ImportValidationResult,
  type PaginatedResult,
  type SavedImportMappingItem,
  type SourceSystemType,
} from "@aii/shared";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FolderUp,
  RotateCcw,
  Trash2,
  Search,
  ShieldAlert,
  Upload,
} from "lucide-react";
import { PageHeader } from "@/components/app/not-implemented-panel";
import { useAppSession } from "@/components/app/session-provider";
import {
  ImportResultsPanel,
  triggerCsvDownload,
} from "@/components/imports/import-results-panel";
import {
  ImportStatusBadge,
  MappingConfidenceBadge,
} from "@/components/imports/import-status-badge";
import {
  ApiError,
  apiDownloadText,
  apiRequest,
  isAbortError,
} from "@/lib/api-client";

const SOURCE_SYSTEM_LABELS: Record<SourceSystemType, string> = {
  FILE_UPLOAD: "Manual CSV / Excel Export",
  SHOPIFY: "Shopify Storefront",
  AMAZON_IN: "Amazon India / FBA",
  FLIPKART: "Flipkart Seller / FBF",
  UNICOMMERCE: "Unicommerce WMS / OMS",
  EASYECOM: "EasyEcom OMS / WMS",
  ZOHO_BOOKS: "Zoho Books",
  TALLY: "Tally Accounting",
  CUSTOM_ERP: "Custom ERP / Warehouse Report",
};

/**
 * Uploads grouped the way an operator thinks about them, rather than by the
 * nine internal dataset types. Each tab pins the report type so a sales file
 * cannot be filed as a stock snapshot by accident.
 */
const IMPORT_TABS = [
  {
    id: "stock",
    label: "Stock on hand",
    blurb:
      "Today's quantities by SKU and warehouse. Upload this whenever stock changes.",
    types: ["INVENTORY_SNAPSHOT"],
  },
  {
    id: "sales",
    label: "Sales history",
    blurb:
      "The last 3 to 6 months of sales. This is what forecasting, days of cover and inventory health are built from.",
    types: ["SALES_HISTORY"],
  },
  {
    id: "masters",
    label: "Products & places",
    blurb:
      "Your SKU list, warehouses and suppliers. Upload these first — stock and sales files are matched against them.",
    types: ["SKUS", "WAREHOUSES", "SUPPLIERS", "PRODUCT_COSTS"],
  },
  {
    id: "inbound",
    label: "Inbound & transfers",
    blurb:
      "Purchase orders, goods receipts and stock transfers, so incoming stock is counted once and only once.",
    types: ["PURCHASE_ORDERS", "GOODS_RECEIPTS", "STOCK_TRANSFERS"],
  },
] as const satisfies ReadonlyArray<{
  id: string;
  label: string;
  blurb: string;
  types: readonly DatasetType[];
}>;

type ImportTabId = (typeof IMPORT_TABS)[number]["id"];

function tabForDatasetType(type: DatasetType): ImportTabId {
  const match = IMPORT_TABS.find((tab) =>
    (tab.types as readonly DatasetType[]).includes(type),
  );
  return match?.id ?? "stock";
}

/**
 * Column names that mean "this file is sales", used only to warn the operator
 * when a file looks like it belongs on a different tab. It never reclassifies
 * the file on its own.
 */
const SALES_SHAPED_HEADERS = [
  "order date",
  "orderdate",
  "sale date",
  "saledate",
  "invoice date",
  "units sold",
  "unitssold",
  "qty sold",
  "quantity sold",
  "net revenue",
  "order id",
  "order number",
  "order no",
];

const STOCK_SHAPED_HEADERS = [
  "on hand",
  "onhand",
  "available",
  "closing stock",
  "stock on hand",
  "reserved",
  "damaged",
  "blocked",
  "in transit",
  "intransit",
];

function looksLike(
  headers: readonly string[],
  needles: readonly string[],
): number {
  const normalised = headers.map((h) => h.trim().toLowerCase());
  return needles.filter((n) => normalised.some((h) => h.includes(n))).length;
}

function defaultSnapshotLocalInput(): string {
  const now = new Date();
  const offsetMinutes = now.getTimezoneOffset();
  const local = new Date(now.getTime() - offsetMinutes * 60_000);
  return local.toISOString().slice(0, 16);
}

/** What the API returns for a column it could not name deterministically. */
interface AssistedMapping {
  header: string;
  suggestedField: string | null;
  reason: string;
}

/** Human label for a field key, falling back to the key itself. */
function fieldLabel(datasetType: DatasetType, key: string | null): string {
  if (!key) return "Ignore / Unmapped";
  const field = DATASET_SPECS[datasetType].fields.find((f) => f.key === key);
  return field ? field.label : key;
}

export function DataImportsClient({
  initialDatasetType,
}: {
  initialDatasetType: DatasetType;
}) {
  const { user } = useAppSession();
  const role = user?.activeOrganization?.role ?? "VIEWER";
  const canEdit = role === "OWNER" || role === "ADMIN" || role === "MANAGER";

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragActive, setDragActive] = useState(false);

  // Selected workflow parameters. Deep links such as
  // /app/data-imports?tab=sales open on the right tab, so the "Upload sales
  // history" buttons elsewhere in the app land in one click. Read once, at
  // mount, from the URL the server already resolved.
  const [datasetType, setDatasetType] = useState<DatasetType>(
    () => initialDatasetType,
  );
  const [readiness, setReadiness] = useState<DataReadinessSummary | null>(null);
  const [sourceSystemType, setSourceSystemType] =
    useState<SourceSystemType>("FILE_UPLOAD");
  const [sourceSystemName, setSourceSystemName] = useState("");
  const [snapshotAtLocal, setSnapshotAtLocal] = useState(
    defaultSnapshotLocalInput,
  );
  const [selectedSheet, setSelectedSheet] = useState("");
  const [deletingJobId, setDeletingJobId] = useState<string | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [assistedMappings, setAssistedMappings] = useState<AssistedMapping[]>([]);

  // Active inspection / mapping / validation / result states
  const [inspection, setInspection] = useState<ImportUploadInspection | null>(
    null,
  );
  const [columnMap, setColumnMap] = useState<Record<string, string>>({});
  const [confirmAmbiguous, setConfirmAmbiguous] = useState(false);
  const [saveMappingName, setSaveMappingName] = useState("");
  const [saveMappingAsDefault, setSaveMappingAsDefault] = useState(false);
  const [savedMappings, setSavedMappings] = useState<SavedImportMappingItem[]>(
    [],
  );
  const [selectedSavedMappingId, setSelectedSavedMappingId] = useState("");

  const [validation, setValidation] = useState<ImportValidationResult | null>(
    null,
  );
  const [activeResultJob, setActiveResultJob] =
    useState<ImportJobSummary | null>(null);

  // Import history list
  const [history, setHistory] =
    useState<PaginatedResult<ImportJobSummary> | null>(null);
  const [historySearch, setHistorySearch] = useState("");
  const [historyTypeFilter, setHistoryTypeFilter] = useState<"" | DatasetType>(
    "",
  );
  const [historyStatusFilter, setHistoryStatusFilter] = useState<
    "" | ImportBatchStatus
  >("");
  const [historyPage, setHistoryPage] = useState(1);

  // Feedback / loading flags
  const [uploading, setUploading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [validating, setValidating] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const activeTab = tabForDatasetType(datasetType);
  const activeTabSpec =
    IMPORT_TABS.find((tab) => tab.id === activeTab) ?? IMPORT_TABS[0];

  const loadHistory = useCallback(
    async (signal?: AbortSignal) => {
      setLoadingHistory(true);
      try {
        const qs = new URLSearchParams({
          page: String(historyPage),
          pageSize: "10",
        });
        if (historySearch.trim()) qs.set("search", historySearch.trim());
        if (historyTypeFilter) qs.set("datasetType", historyTypeFilter);
        if (historyStatusFilter) qs.set("status", historyStatusFilter);

        const res = await apiRequest<PaginatedResult<ImportJobSummary>>(
          `/imports?${qs.toString()}`,
          { signal },
        );
        setHistory(res);
      } catch (err) {
        if (isAbortError(err)) return;
        setError(
          err instanceof ApiError
            ? err.message
            : "Failed to load import history.",
        );
      } finally {
        if (!signal?.aborted) setLoadingHistory(false);
      }
    },
    [historyPage, historySearch, historyStatusFilter, historyTypeFilter],
  );

  const loadReadiness = useCallback(async () => {
    try {
      setReadiness(await apiRequest<DataReadinessSummary>("/data-readiness"));
    } catch {
      // Readiness is advisory: a failure here must never block uploading.
      setReadiness(null);
    }
  }, []);

  const loadSavedMappings = useCallback(async (type: DatasetType) => {
    try {
      const res = await apiRequest<SavedImportMappingItem[]>(
        `/imports/mappings?datasetType=${type}`,
      );
      setSavedMappings(res);
    } catch {
      setSavedMappings([]);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadHistory(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadHistory, user?.activeOrganization?.organizationId]);

  useEffect(() => {
    void loadSavedMappings(datasetType);
  }, [datasetType, loadSavedMappings, user?.activeOrganization?.organizationId]);

  useEffect(() => {
    void loadReadiness();
  }, [loadReadiness, user?.activeOrganization?.organizationId]);

  const activeSpec = DATASET_SPECS[datasetType];

  const missingRequiredLabels = useMemo(() => {
    const mappedTargets = new Set(Object.values(columnMap).filter(Boolean));
    return activeSpec.fields
      .filter((f) => f.required && !mappedTargets.has(f.key))
      .map((f) => f.label);
  }, [activeSpec.fields, columnMap]);

  /**
   * Warns when the uploaded columns look like a different kind of report than
   * the tab it was dropped on — the mistake that filed a sales export as a
   * stock snapshot. Advisory only: the operator stays in control of the type.
   */
  const shapeMismatch = useMemo(() => {
    if (!inspection) return null;
    const headers = inspection.headers;
    if (headers.length === 0) return null;
    const salesScore = looksLike(headers, SALES_SHAPED_HEADERS);
    const stockScore = looksLike(headers, STOCK_SHAPED_HEADERS);

    if (datasetType === "INVENTORY_SNAPSHOT" && salesScore >= 2 && salesScore > stockScore) {
      return {
        suggestedTab: "sales" as ImportTabId,
        suggestedType: "SALES_HISTORY" as DatasetType,
        message:
          "This file has order and sales-date columns, which is the shape of a sales history export rather than a stock snapshot.",
      };
    }
    if (datasetType === "SALES_HISTORY" && stockScore >= 2 && stockScore > salesScore) {
      return {
        suggestedTab: "stock" as ImportTabId,
        suggestedType: "INVENTORY_SNAPSHOT" as DatasetType,
        message:
          "This file has on-hand and available columns, which is the shape of a stock snapshot rather than a sales history export.",
      };
    }
    return null;
  }, [datasetType, inspection]);

  const hasAmbiguousColumns = useMemo(() => {
    if (!inspection) return false;
    return (
      inspection.requiresAmbiguousConfirmation ||
      inspection.suggestions.some((s) => s.confidence === "AMBIGUOUS")
    );
  }, [inspection]);

  // Both of these read the live map, so they answer to the dropdowns as the
  // user changes them rather than to whatever the server first guessed.
  const duplicateTargets = useMemo(
    () => (inspection ? findDuplicateTargetMappings(datasetType, columnMap) : []),
    [inspection, datasetType, columnMap],
  );

  /** Headers the person has left unmapped, so help can be offered for them. */
  const unmappedHeaders = useMemo(
    () =>
      inspection
        ? inspection.headers.filter((h) => !columnMap[h] || columnMap[h] === "")
        : [],
    [inspection, columnMap],
  );

  const mappingGaps = useMemo(
    () => (inspection ? describeMappingGaps(datasetType, columnMap) : []),
    [inspection, datasetType, columnMap],
  );

  const applyInspectionResponse = useCallback(
    (res: ImportUploadInspection) => {
      setInspection(res);
      setDatasetType(res.importJob.datasetType);
      setSelectedSheet(res.selectedSheet ?? "");
      const initialMap: Record<string, string> = {};
      for (const s of res.suggestions) {
        if (s.targetField) {
          initialMap[s.sourceHeader] = s.targetField;
        }
      }
      setColumnMap(initialMap);
      setConfirmAmbiguous(false);
      setValidation(null);
      setActiveResultJob(null);
    },
    [],
  );

  async function handleFileUpload(file: File) {
    setError(null);
    setSuccess(null);

    const lowerName = file.name.toLowerCase();
    const hasAllowedExt = ALLOWED_UPLOAD_EXTENSIONS.some((ext) =>
      lowerName.endsWith(ext),
    );
    if (!hasAllowedExt) {
      setError("Only .xlsx and .csv spreadsheet files are supported.");
      return;
    }
    if (file.size === 0) {
      setError("Selected file is empty.");
      return;
    }
    if (file.size > MAX_UPLOAD_SIZE_BYTES) {
      setError("File exceeds the 25 MB maximum upload size.");
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("datasetType", datasetType);
      formData.append("sourceSystemType", sourceSystemType);
      if (sourceSystemName.trim()) {
        formData.append("sourceSystemName", sourceSystemName.trim());
      }

      const res = await apiRequest<ImportUploadInspection>("/imports/upload", {
        method: "POST",
        body: formData,
      });
      applyInspectionResponse(res);
      setSuccess(
        `Uploaded "${res.importJob.fileName}" (${res.importJob.totalRows} data rows detected). Review sheet and column mappings before importing.`,
      );
      await loadHistory();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to upload spreadsheet.",
      );
    } finally {
      setUploading(false);
    }
  }

  async function handleReanalyze(params: {
    nextDatasetType?: DatasetType;
    nextSheetName?: string;
    importMappingId?: string;
  }) {
    if (!inspection) return;
    setAnalyzing(true);
    setError(null);
    try {
      const targetType = params.nextDatasetType ?? datasetType;
      const res = await apiRequest<ImportUploadInspection>(
        `/imports/${inspection.importJob.id}/analyze`,
        {
          method: "POST",
          body: {
            datasetType: targetType,
            sheetName: params.nextSheetName ?? (selectedSheet || undefined),
            ...(params.importMappingId
              ? { importMappingId: params.importMappingId }
              : {}),
            sourceSystemType,
            sourceSystemName: sourceSystemName.trim() || undefined,
          },
        },
      );
      applyInspectionResponse(res);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to analyze selected worksheet/report configuration.",
      );
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleValidate() {
    if (!inspection) return;
    setValidating(true);
    setError(null);
    setSuccess(null);
    try {
      const snapshotIso = snapshotAtLocal
        ? new Date(snapshotAtLocal).toISOString()
        : undefined;
      const res = await apiRequest<ImportValidationResult>(
        `/imports/${inspection.importJob.id}/validate`,
        {
          method: "POST",
          body: {
            datasetType,
            sheetName: selectedSheet || undefined,
            sourceSystemType,
            sourceSystemName: sourceSystemName.trim() || undefined,
            snapshotAt: snapshotIso,
            columnMap,
          },
        },
      );
      setValidation(res);
      setSuccess(
        `Validation complete: ${res.validRows} valid rows, ${res.errorRows} rejected rows, ${res.warningRows} warnings.`,
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Validation request failed.",
      );
    } finally {
      setValidating(false);
    }
  }

  async function handleConfirmImport() {
    if (!inspection) return;
    setConfirming(true);
    setError(null);
    setSuccess(null);
    try {
      const snapshotIso = snapshotAtLocal
        ? new Date(snapshotAtLocal).toISOString()
        : undefined;
      const resultJob = await apiRequest<ImportJobSummary>(
        `/imports/${inspection.importJob.id}/confirm`,
        {
          method: "POST",
          body: {
            datasetType,
            sheetName: selectedSheet || undefined,
            sourceSystemType,
            sourceSystemName: sourceSystemName.trim() || undefined,
            snapshotAt: snapshotIso,
            columnMap,
            confirmAmbiguousMappings: confirmAmbiguous,
            saveMappingName: saveMappingName.trim() || undefined,
            saveMappingAsDefault: saveMappingName.trim()
              ? saveMappingAsDefault
              : undefined,
          },
        },
      );
      setActiveResultJob(resultJob);
      setInspection(null);
      setValidation(null);
      setSaveMappingName("");
      setSuccess(
        resultJob.status === "QUEUED" || resultJob.status === "PROCESSING"
          ? "Import confirmed and queued for background processing."
          : `Import processed (${resultJob.status}).`,
      );
      await Promise.all([
        loadHistory(),
        loadSavedMappings(datasetType),
        loadReadiness(),
      ]);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to confirm and run import.",
      );
    } finally {
      setConfirming(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setDragActive(false);
    if (!canEdit) return;
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void handleFileUpload(file);
    }
  }

  async function handleDownloadHistoryFailedCsv(job: ImportJobSummary) {
    setError(null);
    try {
      const res = await apiDownloadText(`/imports/${job.id}/failed-rows.csv`);
      triggerCsvDownload(res.fileName ?? `${job.id}-failed-rows.csv`, res.text);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to download failed rows CSV.",
      );
    }
  }

  async function handleSuggestColumns() {
    if (!inspection) return;
    setSuggesting(true);
    setError(null);
    try {
      const res = await apiRequest<{
        suggestions: AssistedMapping[];
        available: boolean;
      }>(`/imports/${inspection.importJob.id}/suggest-columns`, {
        method: "POST",
        body: {
          datasetType,
          sheetName: selectedSheet || undefined,
          headers: unmappedHeaders,
        },
      });
      setAssistedMappings(res.suggestions);
      if (res.suggestions.length === 0) {
        setSuccess(
          res.available
            ? "No confident match for those columns — map any you need by hand."
            : "Column suggestions are switched off. Map the columns you need by hand.",
        );
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not work out what those columns are.",
      );
    } finally {
      setSuggesting(false);
    }
  }

  async function handleDeleteHistoryJob(job: ImportJobSummary) {
    const ok = window.confirm(
      `Delete "${job.fileName}"?\n\nThis removes the file and every number it added — ${String(job.validRows)} accepted row(s). Stock and demand will be recalculated without it. This cannot be undone.`,
    );
    if (!ok) return;

    setError(null);
    setSuccess(null);
    setDeletingJobId(job.id);
    try {
      await apiRequest(`/imports/${job.id}`, { method: "DELETE" });
      if (activeResultJob?.id === job.id) setActiveResultJob(null);
      if (inspection?.importJob.id === job.id) {
        setInspection(null);
        setValidation(null);
      }
      setSuccess(`Deleted "${job.fileName}" and everything it added.`);
      await Promise.all([loadHistory(), loadReadiness()]);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not delete this import.",
      );
    } finally {
      setDeletingJobId(null);
    }
  }

  async function handleRetryHistoryJob(job: ImportJobSummary) {
    setError(null);
    setSuccess(null);
    try {
      const updated = await apiRequest<ImportJobSummary>(
        `/imports/${job.id}/retry`,
        {
          method: "POST",
          body: {},
        },
      );
      setActiveResultJob(updated);
      setInspection(null);
      setSuccess(`Re-triggered "${job.fileName}" safely.`);
      await loadHistory();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Retry failed.");
    }
  }

  const currentStepNumber = activeResultJob
    ? 5
    : validation
      ? 4
      : inspection
        ? 3
        : 1;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Data Imports"
        description="Upload XLSX or CSV reports, inspect sheets and column confidence, review row-level validation warnings, and import cleanly with full source isolation."
      />

      {!canEdit ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-400">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Your active role ({role}) is read-only for data imports. You can
            inspect past import history, validation issues, and download failed
            rows, while Owner, Admin, or Manager access is required to upload
            and confirm new reports.
          </span>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {success ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-400"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{success}</span>
        </div>
      ) : null}

      {/* What kind of file am I uploading? One tab per real-world answer. */}
      <div className="rounded-xl border border-(--border) bg-(--surface) p-2">
        <div
          role="tablist"
          aria-label="What are you uploading?"
          className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4"
        >
          {IMPORT_TABS.map((tab) => {
            const selected = tab.id === activeTab;
            const ready =
              tab.id === "sales"
                ? readiness?.sales.level
                : tab.id === "stock"
                  ? readiness?.stock.level
                  : tab.id === "masters"
                    ? readiness?.masters.level
                    : undefined;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                disabled={Boolean(inspection) || Boolean(activeResultJob)}
                onClick={() => {
                  setDatasetType(tab.types[0]);
                  setError(null);
                  setSuccess(null);
                }}
                className={`rounded-lg px-3 py-2.5 text-left transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60 ${
                  selected
                    ? "bg-(--accent-primary) text-white"
                    : "bg-(--surface-subtle) text-(--foreground-muted) hover:bg-(--surface-strong) hover:text-(--foreground)"
                }`}
              >
                <span className="flex items-center gap-2 text-sm font-semibold">
                  {tab.label}
                  {ready === "MISSING" ? (
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        selected
                          ? "bg-white/20 text-white"
                          : "bg-rose-500/15 text-rose-400"
                      }`}
                    >
                      Needed
                    </span>
                  ) : ready === "READY" ? (
                    <CheckCircle2
                      className={`h-3.5 w-3.5 ${selected ? "text-white" : "text-emerald-400"}`}
                      aria-label="Uploaded"
                    />
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
        <p className="px-3 pb-1 pt-2 text-xs text-(--foreground-subtle)">
          {activeTabSpec.blurb}
        </p>
      </div>

      {/* A stock file states today's position, so it replaces the last one
          rather than adding to it. Saying so here prevents the "my totals keep
          growing" surprise. */}
      {activeTab === "stock" ? (
        <div className="rounded-xl border border-(--border) bg-(--surface) p-5">
          <h2 className="text-sm font-semibold text-(--foreground)">
            A new stock file replaces the last one
          </h2>
          <p className="mt-2 text-xs text-(--foreground-muted)">
            Stock numbers are not added up across uploads. When you upload a newer
            file from the same source, it becomes the current picture: every
            quantity comes from that file, and a SKU and warehouse that the file
            does not mention is treated as no longer reported, not as the old
            number.
          </p>
          <p className="mt-2 text-xs text-(--foreground-subtle)">
            Files from a different source are kept separate, because a second
            system reporting its own warehouses is not a replacement for the
            first. If one source has been retired, deactivate it in
            Reconciliation so its numbers stop counting.
          </p>
        </div>
      ) : null}

      {/* Sales coverage: what history exists, and whether it is enough to forecast from. */}
      {activeTab === "sales" && readiness ? (
        <div className="rounded-xl border border-(--border) bg-(--surface) p-5">
          <h2 className="text-sm font-semibold text-(--foreground)">
            Sales history you have so far
          </h2>
          {readiness.sales.skusWithSales === 0 ? (
            <p className="mt-2 text-sm text-(--foreground-muted)">
              No sales history has been uploaded yet. Until it is, Predixa
              reports every product as{" "}
              <span className="font-medium text-(--foreground)">
                no forecast available
              </span>{" "}
              rather than guessing demand — that is why the dashboard looks
              empty. Upload at least{" "}
              {readiness.sales.minHistoryDaysRequired} days, and 3 to 6 months
              if you have it.
            </p>
          ) : (
            <>
              <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  {
                    label: "Covers",
                    value:
                      readiness.sales.daysSpanned === null
                        ? "—"
                        : `${String(readiness.sales.daysSpanned)} days`,
                    note:
                      readiness.sales.firstSalesDate &&
                      readiness.sales.lastSalesDate
                        ? `${readiness.sales.firstSalesDate} to ${readiness.sales.lastSalesDate}`
                        : null,
                  },
                  {
                    label: "Days with sales",
                    value: String(readiness.sales.daysWithSales),
                    note: "Dates that carry at least one row",
                  },
                  {
                    label: "Products covered",
                    value: `${String(readiness.sales.skusWithSales)} of ${String(readiness.sales.totalActiveSkus)}`,
                    note:
                      readiness.sales.skusWithoutSales > 0
                        ? `${String(readiness.sales.skusWithoutSales)} have no history`
                        : "Every active product",
                  },
                  {
                    label: "Enough to forecast",
                    value: readiness.canForecast ? "Yes" : "Not yet",
                    note: `${String(readiness.sales.minHistoryDaysRequired)} days minimum`,
                  },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-lg border border-(--border) bg-(--surface-subtle) px-3 py-2.5"
                  >
                    <dt className="text-[11px] font-medium uppercase tracking-wide text-(--foreground-subtle)">
                      {stat.label}
                    </dt>
                    <dd className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-(--foreground)">
                      {stat.value}
                    </dd>
                    {stat.note ? (
                      <dd className="text-[11px] text-(--foreground-subtle)">
                        {stat.note}
                      </dd>
                    ) : null}
                  </div>
                ))}
              </dl>
              {readiness.sales.freshnessGapDays !== null &&
              readiness.sales.freshnessGapDays > 45 ? (
                <p className="mt-3 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-400">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    The newest sales row is{" "}
                    {readiness.sales.freshnessGapDays} days old, so recent
                    demand is not reflected in any forecast. Upload a fresher
                    export to bring it up to date.
                  </span>
                </p>
              ) : null}
            </>
          )}
          <p className="mt-3 text-xs text-(--foreground-subtle)">
            Re-uploading an overlapping period will not double-count: the newer
            file wins. A row matching an existing SKU, warehouse, channel, date
            and order replaces the one already held, and the result screen says
            how many rows were replaced.
          </p>
        </div>
      ) : null}

      {/* Step progress bar */}
      <ol className="grid grid-cols-2 gap-2 rounded-xl border border-(--border) bg-(--surface) p-3 text-xs sm:grid-cols-5">
        {[
          { step: 1, title: "1. Upload File" },
          { step: 2, title: "2. Sheet & Preview" },
          { step: 3, title: "3. Map Columns" },
          { step: 4, title: "4. Validate & Warnings" },
          { step: 5, title: "5. Process & Results" },
        ].map((item) => {
          const active = currentStepNumber === item.step;
          const completed = currentStepNumber > item.step;
          return (
            <li
              key={item.step}
              /* Where you are is the brand accent; what you have finished is
                 green. Using green for both made the current step read as
                 another completed one. */
              className={`rounded-lg px-3 py-2 font-medium ${
                active
                  ? "bg-(--accent-primary) text-white"
                  : completed
                    ? "bg-emerald-500/10 text-emerald-400"
                    : "bg-(--surface-subtle) text-(--foreground-subtle)"
              }`}
            >
              {item.title}
            </li>
          );
        })}
      </ol>

      {/* Step 1: Upload & source configuration */}
      {!inspection && !activeResultJob ? (
        <div className="space-y-5 rounded-xl border border-(--border) bg-(--surface) p-5">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="import-report-type"
                className="block text-xs font-medium text-(--foreground-muted)"
              >
                Report Type
              </label>
              <select
                id="import-report-type"
                value={datasetType}
                onChange={(e) => setDatasetType(e.target.value as DatasetType)}
                disabled={
                  !canEdit || uploading || activeTabSpec.types.length === 1
                }
                className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-3 py-2 text-sm text-(--foreground) disabled:opacity-70"
              >
                {activeTabSpec.types.map((dt) => (
                  <option key={dt} value={dt}>
                    {DATASET_SPECS[dt].label}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[11px] text-(--foreground-subtle)">
                {activeSpec.description}
              </p>
            </div>

            <div>
              <label
                htmlFor="import-source-type"
                className="block text-xs font-medium text-(--foreground-muted)"
              >
                Source System Type
              </label>
              <select
                id="import-source-type"
                value={sourceSystemType}
                onChange={(e) =>
                  setSourceSystemType(e.target.value as SourceSystemType)
                }
                disabled={!canEdit || uploading}
                className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-3 py-2 text-sm text-(--foreground)"
              >
                {SOURCE_SYSTEM_TYPES.map((st) => (
                  <option key={st} value={st}>
                    {SOURCE_SYSTEM_LABELS[st]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="import-source-name"
                className="block text-xs font-medium text-(--foreground-muted)"
              >
                Source Report Label (Optional)
              </label>
              <input
                id="import-source-name"
                type="text"
                placeholder="e.g. Unicommerce WMS or Amazon FC"
                value={sourceSystemName}
                onChange={(e) => setSourceSystemName(e.target.value)}
                disabled={!canEdit || uploading}
                className="mt-1 w-full rounded-lg border border-(--border) px-3 py-2 text-sm text-(--foreground)"
              />
            </div>

            <div>
              <label
                htmlFor="import-snapshot-at"
                className="block text-xs font-medium text-(--foreground-muted)"
              >
                Default Snapshot / Report Time
              </label>
              <input
                id="import-snapshot-at"
                type="datetime-local"
                value={snapshotAtLocal}
                onChange={(e) => setSnapshotAtLocal(e.target.value)}
                disabled={!canEdit || uploading}
                className="mt-1 w-full rounded-lg border border-(--border) px-3 py-2 text-sm text-(--foreground)"
              />
            </div>
          </div>

          {datasetType === "INVENTORY_SNAPSHOT" ? (
            <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-xs text-sky-400">
              <strong>Source Isolation Notice:</strong> Inventory reports from
              different sources (such as Amazon Fulfillment Center vs
              Unicommerce WMS) can overlap. Each upload preserves its own source
              system, snapshot timestamp, and distinct stock buckets without
              adding pools together automatically.
            </div>
          ) : null}

          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (canEdit) setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
              dragActive
                ? "border-(--accent-primary) bg-(--accent-primary-soft)"
                : "border-(--border-strong) bg-(--surface-subtle)/70"
            }`}
          >
            <FolderUp className="h-9 w-9 text-emerald-400" />
            <p className="mt-3 text-sm font-medium text-(--foreground)">
              {uploading
                ? "Uploading and inspecting file..."
                : "Drag and drop your Excel (.xlsx) or CSV (.csv) report here"}
            </p>
            <p className="mt-1 text-xs text-(--foreground-subtle)">
              Maximum file size: 25 MB. First 15 rows will be previewed before
              any data is written.
            </p>

            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.csv"
              aria-label="Upload spreadsheet file"
              disabled={!canEdit || uploading}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  void handleFileUpload(f);
                }
                e.currentTarget.value = "";
              }}
              className="sr-only"
            />
            <button
              type="button"
              disabled={!canEdit || uploading}
              onClick={() => fileInputRef.current?.click()}
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-(--accent-primary) px-4 py-2 text-sm font-medium text-white hover:bg-(--accent-primary) disabled:cursor-not-allowed disabled:opacity-50 transition-colors duration-150"
            >
              <Upload className="h-4 w-4" />
              {uploading ? "Uploading..." : "Choose XLSX or CSV File"}
            </button>
          </div>
        </div>
      ) : null}

      {/* Steps 2-4: Inspection, Sheet Selector, Preview, Column Mapping & Dry-Run Validation */}
      {inspection ? (
        <div className="space-y-5">
          <div className="rounded-xl border border-(--border) bg-(--surface) p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <FileSpreadsheet className="h-5 w-5 text-emerald-400" />
                  <h2 className="text-base font-semibold text-(--foreground)">
                    {inspection.importJob.fileName}
                  </h2>
                  <ImportStatusBadge status={inspection.importJob.status} />
                </div>
                <p className="mt-1 text-xs text-(--foreground-subtle)">
                  Detected {inspection.importJob.totalRows} data rows ·{" "}
                  {inspection.headers.length} columns
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setInspection(null);
                  setValidation(null);
                }}
                className="rounded-lg border border-(--border) px-3 py-1.5 text-xs font-medium text-(--foreground-muted) hover:bg-(--surface-subtle) transition-colors duration-150"
              >
                Cancel &amp; Upload Another File
              </button>
            </div>

            {shapeMismatch ? (
              <div className="mt-4 flex flex-wrap items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-400">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="min-w-[16rem] flex-1">
                  <strong>Check the report type:</strong> {shapeMismatch.message}{" "}
                  Importing it under the wrong type would put the numbers in the
                  wrong place, so switch it if that is what this file is.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const nextType = shapeMismatch.suggestedType;
                    setDatasetType(nextType);
                    setColumnMap({});
                    void handleReanalyze({ nextDatasetType: nextType });
                  }}
                  className="rounded-lg border border-amber-500/40 px-3 py-1.5 font-medium text-amber-300 hover:bg-amber-500/15 transition-colors duration-150"
                >
                  Switch to {DATASET_SPECS[shapeMismatch.suggestedType].label}
                </button>
              </div>
            ) : null}

            {inspection.duplicateFileWarning ? (
              <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-400">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  <strong>Duplicate File Detected:</strong> An identical file
                  checksum for this report type was already imported as{" "}
                  <code>{inspection.duplicateFileWarning.fileName}</code> on{" "}
                  {new Date(
                    inspection.duplicateFileWarning.createdAt,
                  ).toLocaleString()}
                  . Snapshot and daily-sales keys will prevent duplicate
                  quantities.
                </span>
              </div>
            ) : null}

            {/* Report type, XLSX sheet selector, source system & saved mapping selectors */}
            <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              <div>
                <label
                  htmlFor="active-report-type"
                  className="block text-xs font-medium text-(--foreground-muted)"
                >
                  Report Type
                </label>
                <select
                  id="active-report-type"
                  value={datasetType}
                  disabled={analyzing}
                  onChange={(e) => {
                    const nextType = e.target.value as DatasetType;
                    setDatasetType(nextType);
                    setSelectedSavedMappingId("");
                    void handleReanalyze({ nextDatasetType: nextType });
                  }}
                  className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-3 py-2 text-sm text-(--foreground)"
                >
                  {DATASET_TYPES.map((dt) => (
                    <option key={dt} value={dt}>
                      {DATASET_SPECS[dt].label}
                    </option>
                  ))}
                </select>
              </div>

              {inspection.sheets.length > 0 ? (
                <div>
                  <label
                    htmlFor="active-xlsx-sheet"
                    className="block text-xs font-medium text-(--foreground-muted)"
                  >
                    Excel Worksheet
                  </label>
                  <select
                    id="active-xlsx-sheet"
                    value={selectedSheet}
                    disabled={analyzing}
                    onChange={(e) => {
                      const nextSheet = e.target.value;
                      setSelectedSheet(nextSheet);
                      void handleReanalyze({ nextSheetName: nextSheet });
                    }}
                    className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-3 py-2 text-sm text-(--foreground)"
                  >
                    {inspection.sheets.map((sheet) => (
                      <option key={sheet} value={sheet}>
                        {sheet}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              <div>
                <label
                  htmlFor="active-source-type"
                  className="block text-xs font-medium text-(--foreground-muted)"
                >
                  Source System
                </label>
                <select
                  id="active-source-type"
                  value={sourceSystemType}
                  onChange={(e) =>
                    setSourceSystemType(e.target.value as SourceSystemType)
                  }
                  className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-3 py-2 text-sm text-(--foreground)"
                >
                  {SOURCE_SYSTEM_TYPES.map((st) => (
                    <option key={st} value={st}>
                      {SOURCE_SYSTEM_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="saved-mapping-select"
                  className="block text-xs font-medium text-(--foreground-muted)"
                >
                  Apply Saved Mapping Preset
                </label>
                <select
                  id="saved-mapping-select"
                  value={selectedSavedMappingId}
                  disabled={analyzing || savedMappings.length === 0}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedSavedMappingId(id);
                    if (id) {
                      void handleReanalyze({ importMappingId: id });
                    }
                  }}
                  className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-3 py-2 text-sm text-(--foreground) disabled:bg-(--surface-subtle)"
                >
                  <option value="">
                    {savedMappings.length === 0
                      ? "No saved presets for this report"
                      : "-- Auto-detect columns --"}
                  </option>
                  {savedMappings.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} {m.isDefault ? "(Default)" : ""}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div>
                <label
                  htmlFor="active-source-label"
                  className="block text-xs font-medium text-(--foreground-muted)"
                >
                  Source Label (preserved on imported records)
                </label>
                <input
                  id="active-source-label"
                  type="text"
                  placeholder="e.g. Amazon FC BOM5"
                  value={sourceSystemName}
                  onChange={(e) => setSourceSystemName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-(--border) px-3 py-2 text-sm text-(--foreground)"
                />
              </div>
              <div>
                <label
                  htmlFor="active-snapshot-time"
                  className="block text-xs font-medium text-(--foreground-muted)"
                >
                  Default Snapshot Timestamp (when column omits time)
                </label>
                <input
                  id="active-snapshot-time"
                  type="datetime-local"
                  value={snapshotAtLocal}
                  onChange={(e) => setSnapshotAtLocal(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-(--border) px-3 py-2 text-sm text-(--foreground)"
                />
              </div>
            </div>
          </div>

          {/* Preview Rows Table */}
          <div className="rounded-xl border border-(--border) bg-(--surface) p-5">
            <h3 className="text-sm font-semibold text-(--foreground)">
              Preview Rows (First {inspection.previewRows.length} rows)
            </h3>
            {inspection.previewRows.length === 0 ? (
              <p className="mt-2 text-xs text-(--foreground-subtle)">
                No data rows found in the selected worksheet.
              </p>
            ) : (
              <div className="mt-3 overflow-x-auto rounded-lg border border-(--border)">
                <table className="min-w-full divide-y divide-(--border) text-xs">
                  <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                    <tr>
                      {inspection.headers.map((header) => (
                        <th
                          key={header}
                          className="whitespace-nowrap px-3 py-2 font-medium"
                        >
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-(--border) bg-(--surface)">
                    {inspection.previewRows.slice(0, 5).map((row, idx) => (
                      <tr key={idx}>
                        {inspection.headers.map((header) => (
                          <td
                            key={header}
                            className="whitespace-nowrap px-3 py-1.5 text-(--foreground-muted)"
                          >
                            {row[header] || (
                              <span className="text-(--foreground-subtle)">null</span>
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Column Mapping Editor */}
          <div className="space-y-4 rounded-xl border border-(--border) bg-(--surface) p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-(--foreground)">
                  Column Mapping ({activeSpec.label})
                </h3>
                <p className="text-xs text-(--foreground-subtle)">
                  Map spreadsheet headers to canonical inventory fields. Missing
                  numeric cells stay blank (null) and are never coerced to zero.
                </p>
              </div>
              {missingRequiredLabels.length > 0 ? (
                <span className="rounded-full border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-xs font-medium text-rose-400">
                  Missing required: {missingRequiredLabels.join(", ")}
                </span>
              ) : (
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-400">
                  All required columns mapped
                </span>
              )}
            </div>

            <div className="overflow-x-auto rounded-lg border border-(--border)">
              <table className="min-w-full divide-y divide-(--border) text-xs">
                <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                  <tr>
                    <th className="px-3 py-2 font-medium">File Column Header</th>
                    <th className="px-3 py-2 font-medium">Sample Values</th>
                    <th className="px-3 py-2 font-medium">Confidence</th>
                    <th className="px-3 py-2 font-medium">
                      Maps to Target Field
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-(--border) bg-(--surface)">
                  {inspection.suggestions.map((item) => {
                    const selectedTarget = columnMap[item.sourceHeader] ?? "";
                    return (
                      <tr key={item.sourceHeader}>
                        <td className="px-3 py-2 font-medium text-(--foreground)">
                          {item.sourceHeader}
                        </td>
                        <td className="px-3 py-2 text-(--foreground-subtle)">
                          {item.sampleValues.length > 0
                            ? item.sampleValues.join(" · ")
                            : "—"}
                        </td>
                        <td className="px-3 py-2">
                          <MappingConfidenceBadge confidence={item.confidence} />
                          {item.confidence === "AMBIGUOUS" &&
                          item.candidateTargets.length > 0 ? (
                            <p className="mt-1 text-[11px] text-amber-400">
                              Candidates: {item.candidateTargets.join(", ")}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-3 py-2">
                          <select
                            aria-label={`Map column ${item.sourceHeader}`}
                            value={selectedTarget}
                            onChange={(e) => {
                              const nextTarget = e.target.value;
                              setColumnMap((prev) => {
                                const updated = { ...prev };
                                if (!nextTarget) {
                                  delete updated[item.sourceHeader];
                                } else {
                                  updated[item.sourceHeader] = nextTarget;
                                }
                                return updated;
                              });
                              setValidation(null);
                            }}
                            className="w-full min-w-50 rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs text-(--foreground)"
                          >
                            <option value="">-- Ignore / Unmapped --</option>
                            {activeSpec.fields.map((field) => (
                              <option key={field.key} value={field.key}>
                                {field.label}
                                {field.required ? " *" : ""}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* A workbook whose first sheet is a formatted summary: say which
                sheet was actually read, so the choice is visible not magic. */}
            {inspection.sheetChoiceReason ? (
              <div className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-4 py-3 text-xs text-sky-200">
                <p className="font-semibold text-sky-300">
                  This workbook has more than one sheet
                </p>
                <p className="mt-1">
                  {inspection.sheetChoiceReason} Use the Excel Worksheet dropdown
                  above if you meant a different one.
                </p>
              </div>
            ) : null}

            {/* Columns we could not name ourselves. Offer help rather than
                leaving the person to guess from a long dropdown. */}
            {unmappedHeaders.length > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-(--border) bg-(--surface-subtle) px-4 py-3 text-xs">
                <div className="text-(--foreground-muted)">
                  <span className="font-semibold text-(--foreground)">
                    {unmappedHeaders.length} column
                    {unmappedHeaders.length === 1 ? "" : "s"} not recognised.
                  </span>{" "}
                  They will be ignored unless you map them.
                </div>
                <button
                  type="button"
                  onClick={() => void handleSuggestColumns()}
                  disabled={suggesting}
                  className="shrink-0 rounded-lg border border-(--border) px-3 py-1.5 font-medium text-(--foreground) hover:bg-(--surface) disabled:opacity-50 transition-colors duration-150"
                >
                  {suggesting ? "Working it out…" : "Suggest what these are"}
                </button>
              </div>
            ) : null}

            {assistedMappings.length > 0 ? (
              <div className="rounded-lg border border-violet-500/40 bg-violet-500/10 px-4 py-3 text-xs text-violet-200">
                <p className="font-semibold text-violet-300">
                  Suggested mappings — check each before importing
                </p>
                <ul className="mt-2 space-y-1.5">
                  {assistedMappings.map((m) => (
                    <li key={m.header}>
                      <span className="font-medium">{m.header}</span>
                      {" → "}
                      <span className="font-medium">
                        {fieldLabel(datasetType, m.suggestedField)}
                      </span>
                      <span className="text-violet-300/70"> — {m.reason}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setColumnMap((prev) => {
                        const next = { ...prev };
                        for (const m of assistedMappings) {
                          if (m.suggestedField) next[m.header] = m.suggestedField;
                        }
                        return next;
                      });
                      setAssistedMappings([]);
                    }}
                    className="rounded border border-violet-400/40 bg-violet-500/20 px-2.5 py-1 font-medium text-violet-100 hover:bg-violet-500/30 transition-colors duration-150"
                  >
                    Apply all
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAssistedMappings([]);
                    }}
                    className="rounded border border-(--border) px-2.5 py-1 font-medium text-(--foreground-muted) hover:bg-(--surface) transition-colors duration-150"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ) : null}

            {/* Two columns feeding one field: one would silently win. */}
            {duplicateTargets.length > 0 ? (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-300">
                <p className="font-semibold">
                  Two columns are mapped to the same field
                </p>
                <ul className="mt-1.5 space-y-1">
                  {duplicateTargets.map((dupe) => (
                    <li key={dupe.targetField}>
                      <span className="font-medium">{dupe.targetLabel}</span> is taking
                      values from{" "}
                      {dupe.sourceHeaders.map((h) => `"${h}"`).join(" and ")}. Only one
                      can be used — set the other to &ldquo;Ignore / Unmapped&rdquo;.
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {/* Mappings that are valid but will weaken the result. */}
            {mappingGaps.length > 0 ? (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
                <p className="font-semibold text-amber-300">
                  Worth checking before you import
                </p>
                <ul className="mt-1.5 space-y-1.5">
                  {mappingGaps.map((gap) => (
                    <li key={gap}>{gap}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {hasAmbiguousColumns ? (
              <label className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-400">
                <input
                  type="checkbox"
                  checked={confirmAmbiguous}
                  onChange={(e) => setConfirmAmbiguous(e.target.checked)}
                  className="mt-0.5 rounded border-amber-400 text-emerald-400"
                />
                <span>
                  <strong>Confirmation Required:</strong> One or more columns in
                  this spreadsheet used ambiguous header names. I have verified
                  that each ambiguous column is mapped to the intended target
                  field above.
                </span>
              </label>
            ) : null}

            {/* Optional save mapping preset */}
            <div className="grid gap-3 rounded-lg border border-(--border) bg-(--surface-subtle) p-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="save-mapping-name"
                  className="block text-xs font-medium text-(--foreground-muted)"
                >
                  Save Mapping Preset Name (Optional)
                </label>
                <input
                  id="save-mapping-name"
                  type="text"
                  placeholder="e.g. Amazon FBA Monthly Template"
                  value={saveMappingName}
                  onChange={(e) => setSaveMappingName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-3 py-1.5 text-xs text-(--foreground)"
                />
              </div>
              <label className="flex items-center gap-2 self-end pb-1.5 text-xs text-(--foreground-muted)">
                <input
                  type="checkbox"
                  checked={saveMappingAsDefault}
                  onChange={(e) => setSaveMappingAsDefault(e.target.checked)}
                  disabled={!saveMappingName.trim()}
                  className="rounded border-(--border-strong) text-emerald-400"
                />
                Set as default mapping for future uploads of this report type
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
              <button
                type="button"
                disabled={validating || missingRequiredLabels.length > 0}
                onClick={() => void handleValidate()}
                className="rounded-lg border border-(--border-strong) bg-(--surface) px-4 py-2 text-sm font-medium text-(--foreground) hover:bg-(--surface-subtle) disabled:cursor-not-allowed disabled:opacity-50 transition-colors duration-150"
              >
                {validating ? "Validating Rows..." : "Validate & Review Warnings"}
              </button>

              <button
                type="button"
                disabled={
                  confirming ||
                  missingRequiredLabels.length > 0 ||
                  duplicateTargets.length > 0 ||
                  inspection.importJob.totalRows === 0 ||
                  (hasAmbiguousColumns && !confirmAmbiguous)
                }
                onClick={() => void handleConfirmImport()}
                className="rounded-lg bg-(--accent-primary) px-4 py-2 text-sm font-medium text-white hover:bg-(--accent-primary) disabled:cursor-not-allowed disabled:opacity-50 transition-colors duration-150"
              >
                {confirming
                  ? "Confirming Import..."
                  : "Confirm & Start Import"}
              </button>
            </div>
          </div>

          {/* Dry-run Validation Review Panel */}
          {validation ? (
            <div className="space-y-4 rounded-xl border border-(--border) bg-(--surface) p-5">
              <h3 className="text-sm font-semibold text-(--foreground)">
                Pre-Import Validation &amp; Warning Summary
              </h3>

              {validation.duplicateSnapshotWarning ? (
                <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-400">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{validation.duplicateSnapshotWarning}</span>
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
                <div className="rounded-lg border border-(--border) bg-(--surface-subtle) p-3">
                  <p className="text-[11px] text-(--foreground-subtle)">Total Rows</p>
                  <p className="mt-1 text-base font-semibold text-(--foreground)">
                    {validation.totalRows}
                  </p>
                </div>
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3">
                  <p className="text-[11px] text-emerald-400">Valid Rows</p>
                  <p className="mt-1 text-base font-semibold text-emerald-400">
                    {validation.validRows}
                  </p>
                </div>
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3">
                  <p className="text-[11px] text-rose-400">Rejected Rows</p>
                  <p className="mt-1 text-base font-semibold text-rose-400">
                    {validation.errorRows}
                  </p>
                </div>
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
                  <p className="text-[11px] text-amber-400">Warnings</p>
                  <p className="mt-1 text-base font-semibold text-amber-400">
                    {validation.warningRows}
                  </p>
                </div>
                <div className="rounded-lg border border-(--border) bg-(--surface-subtle) p-3">
                  <p className="text-[11px] text-(--foreground-subtle)">Duplicates</p>
                  <p className="mt-1 text-base font-semibold text-(--foreground)">
                    {validation.duplicateRows}
                  </p>
                </div>
                <div className="rounded-lg border border-(--border) bg-(--surface-subtle) p-3">
                  <p className="text-[11px] text-(--foreground-subtle)">Unmapped SKUs</p>
                  <p className="mt-1 text-base font-semibold text-(--foreground)">
                    {validation.unmappedSkuRows}
                  </p>
                </div>
                <div className="rounded-lg border border-(--border) bg-(--surface-subtle) p-3">
                  <p className="text-[11px] text-(--foreground-subtle)">Unmapped WH</p>
                  <p className="mt-1 text-base font-semibold text-(--foreground)">
                    {validation.unmappedWarehouseRows}
                  </p>
                </div>
              </div>

              {validation.sampleIssues.length > 0 ? (
                <div className="overflow-x-auto rounded-lg border border-(--border)">
                  <table className="min-w-full divide-y divide-(--border) text-xs">
                    <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                      <tr>
                        <th className="px-3 py-2 font-medium">Row</th>
                        <th className="px-3 py-2 font-medium">Severity</th>
                        <th className="px-3 py-2 font-medium">Code</th>
                        <th className="px-3 py-2 font-medium">Field</th>
                        <th className="px-3 py-2 font-medium">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-(--border) bg-(--surface)">
                      {validation.sampleIssues.map((issue, idx) => (
                        <tr key={idx}>
                          <td className="px-3 py-2 font-mono text-(--foreground-muted)">
                            {issue.rowNumber ?? "—"}
                          </td>
                          <td className="px-3 py-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                issue.severity === "ERROR"
                                  ? "bg-rose-500/10 text-rose-400"
                                  : "bg-amber-500/10 text-amber-400"
                              }`}
                            >
                              {issue.severity}
                            </span>
                          </td>
                          <td className="px-3 py-2 font-mono text-(--foreground-muted)">
                            {issue.errorCode}
                          </td>
                          <td className="px-3 py-2 text-(--foreground-muted)">
                            {issue.field ?? "—"}
                          </td>
                          <td className="px-3 py-2 text-(--foreground)">
                            {issue.message}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Step 5: Processing / Final Results Panel */}
      {activeResultJob ? (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setActiveResultJob(null)}
              className="rounded-lg border border-(--border) bg-(--surface) px-3 py-1.5 text-xs font-medium text-(--foreground-muted) hover:bg-(--surface-subtle) transition-colors duration-150"
            >
              Upload New Report
            </button>
          </div>
          <ImportResultsPanel
            job={activeResultJob}
            canEdit={canEdit}
            onJobUpdated={(updated) => {
              setActiveResultJob(updated);
              void loadHistory();
            }}
            onError={setError}
            onSuccess={setSuccess}
          />
        </div>
      ) : null}

      {/* Import History */}
      <div className="space-y-4 rounded-xl border border-(--border) bg-(--surface) p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-(--foreground)">
              Import History
            </h2>
            <p className="text-xs text-(--foreground-subtle)">
              Audit log of every uploaded file, accepted/rejected row counts,
              and failed-row exports.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-(--foreground-subtle)" />
              <input
                type="search"
                aria-label="Search import history"
                placeholder="Search file or source..."
                value={historySearch}
                onChange={(e) => {
                  setHistorySearch(e.target.value);
                  setHistoryPage(1);
                }}
                className="rounded-lg border border-(--border) py-1.5 pl-8 pr-3 text-xs text-(--foreground)"
              />
            </div>

            <select
              aria-label="Filter history by report type"
              value={historyTypeFilter}
              onChange={(e) => {
                setHistoryTypeFilter(e.target.value as "" | DatasetType);
                setHistoryPage(1);
              }}
              className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs text-(--foreground-muted)"
            >
              <option value="">All reports</option>
              {DATASET_TYPES.map((dt) => (
                <option key={dt} value={dt}>
                  {DATASET_SPECS[dt].label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter history by status"
              value={historyStatusFilter}
              onChange={(e) => {
                setHistoryStatusFilter(
                  e.target.value as "" | ImportBatchStatus,
                );
                setHistoryPage(1);
              }}
              className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs text-(--foreground-muted)"
            >
              <option value="">All statuses</option>
              {IMPORT_BATCH_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loadingHistory ? (
          <p className="text-xs text-(--foreground-subtle)">Loading import history...</p>
        ) : !history || history.items.length === 0 ? (
          <div className="rounded-lg border border-(--border) bg-(--surface-subtle) px-4 py-8 text-center text-xs text-(--foreground-subtle)">
            No import jobs recorded yet. Upload an XLSX or CSV file above to
            begin.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-(--border)">
            <table className="min-w-full divide-y divide-(--border) text-xs">
              <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                <tr>
                  <th className="px-3 py-2.5 font-medium">File</th>
                  <th className="px-3 py-2.5 font-medium">Report</th>
                  <th className="px-3 py-2.5 font-medium">Source</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">Rows (OK / Err)</th>
                  <th className="px-3 py-2.5 font-medium">Uploaded</th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-(--border) bg-(--surface)">
                {history.items.map((job) => (
                  <tr key={job.id}>
                    <td className="px-3 py-2.5 font-medium text-(--foreground)">
                      {job.fileName}
                      {job.sheetName ? (
                        <span className="ml-1.5 text-[11px] text-(--foreground-subtle)">
                          [{job.sheetName}]
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5 text-(--foreground-muted)">
                      {DATASET_SPECS[job.datasetType].label}
                    </td>
                    <td className="px-3 py-2.5 text-(--foreground-muted)">
                      {job.sourceSystemName ?? "File Upload"}
                    </td>
                    <td className="px-3 py-2.5">
                      <ImportStatusBadge status={job.status} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-(--foreground-muted)">
                      {job.validRows} / {job.errorRows} (of {job.totalRows})
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-(--foreground-subtle)">
                      {new Date(job.createdAt).toLocaleString()}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {job.status === "PENDING_CONFIRMATION" && canEdit ? (
                          <button
                            type="button"
                            onClick={() => {
                              void apiRequest<ImportUploadInspection>(
                                `/imports/${job.id}/analyze`,
                                { method: "POST", body: {} },
                              )
                                .then(applyInspectionResponse)
                                .catch((err) =>
                                  setError(
                                    err instanceof ApiError
                                      ? err.message
                                      : "Unable to resume mapping.",
                                  ),
                                );
                            }}
                            className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-400 hover:bg-emerald-500/20 transition-colors duration-150"
                          >
                            Resume Mapping
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setInspection(null);
                              setActiveResultJob(job);
                            }}
                            className="rounded border border-(--border) px-2 py-1 text-[11px] font-medium text-(--foreground-muted) hover:bg-(--surface-subtle) transition-colors duration-150"
                          >
                            Inspect
                          </button>
                        )}

                        {job.errorRows > 0 ? (
                          <button
                            type="button"
                            title="Download failed rows CSV"
                            onClick={() => void handleDownloadHistoryFailedCsv(job)}
                            className="inline-flex items-center gap-1 rounded border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-400 hover:bg-rose-500/20 transition-colors duration-150"
                          >
                            <Download className="h-3 w-3" />
                            CSV
                          </button>
                        ) : null}

                        {canEdit &&
                        job.status !== "PENDING_CONFIRMATION" &&
                        job.status !== "PROCESSING" ? (
                          <button
                            type="button"
                            title="Retry / Re-import"
                            onClick={() => void handleRetryHistoryJob(job)}
                            className="inline-flex items-center gap-1 rounded border border-(--border) px-2 py-1 text-[11px] font-medium text-(--foreground-muted) hover:bg-(--surface-subtle) transition-colors duration-150"
                          >
                            <RotateCcw className="h-3 w-3" />
                            Retry
                          </button>
                        ) : null}

                        {/* Undo a file uploaded by mistake: removes it and
                            every number it added. */}
                        {canEdit && job.status !== "PROCESSING" ? (
                          <button
                            type="button"
                            title="Delete this import and everything it added"
                            onClick={() => void handleDeleteHistoryJob(job)}
                            disabled={deletingJobId === job.id}
                            className="inline-flex items-center gap-1 rounded border border-rose-500/30 px-2 py-1 text-[11px] font-medium text-rose-400 hover:bg-rose-500/15 disabled:opacity-50 transition-colors duration-150"
                          >
                            <Trash2 className="h-3 w-3" />
                            {deletingJobId === job.id ? "Deleting…" : "Delete"}
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {history && history.totalPages > 1 ? (
          <div className="flex items-center justify-between text-xs text-(--foreground-muted)">
            <span>
              Page {history.page} of {history.totalPages} ({history.total} jobs)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={history.page <= 1}
                onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                className="rounded border border-(--border) px-2.5 py-1 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={history.page >= history.totalPages}
                onClick={() =>
                  setHistoryPage((p) => Math.min(history.totalPages, p + 1))
                }
                className="rounded border border-(--border) px-2.5 py-1 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
