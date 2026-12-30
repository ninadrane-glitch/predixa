"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  OperationalMonitoringStatus,
  PaginatedResult,
  ReportDefinitionMeta,
  ReportPreviewResponse,
  ReportType,
  SkuItem,
  WarehouseItem,
} from "@aii/shared";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Clock,
  Download,
  FileSpreadsheet,
  RefreshCw,
} from "lucide-react";
import { PageHeader } from "@/components/app/not-implemented-panel";
import {
  ApiError,
  apiRequest,
  getApiBaseUrl,
  isAbortError,
} from "@/lib/api-client";

type ColumnKind = "number" | "code" | "text";

/**
 * Indian digit grouping, matching the rest of the app, and at most two
 * decimals. The API returns raw quotients, so the preview was printing stock
 * cover as "62.6084 days" and daily demand as "2.7273" — precision the inputs
 * do not support, and eight characters where four would do. The export keeps
 * the full value; this is the on-screen reading of it.
 */
const previewNumber = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

/** Looks like an identifier: a SKU, a PO number, a warehouse code. */
const CODE_SHAPE = /^[A-Z0-9][A-Z0-9]*(?:[._/-][A-Z0-9]+)+$/;

/**
 * Every report is a different dataset and the API sends only a key and a
 * label per column, so the table cannot be told what a column holds — it has
 * to read the column. A column is numeric only if every value present in it is
 * a number, and a code only if every value present looks like an identifier; a
 * single exception falls back to plain text, which is always safe.
 *
 * This matters for more than looks. Figures that are not right-aligned and
 * tabular cannot be compared down the column, which is what a report is for,
 * and "DEV-NEGCORR-05" set as prose breaks at its hyphens into three lines on
 * a phone.
 */
function deriveColumnKinds(
  columns: readonly { key: string }[],
  rows: readonly Record<string, string | number | boolean | null>[],
): Record<string, ColumnKind> {
  const kinds: Record<string, ColumnKind> = {};
  for (const { key } of columns) {
    let seen = 0;
    let numbers = 0;
    let codes = 0;
    for (const row of rows) {
      const v = row[key];
      if (v === null || v === undefined || v === "") continue;
      seen += 1;
      if (typeof v === "number") {
        numbers += 1;
        continue;
      }
      if (typeof v === "string" && CODE_SHAPE.test(v)) codes += 1;
    }
    kinds[key] = seen === 0 ? "text" : numbers === seen ? "number" : codes === seen ? "code" : "text";
  }
  return kinds;
}

export default function ReportsPage() {
  const [definitions, setDefinitions] = useState<ReportDefinitionMeta[]>([]);
  const [selectedReport, setSelectedReport] =
    useState<ReportType>("INVENTORY_HEALTH");
  const [preview, setPreview] = useState<ReportPreviewResponse | null>(null);
  const [monitoring, setMonitoring] =
    useState<OperationalMonitoringStatus | null>(null);

  const [warehouses, setWarehouses] = useState<WarehouseItem[]>([]);
  const [skus, setSkus] = useState<SkuItem[]>([]);

  const columnKinds = useMemo(
    () => (preview ? deriveColumnKinds(preview.columns, preview.rows) : {}),
    [preview],
  );

  // Filters
  const [warehouseId, setWarehouseId] = useState("");
  const [skuId, setSkuId] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [loading, setLoading] = useState(true);
  const [exportingFormat, setExportingFormat] = useState<"CSV" | "XLSX" | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  const loadRefs = useCallback(async () => {
    try {
      const [defsRes, monRes, whRes, skuRes] = await Promise.all([
        apiRequest<ReportDefinitionMeta[]>("/reports/definitions"),
        apiRequest<OperationalMonitoringStatus>("/reports/monitoring"),
        apiRequest<PaginatedResult<WarehouseItem>>("/warehouses?pageSize=100"),
        apiRequest<PaginatedResult<SkuItem>>("/skus?pageSize=100"),
      ]);
      setDefinitions(defsRes);
      setMonitoring(monRes);
      setWarehouses(whRes.items);
      setSkus(skuRes.items);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to load operational monitoring & report definitions.",
      );
    }
  }, []);

  const loadPreview = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams();
        qs.set("page", String(page));
        qs.set("pageSize", String(pageSize));
        if (warehouseId) qs.set("warehouseId", warehouseId);
        if (skuId) qs.set("skuId", skuId);
        if (startDate) qs.set("startDate", startDate);
        if (endDate) qs.set("endDate", endDate);

        const res = await apiRequest<ReportPreviewResponse>(
          `/reports/${selectedReport}/preview?${qs.toString()}`,
          { signal },
        );
        setPreview(res);
      } catch (err) {
        if (isAbortError(err)) return;
        setError(
          err instanceof ApiError
            ? err.message
            : "Failed to load report preview.",
        );
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [selectedReport, page, warehouseId, skuId, startDate, endDate],
  );

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    const controller = new AbortController();
    void loadPreview(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadPreview]);

  async function handleExport(format: "CSV" | "XLSX") {
    setExportingFormat(format);
    setError(null);
    try {
      const qs = new URLSearchParams();
      qs.set("format", format);
      if (warehouseId) qs.set("warehouseId", warehouseId);
      if (skuId) qs.set("skuId", skuId);
      if (startDate) qs.set("startDate", startDate);
      if (endDate) qs.set("endDate", endDate);

      const res = await fetch(
        `${getApiBaseUrl()}/reports/${selectedReport}/export?${qs.toString()}`,
        {
          method: "GET",
          credentials: "include",
        },
      );
      if (!res.ok) {
        throw new Error(`Export failed with HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${selectedReport.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.${format.toLowerCase()}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : `Failed to export ${format} report.`,
      );
    } finally {
      setExportingFormat(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & Operational Monitoring"
        description="Download filtered CSV/XLSX operational reports with full currency/date metadata and inspect pipeline freshness, import failures, and worker queue health."
        actions={
          <button
            type="button"
            onClick={() => {
              void loadRefs();
              void loadPreview();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-(--border) bg-(--surface) px-3 py-2 text-xs font-medium text-(--foreground-muted) hover:bg-(--surface-subtle) transition-colors duration-150"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Status
          </button>
        }
      />

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Operational Monitoring Panel */}
      {monitoring && (
        <section
          aria-label="Operational monitoring"
          className="rounded-xl border border-(--border) bg-(--surface) p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-(--accent-primary)" />
              <h2 className="text-base font-semibold text-(--foreground)">
                Pipeline & Dataset Monitoring
              </h2>
            </div>
            <span
              className={`rounded border px-2 py-0.5 text-[11px] font-medium ${
                monitoring.backgroundQueueHealth.status === "CONNECTED"
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                  : "border-(--border) bg-(--surface-subtle) text-(--foreground-muted)"
              }`}
            >
              Queues: {monitoring.backgroundQueueHealth.status}
            </span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5 text-xs">
            <div className="rounded-lg border border-(--border) p-3">
              <span className="text-(--foreground-subtle)">Last Inventory Import</span>
              <p className="mt-1 font-semibold text-(--foreground)">
                {monitoring.lastSuccessfulInventoryImportAt
                  ? new Date(
                      monitoring.lastSuccessfulInventoryImportAt,
                    ).toLocaleString()
                  : "None yet"}
              </p>
              {monitoring.lastSuccessfulInventoryImportFile && (
                <span className="block truncate text-[11px] text-(--foreground-subtle)">
                  {monitoring.lastSuccessfulInventoryImportFile}
                </span>
              )}
            </div>

            <div className="rounded-lg border border-(--border) p-3">
              <span className="text-(--foreground-subtle)">Last Sales Date</span>
              <p className="mt-1 font-semibold text-(--foreground)">
                {monitoring.lastSalesDate ?? "Unavailable"}
              </p>
            </div>

            <div className="rounded-lg border border-(--border) p-3">
              <span className="text-(--foreground-subtle)">Last Inventory Snapshot</span>
              <p className="mt-1 font-semibold text-(--foreground)">
                {monitoring.lastInventorySnapshotAt
                  ? new Date(
                      monitoring.lastInventorySnapshotAt,
                    ).toLocaleString()
                  : "Unavailable"}
              </p>
            </div>

            <div className="rounded-lg border border-(--border) p-3">
              <span className="text-(--foreground-subtle)">Failed / Error Imports</span>
              <p
                className={`mt-1 text-lg font-semibold ${monitoring.failedImportsCount > 0 ? "text-rose-400" : "text-(--foreground)"}`}
              >
                {monitoring.failedImportsCount}
              </p>
            </div>

            <div className="rounded-lg border border-(--border) p-3">
              <span className="text-(--foreground-subtle)">Unresolved Mapping Issues</span>
              <p className="mt-1 font-semibold text-(--foreground)">
                {monitoring.unresolvedMappingIssues.unmappedSkuAliases} SKU ·{" "}
                {monitoring.unresolvedMappingIssues.unmappedWarehouseAliases} WH ·{" "}
                {monitoring.unresolvedMappingIssues.openReconciliationConflicts}{" "}
                Conflicts
              </p>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2 text-xs">
            <div className="rounded-lg border border-(--border) bg-(--surface-subtle) p-3">
              <p className="font-semibold text-(--foreground)">Dataset Freshness</p>
              <div className="mt-2 space-y-1.5">
                {monitoring.staleDatasets.map((d) => (
                  <div
                    key={d.dataset}
                    className="flex items-center justify-between"
                  >
                    <span className="text-(--foreground-muted)">{d.dataset}</span>
                    <span
                      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold ${
                        d.isStale
                          ? "bg-amber-500/20 text-amber-400"
                          : "bg-emerald-500/20 text-emerald-400"
                      }`}
                    >
                      {d.isStale ? (
                        <AlertTriangle className="h-3 w-3" />
                      ) : (
                        <Clock className="h-3 w-3" />
                      )}
                      {d.ageHours !== null ? `${d.ageHours}h old` : "Missing"} (
                      {d.isStale ? "Stale" : "Fresh"})
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-(--border) bg-(--surface-subtle) p-3">
              <p className="font-semibold text-(--foreground)">
                Background Worker Queues
              </p>
              <p className="mt-1 text-[11px] text-(--foreground-muted)">
                {monitoring.backgroundQueueHealth.note}
              </p>
              {monitoring.backgroundQueueHealth.queues.length > 0 && (
                <div className="mt-2 space-y-1">
                  {monitoring.backgroundQueueHealth.queues.map((q) => (
                    <div
                      key={q.name}
                      className="flex justify-between text-[11px] text-(--foreground-muted)"
                    >
                      <span className="font-mono">{q.name}</span>
                      <span>
                        wait {q.waiting} · active {q.active} · failed {q.failed}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Report Catalog Selector */}
      <section aria-label="Report catalog" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {definitions.map((def) => {
          const active = def.reportType === selectedReport;
          return (
            <button
              key={def.reportType}
              type="button"
              onClick={() => {
                setPage(1);
                setSelectedReport(def.reportType);
              }}
              className={`rounded-xl border p-3.5 text-left transition ${
                active
                  ? "border-(--accent-primary) bg-(--accent-primary-soft) shadow-(--elev-card)"
                  : "border-(--border) bg-(--surface) hover:border-(--border-strong)"
              }`}
            >
              <p className="text-xs font-semibold text-(--foreground)">{def.title}</p>
              <p className="mt-1 text-[11px] text-(--foreground-subtle) line-clamp-2">
                {def.description}
              </p>
            </button>
          );
        })}
      </section>

      {/* Filters & Export Bar */}
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-(--border) bg-(--surface) p-4">
        <div className="grid flex-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor="rep-wh"
              className="mb-1 block text-[11px] font-medium text-(--foreground-subtle)"
            >
              Warehouse
            </label>
            <select
              id="rep-wh"
              value={warehouseId}
              onChange={(e) => {
                setPage(1);
                setWarehouseId(e.target.value);
              }}
              className="w-full rounded-lg border border-(--border) px-2.5 py-1.5 text-xs"
            >
              <option value="">All Warehouses</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code} — {w.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="rep-sku"
              className="mb-1 block text-[11px] font-medium text-(--foreground-subtle)"
            >
              SKU
            </label>
            <select
              id="rep-sku"
              value={skuId}
              onChange={(e) => {
                setPage(1);
                setSkuId(e.target.value);
              }}
              className="w-full rounded-lg border border-(--border) px-2.5 py-1.5 text-xs"
            >
              <option value="">All SKUs</option>
              {skus.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.skuCode} — {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="rep-start"
              className="mb-1 block text-[11px] font-medium text-(--foreground-subtle)"
            >
              Start Date
            </label>
            <input
              id="rep-start"
              type="date"
              value={startDate}
              onChange={(e) => {
                setPage(1);
                setStartDate(e.target.value);
              }}
              className="w-full rounded-lg border border-(--border) px-2.5 py-1.5 text-xs"
            />
          </div>

          <div>
            <label
              htmlFor="rep-end"
              className="mb-1 block text-[11px] font-medium text-(--foreground-subtle)"
            >
              End Date
            </label>
            <input
              id="rep-end"
              type="date"
              value={endDate}
              onChange={(e) => {
                setPage(1);
                setEndDate(e.target.value);
              }}
              className="w-full rounded-lg border border-(--border) px-2.5 py-1.5 text-xs"
            />
          </div>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            disabled={exportingFormat !== null}
            onClick={() => void handleExport("CSV")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-(--border-strong) bg-(--surface) px-3.5 py-2 text-xs font-semibold text-(--foreground) hover:bg-(--surface-subtle) disabled:opacity-60 transition-colors duration-150"
          >
            <Download className="h-3.5 w-3.5" />
            {exportingFormat === "CSV" ? "Exporting..." : "Export CSV"}
          </button>
          <button
            type="button"
            disabled={exportingFormat !== null}
            onClick={() => void handleExport("XLSX")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-(--accent-primary) px-3.5 py-2 text-xs font-semibold text-white hover:bg-(--accent-primary-hover) disabled:opacity-60 transition-colors duration-150 disabled:cursor-not-allowed"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            {exportingFormat === "XLSX" ? "Exporting..." : "Export XLSX"}
          </button>
        </div>
      </div>

      {/* Live Preview Table */}
      <div className="overflow-hidden rounded-xl border border-(--border) bg-(--surface)">
        {preview && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--border) bg-(--surface-subtle) px-4 py-3 text-xs text-(--foreground-muted)">
            <div>
              <strong className="text-(--foreground)">{preview.title}</strong> ·{" "}
              <span>
                Currency: {preview.currencyCode} ({preview.timezone})
              </span>
            </div>
            <div className="text-[11px]">
              Generated: {new Date(preview.generatedAt).toLocaleString()} ·
              Snapshot:{" "}
              {preview.dataDates.latestInventorySnapshotAt
                ? new Date(
                    preview.dataDates.latestInventorySnapshotAt,
                  ).toLocaleDateString()
                : "N/A"}{" "}
              · Sales: {preview.dataDates.latestSalesDate ?? "N/A"}
            </div>
          </div>
        )}

        {loading ? (
          <div className="space-y-3 p-6">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-10 animate-pulse rounded bg-(--surface-subtle)" />
            ))}
          </div>
        ) : !preview || preview.rows.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-(--foreground-subtle)">
            No verified records match this report and filter selection yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                <tr>
                  {preview.columns.map((c) => (
                    <th
                      key={c.key}
                      className={`px-3 py-2.5 font-semibold ${
                        columnKinds[c.key] === "number" ? "text-right" : ""
                      }`}
                    >
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-(--border)">
                {preview.rows.map((r, idx) => (
                  <tr key={idx} className="hover:bg-(--surface-subtle) transition-colors duration-150">
                    {preview.columns.map((c) => {
                      const kind = columnKinds[c.key];
                      return (
                        <td
                          key={c.key}
                          className={`px-3 py-2.5 text-(--foreground-muted) ${
                            kind === "number"
                              ? "text-right tabular-nums"
                              : kind === "code"
                                ? "font-mono"
                                : ""
                          }`}
                        >
                          {r[c.key] === null || r[c.key] === undefined ? (
                            <span className="text-(--foreground-subtle)">Unavailable</span>
                          ) : typeof r[c.key] === "number" ? (
                            previewNumber.format(r[c.key] as number)
                          ) : (
                            String(r[c.key])
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {preview && preview.totalRows > pageSize && (
          <div className="flex items-center justify-between border-t border-(--border) px-4 py-3 text-xs text-(--foreground-muted)">
            <span>
              Page {preview.page} of {preview.totalPages} ({preview.totalRows}{" "}
              rows)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded border border-(--border) px-3 py-1 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= preview.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded border border-(--border) px-3 py-1 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
