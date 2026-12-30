"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ALIAS_MAPPING_STATUSES,
  type AliasMappingStatus,
  type ImportJobSummary,
  type PaginatedResult,
  type RawImportRecordItem,
  type ReconciledPositionItem,
  type ReconciliationConflictItem,
  type ReconciliationConflictStatus,
  type ReconciliationRunSummary,
  type ReconciliationStatus,
  type SkuAliasItem,
  type SkuItem,
  type SourceOwnershipRuleItem,
  type SourceSystemOption,
  type WarehouseAliasItem,
  type WarehouseItem,
} from "@aii/shared";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import { PageHeader } from "@/components/app/not-implemented-panel";
import { useAppSession } from "@/components/app/session-provider";
import {
  ConflictsPositionsTab,
  RawRecordsAuditTab,
} from "@/components/reconciliation/conflicts-positions-tab";
import {
  AliasConfidenceBadge,
  AliasStatusBadge,
} from "@/components/reconciliation/reconciliation-badges";
import { SourceRulesTab } from "@/components/reconciliation/source-rules-tab";
import { ApiError, apiRequest, isAbortError } from "@/lib/api-client";

type WorkbenchTab =
  | "SKU_ALIASES"
  | "WAREHOUSE_ALIASES"
  | "SOURCE_RULES"
  | "CONFLICTS"
  | "RAW_RECORDS";

export default function ReconciliationPage() {
  const { user } = useAppSession();
  const role = user?.activeOrganization?.role ?? "VIEWER";
  const canEdit = role === "OWNER" || role === "ADMIN" || role === "MANAGER";

  const [activeTab, setActiveTab] = useState<WorkbenchTab>("SKU_ALIASES");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [lastRun, setLastRun] = useState<ReconciliationRunSummary | null>(null);
  const [runningRecon, setRunningRecon] = useState(false);

  // Reference data
  const [sources, setSources] = useState<SourceSystemOption[]>([]);
  const [skus, setSkus] = useState<SkuItem[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseItem[]>([]);
  const [recentImports, setRecentImports] = useState<ImportJobSummary[]>([]);
  const [selectedImportId, setSelectedImportId] = useState("");
  const [reprocessing, setReprocessing] = useState(false);

  // SKU Aliases tab state
  const [skuAliases, setSkuAliases] =
    useState<PaginatedResult<SkuAliasItem> | null>(null);
  const [skuStatusFilter, setSkuStatusFilter] = useState<
    "" | AliasMappingStatus
  >("");
  const [skuSearch, setSkuSearch] = useState("");
  const [skuDraftTargets, setSkuDraftTargets] = useState<
    Record<string, string>
  >({});
  const [newSkuExtCode, setNewSkuExtCode] = useState("");
  const [newSkuExtName, setNewSkuExtName] = useState("");
  const [newSkuSourceId, setNewSkuSourceId] = useState("");
  const [newSkuInternalId, setNewSkuInternalId] = useState("");

  // Warehouse Aliases tab state
  const [whAliases, setWhAliases] =
    useState<PaginatedResult<WarehouseAliasItem> | null>(null);
  const [whStatusFilter, setWhStatusFilter] = useState<
    "" | AliasMappingStatus
  >("");
  const [whSearch, setWhSearch] = useState("");
  const [whDraftTargets, setWhDraftTargets] = useState<Record<string, string>>(
    {},
  );
  const [newWhExtCode, setNewWhExtCode] = useState("");
  const [newWhExtName, setNewWhExtName] = useState("");
  const [newWhSourceId, setNewWhSourceId] = useState("");
  const [newWhInternalId, setNewWhInternalId] = useState("");

  // Source Rules, Conflicts, Positions & Raw Records
  const [rules, setRules] = useState<SourceOwnershipRuleItem[]>([]);
  const [conflicts, setConflicts] = useState<ReconciliationConflictItem[]>([]);
  const [conflictStatusFilter, setConflictStatusFilter] = useState<
    "" | ReconciliationConflictStatus
  >("");
  const [positions, setPositions] = useState<ReconciledPositionItem[]>([]);
  const [positionStatusFilter, setPositionStatusFilter] = useState<
    "" | ReconciliationStatus
  >("");
  const [positionSearch, setPositionSearch] = useState("");
  const [rawRecords, setRawRecords] = useState<RawImportRecordItem[]>([]);
  const [rawSearch, setRawSearch] = useState("");

  const loadAll = useCallback(async (signal?: AbortSignal) => {
    setError(null);
    try {
      const skuQs = new URLSearchParams({ page: "1", pageSize: "50" });
      if (skuStatusFilter) skuQs.set("status", skuStatusFilter);
      if (skuSearch.trim()) skuQs.set("search", skuSearch.trim());

      const whQs = new URLSearchParams({ page: "1", pageSize: "50" });
      if (whStatusFilter) whQs.set("status", whStatusFilter);
      if (whSearch.trim()) whQs.set("search", whSearch.trim());

      const confQs = new URLSearchParams({ page: "1", pageSize: "50" });
      if (conflictStatusFilter) confQs.set("status", conflictStatusFilter);

      const posQs = new URLSearchParams({ page: "1", pageSize: "50" });
      if (positionStatusFilter) posQs.set("status", positionStatusFilter);
      if (positionSearch.trim()) posQs.set("search", positionSearch.trim());

      const rawQs = new URLSearchParams({ page: "1", pageSize: "50" });
      if (rawSearch.trim()) rawQs.set("search", rawSearch.trim());

      const [
        srcRes,
        skusRes,
        whMasterRes,
        importsRes,
        skuAliasRes,
        whAliasRes,
        rulesRes,
        confRes,
        posRes,
        rawRes,
      ] = await Promise.all([
        apiRequest<SourceSystemOption[]>("/reconciliation/sources", {
          signal,
        }),
        apiRequest<PaginatedResult<SkuItem>>("/skus?page=1&pageSize=100", {
          signal,
        }),
        apiRequest<PaginatedResult<WarehouseItem>>(
          "/warehouses?page=1&pageSize=100",
          { signal },
        ),
        apiRequest<PaginatedResult<ImportJobSummary>>(
          "/imports?page=1&pageSize=20",
          { signal },
        ),
        apiRequest<PaginatedResult<SkuAliasItem>>(
          `/reconciliation/sku-aliases?${skuQs.toString()}`,
          { signal },
        ),
        apiRequest<PaginatedResult<WarehouseAliasItem>>(
          `/reconciliation/warehouse-aliases?${whQs.toString()}`,
          { signal },
        ),
        apiRequest<SourceOwnershipRuleItem[]>("/reconciliation/source-rules", {
          signal,
        }),
        apiRequest<PaginatedResult<ReconciliationConflictItem>>(
          `/reconciliation/conflicts?${confQs.toString()}`,
          { signal },
        ),
        apiRequest<PaginatedResult<ReconciledPositionItem>>(
          `/reconciliation/positions?${posQs.toString()}`,
          { signal },
        ),
        apiRequest<PaginatedResult<RawImportRecordItem>>(
          `/reconciliation/raw-records?${rawQs.toString()}`,
          { signal },
        ),
      ]);

      setSources(srcRes);
      setSkus(skusRes.items);
      setWarehouses(whMasterRes.items);
      setRecentImports(importsRes.items);
      if (!selectedImportId && importsRes.items[0]) {
        setSelectedImportId(importsRes.items[0].id);
      }
      setSkuAliases(skuAliasRes);
      setWhAliases(whAliasRes);
      setRules(rulesRes);
      setConflicts(confRes.items);
      setPositions(posRes.items);
      setRawRecords(rawRes.items);
    } catch (err) {
      if (isAbortError(err)) return;
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to load reconciliation data.",
      );
    }
  }, [
    conflictStatusFilter,
    positionSearch,
    positionStatusFilter,
    rawSearch,
    selectedImportId,
    skuSearch,
    skuStatusFilter,
    whSearch,
    whStatusFilter,
  ]);

  useEffect(() => {
    const controller = new AbortController();
    void loadAll(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadAll, user?.activeOrganization?.organizationId]);

  async function handleRunReconciliation() {
    setRunningRecon(true);
    setError(null);
    setSuccess(null);
    try {
      const summary = await apiRequest<ReconciliationRunSummary>(
        "/reconciliation/run",
        { method: "POST", body: { triggerType: "MANUAL" } },
      );
      setLastRun(summary);
      setSuccess(
        `Reconciliation completed across ${String(summary.totalPositionsEvaluated)} SKU-warehouse pairs (${String(summary.openConflictCount)} open conflict(s)).`,
      );
      await loadAll();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to run reconciliation engine.",
      );
    } finally {
      setRunningRecon(false);
    }
  }

  async function handleReprocessImport() {
    if (!selectedImportId) return;
    setReprocessing(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await apiRequest<{
        importJobStatus: string;
        validRows: number;
        errorRows: number;
        duplicateRows: number;
      }>(`/reconciliation/reprocess-import/${selectedImportId}`, {
        method: "POST",
        body: {},
      });
      setSuccess(
        `Reprocessed import (${res.importJobStatus}): ${String(res.validRows)} valid, ${String(res.duplicateRows)} already present, ${String(res.errorRows)} rejected.`,
      );
      await loadAll();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to reprocess import job.",
      );
    } finally {
      setReprocessing(false);
    }
  }

  async function handleSuggestCandidates() {
    setError(null);
    setSuccess(null);
    try {
      const res = await apiRequest<{ updatedCount: number }>(
        "/reconciliation/sku-aliases/suggest",
        { method: "POST", body: {} },
      );
      setSuccess(
        `Generated ${String(res.updatedCount)} candidate suggestion(s) in Pending Confirmation status. Review before confirming.`,
      );
      await loadAll();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to scan for alias candidates.",
      );
    }
  }

  async function handleCreateSkuAlias(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiRequest<SkuAliasItem>("/reconciliation/sku-aliases", {
        method: "POST",
        body: {
          externalCode: newSkuExtCode,
          externalName: newSkuExtName.trim() || undefined,
          sourceSystemId: newSkuSourceId || undefined,
          skuId: newSkuInternalId,
          status: "CONFIRMED",
          mappingMethod: "MANUAL",
        },
      });
      setNewSkuExtCode("");
      setNewSkuExtName("");
      setSuccess("Confirmed SKU alias mapping added.");
      await loadAll();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to save SKU alias.",
      );
    }
  }

  async function handleSkuAliasAction(
    alias: SkuAliasItem,
    nextStatus: "CONFIRMED" | "REJECTED",
  ) {
    setError(null);
    setSuccess(null);
    const chosenSkuId = skuDraftTargets[alias.id] ?? alias.skuId ?? undefined;
    try {
      await apiRequest(`/reconciliation/sku-aliases/${alias.id}`, {
        method: "PATCH",
        body: {
          status: nextStatus,
          ...(nextStatus === "CONFIRMED" && chosenSkuId
            ? { skuId: chosenSkuId }
            : {}),
        },
      });
      setSuccess(
        nextStatus === "CONFIRMED"
          ? `Confirmed external SKU "${alias.externalCode}".`
          : `Rejected external SKU candidate "${alias.externalCode}".`,
      );
      await loadAll();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to update SKU alias mapping.",
      );
    }
  }

  async function handleCreateWhAlias(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiRequest<WarehouseAliasItem>("/reconciliation/warehouse-aliases", {
        method: "POST",
        body: {
          externalCode: newWhExtCode,
          externalName: newWhExtName.trim() || undefined,
          sourceSystemId: newWhSourceId || undefined,
          warehouseId: newWhInternalId,
          status: "CONFIRMED",
          mappingMethod: "MANUAL",
        },
      });
      setNewWhExtCode("");
      setNewWhExtName("");
      setSuccess("Confirmed warehouse alias mapping added.");
      await loadAll();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to save warehouse alias.",
      );
    }
  }

  async function handleWhAliasAction(
    alias: WarehouseAliasItem,
    nextStatus: "CONFIRMED" | "REJECTED",
  ) {
    setError(null);
    setSuccess(null);
    const chosenWhId =
      whDraftTargets[alias.id] ?? alias.warehouseId ?? undefined;
    try {
      await apiRequest(`/reconciliation/warehouse-aliases/${alias.id}`, {
        method: "PATCH",
        body: {
          status: nextStatus,
          ...(nextStatus === "CONFIRMED" && chosenWhId
            ? { warehouseId: chosenWhId }
            : {}),
        },
      });
      setSuccess(
        nextStatus === "CONFIRMED"
          ? `Confirmed external warehouse "${alias.externalCode}".`
          : `Rejected external warehouse "${alias.externalCode}".`,
      );
      await loadAll();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to update warehouse alias.",
      );
    }
  }

  const openConflictCount = conflicts.filter(
    (c) => c.status === "OPEN",
  ).length;
  const pendingSkuCount = (skuAliases?.items ?? []).filter(
    (a) => a.status === "PENDING_CONFIRMATION" || a.status === "UNMAPPED",
  ).length;
  const pendingWhCount = (whAliases?.items ?? []).filter(
    (a) => a.status === "PENDING_CONFIRMATION" || a.status === "UNMAPPED",
  ).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Data Reconciliation & Source Governance"
        description="Map multi-channel external SKUs and warehouse names, configure source ownership & overlapping pool rules, and resolve source conflicts with full audit provenance."
      />

      {!canEdit ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-400">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Read-only mode ({role}): you can inspect aliases, rules, conflicts,
            and provenance logs. Owner, Admin, or Manager access is required to
            confirm mappings or resolve conflicts.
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

      {/* Control Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-(--border) bg-(--surface) p-4">
        <div className="flex flex-wrap items-center gap-3">
          {canEdit ? (
            <button
              type="button"
              disabled={runningRecon}
              onClick={() => void handleRunReconciliation()}
              className="inline-flex items-center gap-2 rounded-lg bg-(--accent-primary) px-4 py-2 text-xs font-medium text-white hover:bg-(--accent-primary) disabled:opacity-60 transition-colors duration-150 disabled:cursor-not-allowed"
            >
              <Play className="h-3.5 w-3.5" />
              {runningRecon ? "Reconciling..." : "Run Reconciliation"}
            </button>
          ) : null}

          {canEdit && recentImports.length > 0 ? (
            <div className="flex items-center gap-2">
              <select
                aria-label="Select import batch to reprocess"
                value={selectedImportId}
                onChange={(e) => setSelectedImportId(e.target.value)}
                className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-2 text-xs"
              >
                {recentImports.map((imp) => (
                  <option key={imp.id} value={imp.id}>
                    {imp.fileName} ({imp.status})
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={reprocessing || !selectedImportId}
                onClick={() => void handleReprocessImport()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-(--border-strong) bg-(--surface) px-3 py-2 text-xs font-medium text-(--foreground) hover:bg-(--surface-subtle) disabled:opacity-50 transition-colors duration-150"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {reprocessing ? "Reprocessing..." : "Reprocess Import"}
              </button>
            </div>
          ) : null}
        </div>

        {lastRun ? (
          <div className="flex flex-wrap gap-3 text-xs text-(--foreground-muted)">
            <span>Evaluated: {lastRun.totalPositionsEvaluated}</span>
            <span className="text-emerald-400">
              Reconciled: {lastRun.reconciledCount}
            </span>
            <span className="text-sky-400">
              Rule Resolved: {lastRun.ruleResolvedCount}
            </span>
            <span className="text-rose-400">
              Open Conflicts: {lastRun.openConflictCount}
            </span>
          </div>
        ) : null}
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-(--border) pb-2">
        {(
          [
            {
              key: "SKU_ALIASES" as const,
              label: `SKU Aliases${pendingSkuCount > 0 ? ` (${String(pendingSkuCount)} pending)` : ""}`,
            },
            {
              key: "WAREHOUSE_ALIASES" as const,
              label: `Warehouse Aliases${pendingWhCount > 0 ? ` (${String(pendingWhCount)} pending)` : ""}`,
            },
            { key: "SOURCE_RULES" as const, label: "Source Ownership Rules" },
            {
              key: "CONFLICTS" as const,
              label: `Conflicts & Positions${openConflictCount > 0 ? ` (${String(openConflictCount)} open)` : ""}`,
            },
            { key: "RAW_RECORDS" as const, label: "Raw Records Audit" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={`rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
              activeTab === tab.key
                ? "bg-(--accent-primary) text-white"
                : "bg-(--surface) text-(--foreground-muted) hover:bg-(--surface-subtle)"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: SKU ALIASES */}
      {activeTab === "SKU_ALIASES" ? (
        <div className="space-y-4">
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-400">
            <strong>No Silent Name Merging:</strong> External SKU codes across
            Unicommerce, Amazon, Flipkart, Shopify, or custom files never merge
            automatically by name similarity. Candidate matches stay in{" "}
            <code>PENDING_CONFIRMATION</code> until confirmed.
          </div>

          {canEdit ? (
            <form
              onSubmit={(e) => void handleCreateSkuAlias(e)}
              className="grid gap-3 rounded-xl border border-(--border) bg-(--surface) p-4 sm:grid-cols-5"
            >
              <div>
                <label
                  htmlFor="sku-alias-ext-code"
                  className="block text-xs font-medium text-(--foreground-muted)"
                >
                  External SKU Code *
                </label>
                <input
                  id="sku-alias-ext-code"
                  required
                  placeholder="e.g. AMZ-B09XYZ"
                  value={newSkuExtCode}
                  onChange={(e) => setNewSkuExtCode(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-(--border) px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label
                  htmlFor="sku-alias-ext-name"
                  className="block text-xs font-medium text-(--foreground-muted)"
                >
                  External Name (Raw Preserved)
                </label>
                <input
                  id="sku-alias-ext-name"
                  placeholder="e.g. Vitamin C Glow Serum"
                  value={newSkuExtName}
                  onChange={(e) => setNewSkuExtName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-(--border) px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label
                  htmlFor="sku-alias-source"
                  className="block text-xs font-medium text-(--foreground-muted)"
                >
                  Source System
                </label>
                <select
                  id="sku-alias-source"
                  value={newSkuSourceId}
                  onChange={(e) => setNewSkuSourceId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
                >
                  <option value="">Global (All Sources)</option>
                  {sources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="sku-alias-internal"
                  className="block text-xs font-medium text-(--foreground-muted)"
                >
                  Internal Canonical SKU *
                </label>
                <select
                  id="sku-alias-internal"
                  required
                  value={newSkuInternalId}
                  onChange={(e) => setNewSkuInternalId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
                >
                  <option value="">Select internal SKU...</option>
                  {skus.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.skuCode} — {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-(--accent-primary) px-3 py-1.5 text-xs font-medium text-white hover:bg-(--accent-primary) transition-colors duration-150"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Confirmed Alias
                </button>
              </div>
            </form>
          ) : null}

          <div className="rounded-xl border border-(--border) bg-(--surface) p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-(--foreground-subtle)" />
                  <input
                    type="search"
                    aria-label="Search SKU aliases"
                    placeholder="Search external or internal SKU..."
                    value={skuSearch}
                    onChange={(e) => setSkuSearch(e.target.value)}
                    className="rounded-lg border border-(--border) py-1.5 pl-8 pr-3 text-xs"
                  />
                </div>
                <select
                  aria-label="Filter SKU aliases by status"
                  value={skuStatusFilter}
                  onChange={(e) =>
                    setSkuStatusFilter(e.target.value as "" | AliasMappingStatus)
                  }
                  className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
                >
                  <option value="">All statuses</option>
                  {ALIAS_MAPPING_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              {canEdit ? (
                <button
                  type="button"
                  onClick={() => void handleSuggestCandidates()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-(--border) bg-(--surface-subtle) px-3 py-1.5 text-xs font-medium text-(--foreground) hover:bg-(--surface-subtle) transition-colors duration-150"
                >
                  <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                  Find Candidate Suggestions
                </button>
              ) : null}
            </div>

            <div className="overflow-x-auto rounded-lg border border-(--border)">
              <table className="min-w-full divide-y divide-(--border) text-xs">
                <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                  <tr>
                    <th className="px-3 py-2 font-medium">Internal SKU</th>
                    <th className="px-3 py-2 font-medium">External SKU</th>
                    <th className="px-3 py-2 font-medium">Source</th>
                    <th className="px-3 py-2 font-medium">Mapping Status</th>
                    <th className="px-3 py-2 font-medium">Method</th>
                    <th className="px-3 py-2 font-medium">Confidence</th>
                    <th className="px-3 py-2 font-medium">Last Updated</th>
                    {canEdit ? (
                      <th className="px-3 py-2 text-right font-medium">
                        Review
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-(--border) bg-(--surface)">
                  {!skuAliases || skuAliases.items.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canEdit ? 8 : 7}
                        className="px-4 py-6 text-center text-(--foreground-subtle)"
                      >
                        No SKU aliases mapped yet.
                      </td>
                    </tr>
                  ) : (
                    skuAliases.items.map((item) => {
                      const needsReview =
                        item.status === "UNMAPPED" ||
                        item.status === "PENDING_CONFIRMATION";
                      const chosenSkuId =
                        skuDraftTargets[item.id] ?? item.skuId ?? "";
                      return (
                        <tr key={item.id}>
                          <td className="px-3 py-2">
                            {needsReview && canEdit ? (
                              <select
                                aria-label={`Select internal SKU for ${item.externalCode}`}
                                value={chosenSkuId}
                                onChange={(e) =>
                                  setSkuDraftTargets((prev) => ({
                                    ...prev,
                                    [item.id]: e.target.value,
                                  }))
                                }
                                className="rounded border border-(--border) px-2 py-1 text-xs"
                              >
                                <option value="">Assign internal SKU...</option>
                                {skus.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.skuCode} — {s.name}
                                  </option>
                                ))}
                              </select>
                            ) : item.internalSkuCode ? (
                              <div>
                                <span className="font-mono font-medium text-(--foreground)">
                                  {item.internalSkuCode}
                                </span>
                                <div className="text-[11px] text-(--foreground-subtle)">
                                  {item.internalSkuName}
                                </div>
                              </div>
                            ) : (
                              <span className="text-(--foreground-subtle)">Unassigned</span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <span className="font-mono font-medium text-(--foreground)">
                              {item.externalCode}
                            </span>
                            {item.externalName ? (
                              <div className="text-[11px] text-(--foreground-subtle)">
                                {item.externalName}
                              </div>
                            ) : null}
                          </td>
                          <td className="px-3 py-2 text-(--foreground-muted)">
                            {item.sourceSystemName ?? "Global"}
                          </td>
                          <td className="px-3 py-2">
                            <AliasStatusBadge status={item.status} />
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] text-(--foreground-muted)">
                            {item.mappingMethod}
                          </td>
                          <td className="px-3 py-2">
                            <AliasConfidenceBadge
                              confidence={item.confidence}
                              score={item.confidenceScore}
                            />
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-(--foreground-subtle)">
                            {new Date(item.updatedAt).toLocaleString()}
                          </td>
                          {canEdit ? (
                            <td className="whitespace-nowrap px-3 py-2 text-right">
                              <div className="inline-flex items-center gap-1">
                                {item.status !== "CONFIRMED" ? (
                                  <button
                                    type="button"
                                    disabled={!chosenSkuId}
                                    onClick={() =>
                                      void handleSkuAliasAction(
                                        item,
                                        "CONFIRMED",
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-400 hover:bg-emerald-500/20 disabled:opacity-40 transition-colors duration-150"
                                  >
                                    <Check className="h-3 w-3" />
                                    Confirm
                                  </button>
                                ) : null}
                                {item.status !== "REJECTED" ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleSkuAliasAction(
                                        item,
                                        "REJECTED",
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded border border-(--border) px-2 py-1 text-[11px] text-(--foreground-muted) hover:bg-(--surface-subtle) transition-colors duration-150"
                                  >
                                    <X className="h-3 w-3" />
                                    Reject
                                  </button>
                                ) : null}
                              </div>
                            </td>
                          ) : null}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {/* TAB 2: WAREHOUSE ALIASES */}
      {activeTab === "WAREHOUSE_ALIASES" ? (
        <div className="space-y-4">
          {canEdit ? (
            <form
              onSubmit={(e) => void handleCreateWhAlias(e)}
              className="grid gap-3 rounded-xl border border-(--border) bg-(--surface) p-4 sm:grid-cols-5"
            >
              <div>
                <label
                  htmlFor="wh-alias-ext-code"
                  className="block text-xs font-medium text-(--foreground-muted)"
                >
                  External Warehouse Code *
                </label>
                <input
                  id="wh-alias-ext-code"
                  required
                  placeholder="e.g. BOM5-FBA"
                  value={newWhExtCode}
                  onChange={(e) => setNewWhExtCode(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-(--border) px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label
                  htmlFor="wh-alias-ext-name"
                  className="block text-xs font-medium text-(--foreground-muted)"
                >
                  Original Source Name (Preserved)
                </label>
                <input
                  id="wh-alias-ext-name"
                  placeholder="e.g. Amazon BOM5 Bhiwandi"
                  value={newWhExtName}
                  onChange={(e) => setNewWhExtName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-(--border) px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label
                  htmlFor="wh-alias-source"
                  className="block text-xs font-medium text-(--foreground-muted)"
                >
                  Source System
                </label>
                <select
                  id="wh-alias-source"
                  value={newWhSourceId}
                  onChange={(e) => setNewWhSourceId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
                >
                  <option value="">Global (All Sources)</option>
                  {sources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="wh-alias-internal"
                  className="block text-xs font-medium text-(--foreground-muted)"
                >
                  Internal Warehouse *
                </label>
                <select
                  id="wh-alias-internal"
                  required
                  value={newWhInternalId}
                  onChange={(e) => setNewWhInternalId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
                >
                  <option value="">Select internal warehouse...</option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-(--accent-primary) px-3 py-1.5 text-xs font-medium text-white hover:bg-(--accent-primary) transition-colors duration-150"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Warehouse Alias
                </button>
              </div>
            </form>
          ) : null}

          <div className="rounded-xl border border-(--border) bg-(--surface) p-5">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <input
                type="search"
                aria-label="Search warehouse aliases"
                placeholder="Search warehouse alias..."
                value={whSearch}
                onChange={(e) => setWhSearch(e.target.value)}
                className="rounded-lg border border-(--border) px-3 py-1.5 text-xs"
              />
              <select
                aria-label="Filter warehouse aliases by status"
                value={whStatusFilter}
                onChange={(e) =>
                  setWhStatusFilter(e.target.value as "" | AliasMappingStatus)
                }
                className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
              >
                <option value="">All statuses</option>
                {ALIAS_MAPPING_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div className="overflow-x-auto rounded-lg border border-(--border)">
              <table className="min-w-full divide-y divide-(--border) text-xs">
                <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                  <tr>
                    <th className="px-3 py-2 font-medium">
                      Internal Warehouse
                    </th>
                    <th className="px-3 py-2 font-medium">External Code</th>
                    <th className="px-3 py-2 font-medium">
                      Original Source Name
                    </th>
                    <th className="px-3 py-2 font-medium">Source</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                    <th className="px-3 py-2 font-medium">Last Updated</th>
                    {canEdit ? (
                      <th className="px-3 py-2 text-right font-medium">
                        Review
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-(--border) bg-(--surface)">
                  {!whAliases || whAliases.items.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canEdit ? 7 : 6}
                        className="px-4 py-6 text-center text-(--foreground-subtle)"
                      >
                        No warehouse aliases mapped yet.
                      </td>
                    </tr>
                  ) : (
                    whAliases.items.map((item) => {
                      const needsReview =
                        item.status === "UNMAPPED" ||
                        item.status === "PENDING_CONFIRMATION";
                      const chosenWhId =
                        whDraftTargets[item.id] ?? item.warehouseId ?? "";
                      return (
                        <tr key={item.id}>
                          <td className="px-3 py-2">
                            {needsReview && canEdit ? (
                              <select
                                aria-label={`Select internal warehouse for ${item.externalCode}`}
                                value={chosenWhId}
                                onChange={(e) =>
                                  setWhDraftTargets((prev) => ({
                                    ...prev,
                                    [item.id]: e.target.value,
                                  }))
                                }
                                className="rounded border border-(--border) px-2 py-1 text-xs"
                              >
                                <option value="">Assign warehouse...</option>
                                {warehouses.map((w) => (
                                  <option key={w.id} value={w.id}>
                                    {w.code} — {w.name}
                                  </option>
                                ))}
                              </select>
                            ) : item.internalWarehouseCode ? (
                              <div>
                                <span className="font-mono font-medium text-(--foreground)">
                                  {item.internalWarehouseCode}
                                </span>
                                <div className="text-[11px] text-(--foreground-subtle)">
                                  {item.internalWarehouseName}
                                </div>
                              </div>
                            ) : (
                              <span className="text-(--foreground-subtle)">Unassigned</span>
                            )}
                          </td>
                          <td className="px-3 py-2 font-mono font-medium text-(--foreground)">
                            {item.externalCode}
                          </td>
                          <td className="px-3 py-2 text-(--foreground-muted)">
                            {item.externalName ?? "—"}
                          </td>
                          <td className="px-3 py-2 text-(--foreground-muted)">
                            {item.sourceSystemName ?? "Global"}
                          </td>
                          <td className="px-3 py-2">
                            <AliasStatusBadge status={item.status} />
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-(--foreground-subtle)">
                            {new Date(item.updatedAt).toLocaleString()}
                          </td>
                          {canEdit ? (
                            <td className="whitespace-nowrap px-3 py-2 text-right">
                              <div className="inline-flex items-center gap-1">
                                {item.status !== "CONFIRMED" ? (
                                  <button
                                    type="button"
                                    disabled={!chosenWhId}
                                    onClick={() =>
                                      void handleWhAliasAction(
                                        item,
                                        "CONFIRMED",
                                      )
                                    }
                                    className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-400 hover:bg-emerald-500/20 disabled:opacity-40 transition-colors duration-150"
                                  >
                                    Confirm
                                  </button>
                                ) : null}
                                {item.status !== "REJECTED" ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleWhAliasAction(item, "REJECTED")
                                    }
                                    className="rounded border border-(--border) px-2 py-1 text-[11px] text-(--foreground-muted) hover:bg-(--surface-subtle) transition-colors duration-150"
                                  >
                                    Reject
                                  </button>
                                ) : null}
                              </div>
                            </td>
                          ) : null}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {/* TAB 3: SOURCE OWNERSHIP & POOL RULES */}
      {activeTab === "SOURCE_RULES" ? (
        <SourceRulesTab
          sources={sources}
          warehouses={warehouses}
          rules={rules}
          canEdit={canEdit}
          onRefresh={loadAll}
          onError={setError}
          onSuccess={setSuccess}
        />
      ) : null}

      {/* TAB 4: CONFLICTS & AUTHORITATIVE POSITIONS */}
      {activeTab === "CONFLICTS" ? (
        <ConflictsPositionsTab
          conflicts={conflicts}
          positions={positions}
          conflictStatusFilter={conflictStatusFilter}
          positionStatusFilter={positionStatusFilter}
          positionSearch={positionSearch}
          onConflictFilterChange={setConflictStatusFilter}
          onPositionFilterChange={setPositionStatusFilter}
          onPositionSearchChange={setPositionSearch}
          canEdit={canEdit}
          onRefresh={loadAll}
          onError={setError}
          onSuccess={setSuccess}
        />
      ) : null}

      {/* TAB 5: RAW RECORDS AUDIT */}
      {activeTab === "RAW_RECORDS" ? (
        <RawRecordsAuditTab
          records={rawRecords}
          search={rawSearch}
          onSearchChange={setRawSearch}
        />
      ) : null}
    </div>
  );
}
