"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ALERT_STATUSES,
  ALERT_TYPES,
  PRIORITY_BANDS,
  type AlertsSummaryStats,
  type InventoryAlertItem,
  type InventoryAlertStatus,
  type InventoryAlertType,
  type OrganizationMemberSummary,
  type PaginatedResult,
  type PriorityBand,
  type WarehouseItem,
} from "@aii/shared";
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  BellOff,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  RefreshCw,
  Search,
  Siren,
  UserCheck,
  X,
  XCircle,
} from "lucide-react";
import { PageHeader } from "@/components/app/not-implemented-panel";
import { useAppSession } from "@/components/app/session-provider";
import { StatCard, StatGrid } from "@/components/app/stat-card";
import { ApiError, apiRequest, isAbortError } from "@/lib/api-client";

const SEVERITY_BADGE: Record<PriorityBand, string> = {
  CRITICAL: "border-rose-500/40 bg-rose-500/10 text-rose-400",
  HIGH: "border-orange-500/40 bg-orange-500/10 text-orange-400",
  MEDIUM: "border-amber-500/30 bg-amber-500/10 text-amber-400",
  LOW: "border-sky-500/30 bg-sky-500/10 text-sky-400",
  INFO: "border-(--border) bg-(--surface-subtle) text-(--foreground-muted)",
};

const STATUS_BADGE: Record<InventoryAlertStatus, string> = {
  OPEN: "border-rose-500/30 bg-rose-500/10 text-rose-400",
  ACKNOWLEDGED: "border-sky-500/30 bg-sky-500/10 text-sky-400",
  RESOLVED: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  DISMISSED: "border-(--border) bg-(--surface-subtle) text-(--foreground-muted)",
};

const ALERT_TYPE_LABELS: Record<InventoryAlertType, string> = {
  CRITICAL_STOCKOUT: "Critical Stockout",
  LOW_STOCK_REORDER_THRESHOLD: "Low Stock / Reorder",
  EXCESS_INVENTORY: "Excess Inventory",
  DELAYED_PURCHASE_ORDER: "Delayed PO",
  SUPPLIER_LEAD_TIME_ISSUE: "Supplier Lead-Time Issue",
  STALE_INVENTORY_DATA: "Stale Inventory Data",
  CONFLICTING_INVENTORY_SOURCES: "Conflicting Stock Sources",
  FAILED_IMPORT: "Failed Import",
  UNMAPPED_SKU_OR_WAREHOUSE: "Unmapped SKU / WH",
  INSUFFICIENT_FORECAST_HISTORY: "Insufficient Forecast History",
};

export default function AlertsPage() {
  const { user } = useAppSession();
  const role = user?.activeOrganization?.role ?? "VIEWER";
  const canManage = role === "OWNER" || role === "ADMIN" || role === "MANAGER";
  const canAcknowledge = canManage || role === "ANALYST";

  const [summary, setSummary] = useState<AlertsSummaryStats | null>(null);
  const [items, setItems] = useState<InventoryAlertItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [warehouses, setWarehouses] = useState<WarehouseItem[]>([]);
  const [members, setMembers] = useState<OrganizationMemberSummary[]>([]);

  const [alertTypeFilter, setAlertTypeFilter] = useState<string>("");
  const [severityFilter, setSeverityFilter] = useState<"" | PriorityBand>("");
  const [statusFilter, setStatusFilter] = useState<"" | InventoryAlertStatus>(
    "",
  );
  const [warehouseFilter, setWarehouseFilter] = useState("");
  const [search, setSearch] = useState("");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [assigneeInput, setAssigneeInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [dismissReason, setDismissReason] = useState("");

  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const selected = useMemo(
    () => items.find((i) => i.id === selectedId) ?? null,
    [items, selectedId],
  );

  useEffect(() => {
    if (selected) {
      setAssigneeInput(selected.assignedToUserId ?? "");
      setNoteInput("");
      setDismissReason("");
    }
  }, [selected]);

  const loadRefs = useCallback(async () => {
    try {
      const [whRes, memRes] = await Promise.all([
        apiRequest<PaginatedResult<WarehouseItem>>("/warehouses?pageSize=100"),
        apiRequest<OrganizationMemberSummary[]>("/organizations/members").catch(
          () => [],
        ),
      ]);
      setWarehouses(whRes.items);
      setMembers(memRes);
    } catch {
      // Non-fatal
    }
  }, []);

  // `signal` comes from the effect below: five filters and a search box are
  // dependencies, so an older reply could otherwise land last and leave the
  // list showing rows the controls above it no longer ask for.
  const loadAlerts = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      qs.set("page", String(page));
      qs.set("pageSize", String(pageSize));
      if (alertTypeFilter) qs.set("alertType", alertTypeFilter);
      if (severityFilter) qs.set("severity", severityFilter);
      if (statusFilter) qs.set("status", statusFilter);
      if (warehouseFilter) qs.set("warehouseId", warehouseFilter);
      if (search.trim()) qs.set("search", search.trim());

      const [sumRes, listRes] = await Promise.all([
        apiRequest<AlertsSummaryStats>("/alerts/summary", { signal }),
        apiRequest<PaginatedResult<InventoryAlertItem>>(
          `/alerts?${qs.toString()}`,
          { signal },
        ),
      ]);
      setSummary(sumRes);
      setItems(listRes.items);
      setTotal(listRes.total);
      setSelectedId((prev) =>
        prev && listRes.items.some((i) => i.id === prev)
          ? prev
          : (listRes.items[0]?.id ?? null),
      );
    } catch (err) {
      if (isAbortError(err)) return;
      setError(
        err instanceof ApiError ? err.message : "Failed to load alerts.",
      );
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [
    page,
    alertTypeFilter,
    severityFilter,
    statusFilter,
    warehouseFilter,
    search,
  ]);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    const controller = new AbortController();
    void loadAlerts(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadAlerts]);

  async function handleSync() {
    setSyncing(true);
    setError(null);
    setBanner(null);
    try {
      const res = await apiRequest<{
        evaluatedCount: number;
        createdCount: number;
        updatedCount: number;
        reopenedCount: number;
        unchangedSkippedCount: number;
        autoResolvedCount: number;
      }>("/alerts/sync", { method: "POST", body: {} });
      setBanner(
        `Evaluated ${res.evaluatedCount} rule signals: ${res.createdCount} new, ${res.updatedCount} updated, ${res.reopenedCount} reopened, ${res.unchangedSkippedCount} unchanged duplicates skipped, ${res.autoResolvedCount} auto-resolved.`,
      );
      await loadAlerts();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to run alerts evaluation.",
      );
    } finally {
      setSyncing(false);
    }
  }

  async function performAction(
    path: string,
    body: Record<string, unknown>,
    successMsg: string,
  ) {
    setBusy(true);
    setError(null);
    setBanner(null);
    try {
      const updated = await apiRequest<InventoryAlertItem>(path, {
        method: "POST",
        body,
      });
      setItems((prev) =>
        prev.map((a) => (a.id === updated.id ? updated : a)),
      );
      const sumRes = await apiRequest<AlertsSummaryStats>("/alerts/summary");
      setSummary(sumRes);
      setBanner(successMsg);
      setNoteInput("");
      setDismissReason("");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Alert update failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Operational Alerts Center"
        description="Deduplicated alerts for stockouts, excess stock, delayed POs, supplier lead-time drift, stale data, stock conflicts, failed imports, unmapped aliases, and forecast gaps."
        actions={
          canManage ? (
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleSync()}
              className="inline-flex items-center gap-2 rounded-lg bg-(--accent-primary) px-4 py-2 text-sm font-medium text-white hover:bg-(--accent-primary-hover) disabled:opacity-60 transition-colors duration-150 disabled:cursor-not-allowed"
            >
              <RefreshCw
                className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`}
              />
              {syncing ? "Evaluating Alerts..." : "Evaluate & Sync Alerts"}
            </button>
          ) : undefined
        }
      />

      {summary && (
        <div className="flex items-center gap-2 rounded-xl border border-(--border) bg-(--surface-subtle) px-4 py-2.5 text-xs text-(--foreground-muted)">
          <BellOff className="h-4 w-4 shrink-0 text-(--foreground-subtle)" />
          <span>{summary.externalNotificationsNotice}</span>
        </div>
      )}

      {banner && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-400">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{banner}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {summary && (
        <StatGrid label="Alert summary">
          <StatCard label="Open alerts" value={summary.totalOpen} icon={Bell} />
          {/* Tone follows the number: nothing open is not a warning. */}
          <StatCard
            label="Critical open"
            value={summary.criticalOpen}
            tone={summary.criticalOpen > 0 ? "critical" : "neutral"}
            icon={Siren}
          />
          <StatCard
            label="High open"
            value={summary.highOpen}
            tone={summary.highOpen > 0 ? "warning" : "neutral"}
            icon={AlertTriangle}
          />
          <StatCard
            label="Acknowledged"
            value={summary.totalAcknowledged}
            tone="info"
            icon={Eye}
          />
          <StatCard
            label="Resolved"
            value={summary.totalResolved}
            tone="positive"
            icon={CheckCircle2}
          />
          <StatCard
            label="Dismissed"
            value={summary.totalDismissed}
            icon={XCircle}
          />
        </StatGrid>
      )}

      {/* Filters */}
      <div className="grid gap-3 rounded-xl border border-(--border) bg-(--surface) p-4 md:grid-cols-6">
        <div className="relative md:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-(--foreground-subtle)" />
          <input
            type="text"
            aria-label="Search alerts"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search alert message, SKU, or warehouse..."
            className="w-full rounded-lg border border-(--border) py-2 pl-9 pr-3 text-sm focus:border-(--accent-primary)"
          />
        </div>

        <select
          aria-label="Filter by alert type"
          value={alertTypeFilter}
          onChange={(e) => {
            setPage(1);
            setAlertTypeFilter(e.target.value);
          }}
          className="rounded-lg border border-(--border) px-3 py-2 text-sm focus:border-(--accent-primary)"
        >
          <option value="">All Alert Types</option>
          {ALERT_TYPES.map((t) => (
            <option key={t} value={t}>
              {ALERT_TYPE_LABELS[t]}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by severity"
          value={severityFilter}
          onChange={(e) => {
            setPage(1);
            setSeverityFilter(e.target.value as "" | PriorityBand);
          }}
          className="rounded-lg border border-(--border) px-3 py-2 text-sm focus:border-(--accent-primary)"
        >
          <option value="">All Severities</option>
          {PRIORITY_BANDS.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by alert status"
          value={statusFilter}
          onChange={(e) => {
            setPage(1);
            setStatusFilter(e.target.value as "" | InventoryAlertStatus);
          }}
          className="rounded-lg border border-(--border) px-3 py-2 text-sm focus:border-(--accent-primary)"
        >
          <option value="">All Statuses</option>
          {ALERT_STATUSES.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by warehouse"
          value={warehouseFilter}
          onChange={(e) => {
            setPage(1);
            setWarehouseFilter(e.target.value);
          }}
          className="rounded-lg border border-(--border) px-3 py-2 text-sm focus:border-(--accent-primary)"
        >
          <option value="">All Warehouses</option>
          {warehouses.map((w) => (
            <option key={w.id} value={w.id}>
              {w.code} — {w.name}
            </option>
          ))}
        </select>
      </div>

      <div className="grid gap-6 xl:grid-cols-12">
        <div
          className={
            selected ? "xl:col-span-7 space-y-4" : "xl:col-span-12 space-y-4"
          }
        >
          <div className="overflow-hidden rounded-xl border border-(--border) bg-(--surface)">
            {loading ? (
              <div className="space-y-3 p-6">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-12 animate-pulse rounded bg-(--surface-subtle)"
                  />
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <AlertTriangle className="mx-auto h-8 w-8 text-(--foreground-subtle)" />
                <p className="mt-2 text-sm font-semibold text-(--foreground)">
                  No alerts match these filters
                </p>
                <p className="mt-1 text-xs text-(--foreground-subtle)">
                  Click Evaluate & Sync Alerts to scan stockouts, POs, imports,
                  data staleness, and aliases.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                    <tr>
                      <th className="px-3 py-3 font-semibold">Severity</th>
                      <th className="px-3 py-3 font-semibold">Condition</th>
                      <th className="px-3 py-3 font-semibold">Scope</th>
                      <th className="px-3 py-3 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-(--border)">
                    {items.map((a) => (
                      <tr
                        key={a.id}
                        onClick={() => setSelectedId(a.id)}
                        className={`cursor-pointer hover:bg-(--surface-subtle) ${a.id === selectedId ? "bg-(--accent-primary-soft)" : ""}`}
                      >
                        <td className="px-3 py-3">
                          <span
                            className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-semibold ${SEVERITY_BADGE[a.severity]}`}
                          >
                            {a.severity}
                          </span>
                          {a.reopenedCount > 0 && (
                            <span className="mt-1 block text-[10px] text-rose-400">
                              Reopened {a.reopenedCount}×
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <p className="font-semibold text-(--foreground)">
                            {ALERT_TYPE_LABELS[
                              a.alertType as InventoryAlertType
                            ] ?? a.alertType}
                          </p>
                          <p className="text-(--foreground-muted) line-clamp-2">
                            {a.message}
                          </p>
                        </td>
                        <td className="px-3 py-3 text-(--foreground-muted)">
                          {a.skuCode && (
                            <span className="block font-mono text-(--foreground)">
                              {a.skuCode}
                            </span>
                          )}
                          {a.warehouseCode && <span>WH: {a.warehouseCode}</span>}
                          {!a.skuCode && !a.warehouseCode && <span>Org-wide</span>}
                        </td>
                        <td className="px-3 py-3">
                          <span
                            className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-medium ${STATUS_BADGE[a.status]}`}
                          >
                            {a.status}
                          </span>
                          {a.assignedToName && (
                            <span className="mt-0.5 block text-[10px] text-(--foreground-subtle)">
                              {a.assignedToName}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {total > pageSize && (
              <div className="flex items-center justify-between border-t border-(--border) px-4 py-3 text-xs text-(--foreground-muted)">
                <span>
                  Page {page} of {totalPages} ({total} alerts)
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
                    disabled={page >= totalPages}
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

        {selected && (
          <div className="xl:col-span-5">
            <div className="sticky top-4 space-y-4 rounded-xl border border-(--border) bg-(--surface) p-5 shadow-(--elev-card) text-xs">
              <div className="flex items-start justify-between gap-2 border-b border-(--border) pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-semibold ${SEVERITY_BADGE[selected.severity]}`}
                    >
                      {selected.severity}
                    </span>
                    <span
                      className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-medium ${STATUS_BADGE[selected.status]}`}
                    >
                      {selected.status}
                    </span>
                  </div>
                  <h2 className="mt-1.5 text-sm font-semibold text-(--foreground)">
                    {selected.message}
                  </h2>
                </div>
                <button
                  type="button"
                  aria-label="Close alert detail"
                  onClick={() => setSelectedId(null)}
                  className="rounded p-1 text-(--foreground-subtle) hover:bg-(--surface-subtle) transition-colors duration-150"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {selected.recommendedAction && (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-emerald-300">
                  <strong>Recommended Action:</strong>{" "}
                  {selected.recommendedAction}
                </div>
              )}

              <Link
                href={selected.relatedPath}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-(--surface) px-3 py-1.5 font-medium text-emerald-400 hover:bg-emerald-500/10 transition-colors duration-150"
              >
                Open Related Record
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>

              {Object.keys(selected.evidence).length > 0 && (
                <div className="rounded-lg border border-(--border) p-3">
                  <p className="mb-1.5 font-semibold text-(--foreground)">
                    Alert Evidence & Source Data
                  </p>
                  <div className="space-y-1">
                    {Object.entries(selected.evidence).map(([k, v]) => (
                      <div
                        key={k}
                        className="flex justify-between gap-2 border-b border-(--border) py-0.5"
                      >
                        <span className="text-(--foreground-subtle)">{k}</span>
                        <span className="font-mono text-(--foreground)">
                          {typeof v === "object"
                            ? JSON.stringify(v)
                            : String(v ?? "null")}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {canAcknowledge && (
                <div className="space-y-2.5 rounded-lg border border-(--border) bg-(--surface-subtle)/70 p-3">
                  <input
                    type="text"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder="Optional note..."
                    className="w-full rounded border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
                  />
                  <div className="flex flex-wrap gap-2">
                    {selected.status === "OPEN" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void performAction(
                            `/alerts/${selected.id}/acknowledge`,
                            { note: noteInput || undefined },
                            "Alert acknowledged.",
                          )
                        }
                        className="rounded border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 font-medium text-sky-400 hover:bg-sky-500/20 transition-colors duration-150"
                      >
                        Acknowledge
                      </button>
                    )}
                    {canManage && selected.status !== "RESOLVED" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void performAction(
                            `/alerts/${selected.id}/resolve`,
                            { note: noteInput || undefined },
                            "Alert marked resolved.",
                          )
                        }
                        className="rounded bg-(--accent-primary) px-3 py-1 font-medium text-white hover:bg-(--accent-primary-hover) transition-colors duration-150"
                      >
                        Resolve
                      </button>
                    )}
                  </div>

                  {canManage && selected.status !== "DISMISSED" && (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={dismissReason}
                        onChange={(e) => setDismissReason(e.target.value)}
                        placeholder="Dismissal reason..."
                        className="flex-1 rounded border border-(--border) bg-(--surface) px-2.5 py-1 text-xs"
                      />
                      <button
                        type="button"
                        disabled={busy || dismissReason.trim().length < 2}
                        onClick={() =>
                          void performAction(
                            `/alerts/${selected.id}/dismiss`,
                            { reason: dismissReason.trim() },
                            "Alert dismissed.",
                          )
                        }
                        className="rounded border border-(--border-strong) bg-(--surface) px-2.5 py-1 font-medium text-(--foreground-muted) hover:bg-(--surface-subtle) disabled:opacity-50 transition-colors duration-150"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}

                  {canManage && members.length > 0 && (
                    <div className="flex items-center gap-2 border-t border-(--border) pt-2">
                      <UserCheck className="h-3.5 w-3.5 text-(--foreground-subtle)" />
                      <select
                        aria-label="Assign alert teammate"
                        value={assigneeInput}
                        onChange={(e) => setAssigneeInput(e.target.value)}
                        className="flex-1 rounded border border-(--border) bg-(--surface) px-2 py-1 text-xs"
                      >
                        <option value="">Assign teammate...</option>
                        {members.map((m) => (
                          <option key={m.userId} value={m.userId}>
                            {m.fullName} ({m.role})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={busy || !assigneeInput}
                        onClick={() =>
                          void performAction(
                            `/alerts/${selected.id}/assign`,
                            { assigneeUserId: assigneeInput },
                            "Alert assigned.",
                          )
                        }
                        className="rounded border border-(--border-strong) bg-(--surface) px-2.5 py-1 font-medium text-(--foreground) hover:bg-(--surface-subtle) transition-colors duration-150"
                      >
                        Assign
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div>
                <p className="mb-1.5 font-semibold text-(--foreground)">
                  Alert History ({selected.actions.length})
                </p>
                <div className="max-h-40 space-y-1.5 overflow-y-auto">
                  {selected.actions.map((act) => (
                    <div
                      key={act.id}
                      className="flex justify-between gap-2 rounded border border-(--border) px-2.5 py-1.5"
                    >
                      <div>
                        <span className="font-semibold text-(--foreground)">
                          {act.action}
                        </span>
                        {act.actorName && (
                          <span className="text-(--foreground-subtle)">
                            {" "}
                            by {act.actorName}
                          </span>
                        )}
                        {act.note && (
                          <p className="text-(--foreground-muted)">{act.note}</p>
                        )}
                      </div>
                      <span className="flex shrink-0 items-center gap-1 text-[10px] text-(--foreground-subtle)">
                        <Clock className="h-3 w-3" />
                        {new Date(act.actedAt).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
