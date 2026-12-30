"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Download,
  List,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { PageHeader } from "@/components/app/not-implemented-panel";
import { StatCard, StatGrid } from "@/components/app/stat-card";
import { useAppSession } from "@/components/app/session-provider";
import { ApiError, apiRequest, isAbortError } from "@/lib/api-client";

const BUCKETS = [
  { value: "available", label: "Available", hint: "Sellable right now" },
  { value: "onHand", label: "On Hand", hint: "Physically in the warehouse" },
  { value: "reserved", label: "Reserved", hint: "Allocated to open orders" },
  { value: "damaged", label: "Damaged", hint: "Not sellable" },
  { value: "blocked", label: "Blocked", hint: "Held back from sale" },
  { value: "inTransit", label: "In Transit", hint: "Not yet received anywhere" },
] as const;

type Bucket = (typeof BUCKETS)[number]["value"];
type Grouping = "GROUPED" | "WAREHOUSE";
type Channel = "AMAZON" | "OWN";

const CHANNEL_SECTIONS: { channel: Channel; title: string; hint: string }[] = [
  {
    channel: "OWN",
    title: "Your warehouses",
    hint: "Own and 3PL locations you can ship from and transfer between",
  },
  {
    channel: "AMAZON",
    title: "Amazon (AMZ)",
    hint: "Every Amazon fulfilment centre, added up — Amazon places the stock, not you",
  },
];

interface MatrixCellMember {
  warehouseId: string;
  quantity: number | null;
}
interface MatrixCell {
  columnKey: string;
  quantity: number | null;
  hasConflict: boolean;
  conflictedSkuCount: number;
  members: MatrixCellMember[];
}
interface MatrixColumnMember {
  warehouseId: string;
  code: string;
  name: string;
  memberLabel: string;
  total: number | null;
  conflictedCount: number;
}
interface MatrixColumn {
  key: string;
  label: string;
  channel: Channel;
  members: MatrixColumnMember[];
  total: number | null;
  conflictedCount: number;
  groupingBasis: string;
}
interface MatrixRow {
  productKey: string;
  productName: string;
  skuCodes: string[];
  cells: MatrixCell[];
  total: number | null;
  conflictedCount: number;
}
interface MatrixResult {
  bucket: Bucket;
  grouping: Grouping;
  asOf: string;
  columns: MatrixColumn[];
  rows: MatrixRow[];
  grandTotal: number | null;
  conflictedPositionCount: number;
  missingSourcePriority: boolean;
  productCount: number;
  skuCount: number;
  warehouseCount: number;
  physicalWarehouseCount: number;
  warnings: string[];
}

/**
 * One header cell in the table. An expanded group is replaced by its members,
 * so a quantity is shown in exactly one place and no total can double-count.
 */
interface DisplayColumn {
  key: string;
  label: string;
  sublabel: string | null;
  channel: Channel;
  columnIndex: number;
  warehouseId: string | null;
  code: string | null;
}

function formatQty(value: number | null): string {
  if (value === null) return "—";
  return value.toLocaleString("en-IN");
}

export default function StockMatrixPage() {
  const { user } = useAppSession();
  const role = user?.activeOrganization?.role ?? "VIEWER";
  const canConfigure = role === "OWNER" || role === "ADMIN" || role === "MANAGER";

  const [data, setData] = useState<MatrixResult | null>(null);
  const [bucket, setBucket] = useState<Bucket>("available");
  const [grouping, setGrouping] = useState<Grouping>("GROUPED");
  const [hiddenColumns, setHiddenColumns] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fixing, setFixing] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const res = await apiRequest<MatrixResult>(
          `/stock-matrix?bucket=${bucket}&grouping=${grouping}`,
          { signal },
        );
        setData(res);
      } catch (err) {
        if (isAbortError(err)) return;
        setError(
          err instanceof ApiError
            ? err.message
            : "Failed to load the stock matrix.",
        );
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [bucket, grouping],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => {
      controller.abort();
    };
  }, [load]);

  const columns = useMemo(() => data?.columns ?? [], [data]);

  /** The group columns that are shown; every total is computed from these. */
  const visibleColumns = useMemo(
    () => columns.map((c, i) => ({ col: c, index: i })).filter(({ col }) => !hiddenColumns.has(col.key)),
    [columns, hiddenColumns],
  );

  /** The header cells, after expanding whichever groups are open. */
  const displayColumns = useMemo((): DisplayColumn[] => {
    const out: DisplayColumn[] = [];
    for (const { col, index } of visibleColumns) {
      if (col.members.length > 1 && expanded.has(col.key)) {
        for (const member of col.members) {
          out.push({
            key: `${col.key}:${member.warehouseId}`,
            label: col.label,
            sublabel: member.memberLabel,
            channel: col.channel,
            columnIndex: index,
            warehouseId: member.warehouseId,
            code: member.code,
          });
        }
      } else {
        out.push({
          key: col.key,
          label: col.label,
          sublabel: col.members.length > 1 ? `${String(col.members.length)} warehouses` : null,
          channel: col.channel,
          columnIndex: index,
          warehouseId: col.members.length === 1 ? col.members[0]!.warehouseId : null,
          code: col.members.length === 1 ? col.members[0]!.code : null,
        });
      }
    }
    return out;
  }, [visibleColumns, expanded]);

  const sections = useMemo(
    () =>
      CHANNEL_SECTIONS.map((s) => ({
        ...s,
        columns: displayColumns.filter((c) => c.channel === s.channel),
      })).filter((s) => s.columns.length > 0),
    [displayColumns],
  );

  const quantityAt = useCallback(
    (row: MatrixRow, display: DisplayColumn): number | null => {
      const cell = row.cells[display.columnIndex];
      if (!cell) return null;
      if (display.warehouseId === null) return cell.quantity;
      // A one-warehouse column carries no member split; its cell total is the member's.
      if (cell.members.length === 0) return cell.quantity;
      return cell.members.find((m) => m.warehouseId === display.warehouseId)?.quantity ?? null;
    },
    [],
  );

  // Totals always add up the group columns, never the expanded members, so
  // opening a group cannot change a total.
  const visibleRowTotal = useCallback(
    (row: MatrixRow): number | null => {
      let total: number | null = null;
      for (const { index } of visibleColumns) {
        const q = row.cells[index]?.quantity ?? null;
        if (q === null) continue;
        total = (total ?? 0) + q;
      }
      return total;
    },
    [visibleColumns],
  );

  const visibleGrandTotal = useMemo(() => {
    if (!data) return null;
    let total: number | null = null;
    for (const row of data.rows) {
      const t = visibleRowTotal(row);
      if (t === null) continue;
      total = (total ?? 0) + t;
    }
    return total;
  }, [data, visibleRowTotal]);

  const displayColumnTotal = useCallback(
    (display: DisplayColumn): number | null => {
      if (!data) return null;
      let total: number | null = null;
      for (const row of data.rows) {
        const q = quantityAt(row, display);
        if (q === null) continue;
        total = (total ?? 0) + q;
      }
      return total;
    },
    [data, quantityAt],
  );

  const toggleColumn = (key: string) => {
    setHiddenColumns((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleExpanded = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleAutoPrioritize = async () => {
    setFixing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ createdCount: number }>(
        "/reconciliation/source-rules/auto-prioritize",
        { method: "POST" },
      );
      await apiRequest("/reconciliation/runs", { method: "POST", body: {} }).catch(
        () => undefined,
      );
      setNotice(
        `Source priority set for ${String(res.createdCount)} source${res.createdCount === 1 ? "" : "s"}. Re-running reconciliation…`,
      );
      await load();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not set source priority automatically.",
      );
    } finally {
      setFixing(false);
    }
  };

  const exportCsv = () => {
    if (!data) return;
    const header = [
      "Product",
      "SKU codes",
      ...displayColumns.map((c) => (c.sublabel ? `${c.label} ${c.sublabel}` : c.label)),
      "Total",
    ];
    const lines = [header.map((h) => `"${h}"`).join(",")];
    for (const row of data.rows) {
      const cells = displayColumns.map((c) => {
        const q = quantityAt(row, c);
        return q === null ? "" : String(q);
      });
      lines.push(
        [
          `"${row.productName.replace(/"/g, '""')}"`,
          `"${row.skuCodes.join(" ")}"`,
          ...cells,
          visibleRowTotal(row) ?? "",
        ].join(","),
      );
    }
    const totals = displayColumns.map((c) => {
      const t = displayColumnTotal(c);
      return t === null ? "" : String(t);
    });
    lines.push(["\"TOTAL\"", "\"\"", ...totals, visibleGrandTotal ?? ""].join(","));

    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `stock-matrix-${bucket}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeBucket = BUCKETS.find((b) => b.value === bucket);
  const groupedColumnCount = columns.filter((c) => c.members.length > 1).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Stock by Product & Warehouse"
        description="Every product across every warehouse, the way your stock sheet reads. A dash means no data — it never means zero."
      />

      {/* Controls.

          A `<select>` sizes itself to its longest `<option>`, and these hold
          sentences ("By location — Amazon added up as AMZ"). Left to size
          themselves they pushed both labels past the right edge of a 320px
          screen. `min-w-0` lets them yield, full width below 640px gives them
          somewhere to yield to, and `truncate` on the option text is the
          browser's job once the box is fixed. */}
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-0 flex-col gap-1.5 max-sm:w-full">
          <span className="text-xs font-medium text-(--foreground-muted)">
            Quantity shown
          </span>
          <select
            value={bucket}
            onChange={(e) => setBucket(e.target.value as Bucket)}
            className="h-10 min-w-0 rounded-lg border border-(--border) bg-(--surface) px-3 text-sm text-(--foreground) max-sm:w-full"
          >
            {BUCKETS.map((b) => (
              <option key={b.value} value={b.value}>
                {b.label} — {b.hint}
              </option>
            ))}
          </select>
        </label>

        <label className="flex min-w-0 flex-col gap-1.5 max-sm:w-full">
          <span className="text-xs font-medium text-(--foreground-muted)">
            Columns
          </span>
          <select
            value={grouping}
            onChange={(e) => setGrouping(e.target.value as Grouping)}
            className="h-10 min-w-0 rounded-lg border border-(--border) bg-(--surface) px-3 text-sm text-(--foreground) max-sm:w-full"
          >
            <option value="GROUPED">By location — Amazon added up as AMZ</option>
            <option value="WAREHOUSE">Every warehouse separately</option>
          </select>
        </label>

        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-(--border) bg-(--surface) px-3.5 text-sm font-medium text-(--foreground) transition-colors duration-150 hover:border-(--border-strong) disabled:opacity-50 max-sm:flex-1"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>

        <button
          type="button"
          onClick={exportCsv}
          disabled={!data || data.rows.length === 0}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-(--border) bg-(--surface) px-3.5 text-sm font-medium text-(--foreground) transition-colors duration-150 hover:border-(--border-strong) disabled:opacity-50 max-sm:flex-1"
        >
          <Download className="h-4 w-4" />
          Export CSV
        </button>

        <Link
          href="/app/inventory"
          className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-(--border) bg-(--surface) px-3.5 text-sm font-medium text-(--foreground) transition-colors duration-150 hover:border-(--border-strong) max-sm:flex-1"
        >
          <List className="h-4 w-4" />
          List view
        </Link>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-(--accent-primary-border) bg-(--accent-primary-soft) px-4 py-3 text-sm text-(--accent-secondary)">
          {notice}
        </div>
      )}

      {/* Conflict banner — the usual reason totals look too low */}
      {data && data.conflictedPositionCount > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-amber-200">
                  {data.conflictedPositionCount} stock position
                  {data.conflictedPositionCount === 1 ? " is" : "s are"} missing from this
                  table
                </p>
                <p className="max-w-2xl text-sm text-amber-200/80">
                  Two sources report different quantities for the same product and warehouse,
                  and no source has been given priority. These positions are left out rather
                  than guessed at, so the totals below are lower than your real stock.
                </p>
              </div>
            </div>
            {canConfigure && data.missingSourcePriority && (
              <button
                type="button"
                onClick={() => void handleAutoPrioritize()}
                disabled={fixing}
                className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg bg-amber-500 px-4 text-sm font-semibold text-amber-950 transition-colors duration-150 hover:bg-amber-400 disabled:opacity-60"
              >
                <Sparkles className="h-4 w-4" />
                {fixing ? "Setting priority…" : "Fix automatically"}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Summary */}
      {data && (
        <StatGrid label="Stock summary">
          <StatCard
            label={`Total ${activeBucket?.label ?? ""}`}
            value={formatQty(visibleGrandTotal)}
            caption={`${String(visibleColumns.length)} column${visibleColumns.length === 1 ? "" : "s"} shown`}
            tone="info"
          />
          <StatCard
            label="Products"
            value={data.productCount}
            caption={`${String(data.skuCount)} SKU codes grouped`}
          />
          <StatCard
            label="Warehouses with stock"
            value={data.physicalWarehouseCount}
            caption={
              data.grouping === "GROUPED"
                ? `shown as ${String(data.warehouseCount)} columns`
                : "one column each"
            }
          />
          <StatCard
            label="Excluded by conflict"
            value={data.conflictedPositionCount}
            caption={data.conflictedPositionCount > 0 ? "Needs a source decision" : "None"}
            tone={data.conflictedPositionCount > 0 ? "warning" : "positive"}
          />
        </StatGrid>
      )}

      {/* Column visibility */}
      {data && columns.length > 0 && (
        <details className="rounded-xl border border-(--border) bg-(--surface) p-4">
          <summary className="cursor-pointer text-sm font-medium text-(--foreground)">
            Choose columns ({visibleColumns.length} of {columns.length} shown)
          </summary>
          {data.grouping === "GROUPED" && groupedColumnCount > 0 && (
            <p className="mt-2 text-xs text-(--foreground-muted)">
              Warehouses in the same city are one column. Click a column header in the table
              to split it back into its warehouses.
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {columns.map((col) => {
              const hidden = hiddenColumns.has(col.key);
              return (
                <button
                  key={col.key}
                  type="button"
                  onClick={() => toggleColumn(col.key)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors duration-150 ${
                    hidden
                      ? "border-(--border) bg-transparent text-(--foreground-subtle)"
                      : "border-(--accent-primary-border) bg-(--accent-primary-soft) text-(--accent-secondary)"
                  }`}
                  title={`${col.members.map((m) => m.name).join(", ")} — grouped by ${col.groupingBasis}`}
                >
                  {col.label}
                  {col.members.length > 1 && (
                    <span className="ml-1.5 opacity-70">×{col.members.length}</span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => setHiddenColumns(new Set())}
              className="text-xs font-medium text-(--accent-secondary) underline"
            >
              Show all
            </button>
            <button
              type="button"
              onClick={() => setHiddenColumns(new Set(columns.map((c) => c.key)))}
              className="text-xs font-medium text-(--foreground-muted) underline"
            >
              Hide all
            </button>
          </div>
        </details>
      )}

      {/* The matrix */}
      <div className="overflow-hidden rounded-xl border border-(--border) bg-(--surface)">
        {loading && !data ? (
          <p className="p-6 text-sm text-(--foreground-muted)">Loading stock…</p>
        ) : !data || data.rows.length === 0 ? (
          <div className="p-6">
            <p className="text-sm font-medium text-(--foreground)">
              No reconciled stock to show yet.
            </p>
            <p className="mt-1 text-sm text-(--foreground-muted)">
              Import a stock file from Data Imports, and this table will fill in.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                {/* Channel band: your own warehouses are a different decision from Amazon's. */}
                <tr className="border-b border-(--border)">
                  <th
                    rowSpan={2}
                    className="sticky left-0 z-10 bg-(--surface) px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-(--foreground-muted)"
                  >
                    Product
                  </th>
                  {sections.map((section) => (
                    <th
                      key={section.channel}
                      colSpan={section.columns.length}
                      title={section.hint}
                      className={`whitespace-nowrap border-l px-4 py-2 text-center text-[11px] font-semibold uppercase tracking-wide ${
                        section.channel === "AMAZON"
                          ? "border-amber-500/30 bg-amber-500/10 text-amber-200"
                          : "border-(--border) bg-(--surface-subtle) text-(--foreground-muted)"
                      }`}
                    >
                      {section.title}
                    </th>
                  ))}
                  <th
                    rowSpan={2}
                    className="whitespace-nowrap border-l border-(--border) bg-(--surface-subtle) px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-(--foreground)"
                  >
                    Total
                  </th>
                </tr>
                <tr className="border-b border-(--border)">
                  {sections.flatMap((section) =>
                    section.columns.map((display, indexInSection) => {
                      const group = columns[display.columnIndex]!;
                      const splittable = group.members.length > 1;
                      const isOpen = expanded.has(group.key);
                      return (
                        <th
                          key={display.key}
                          className={`whitespace-nowrap px-4 py-3 text-right text-xs font-semibold text-(--foreground-muted) ${
                            indexInSection === 0 ? "border-l border-(--border)" : ""
                          } ${section.channel === "AMAZON" ? "bg-amber-500/5" : ""}`}
                          title={
                            display.code ??
                            `${group.members.map((m) => m.name).join(", ")} — grouped by ${group.groupingBasis}`
                          }
                        >
                          {splittable ? (
                            <button
                              type="button"
                              onClick={() => toggleExpanded(group.key)}
                              className="inline-flex items-center gap-1 text-(--accent-secondary) transition-colors duration-150 hover:text-(--foreground)"
                              aria-expanded={isOpen}
                            >
                              {isOpen ? (
                                <ChevronDown className="h-3 w-3" />
                              ) : (
                                <ChevronRight className="h-3 w-3" />
                              )}
                              <span className="flex flex-col items-end">
                                <span>{display.label}</span>
                                {display.sublabel && (
                                  <span className="text-[10px] font-normal opacity-70">
                                    {display.sublabel}
                                  </span>
                                )}
                              </span>
                            </button>
                          ) : (
                            <span className="flex flex-col items-end">
                              <span>{display.label}</span>
                              {display.sublabel && (
                                <span className="text-[10px] font-normal opacity-70">
                                  {display.sublabel}
                                </span>
                              )}
                            </span>
                          )}
                        </th>
                      );
                    }),
                  )}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr
                    key={row.productKey}
                    className="border-b border-(--border) transition-colors duration-150 hover:bg-(--surface-subtle)"
                  >
                    <th
                      scope="row"
                      className="sticky left-0 z-10 bg-(--surface) px-4 py-3 text-left font-medium text-(--foreground)"
                    >
                      <span className="block">{row.productName}</span>
                      <span className="mt-0.5 block font-mono text-[11px] font-normal text-(--foreground-subtle)">
                        {row.skuCodes.length} SKU
                        {row.skuCodes.length === 1 ? "" : "s"}
                      </span>
                    </th>
                    {sections.flatMap((section) =>
                      section.columns.map((display, indexInSection) => {
                        const cell = row.cells[display.columnIndex];
                        const quantity = quantityAt(row, display);
                        // A conflict belongs to the whole group; only flag it on the
                        // unsplit column so it is not shown several times.
                        const showConflict =
                          display.warehouseId === null && (cell?.hasConflict ?? false);
                        return (
                          <td
                            key={display.key}
                            className={`px-4 py-3 text-right font-mono tabular-nums ${
                              quantity === null
                                ? "text-(--foreground-subtle)"
                                : "text-(--foreground)"
                            } ${indexInSection === 0 ? "border-l border-(--border)" : ""} ${
                              section.channel === "AMAZON" ? "bg-amber-500/5" : ""
                            }`}
                            title={
                              showConflict
                                ? `${String(cell?.conflictedSkuCount ?? 0)} SKU(s) excluded: sources disagree`
                                : undefined
                            }
                          >
                            {showConflict && (
                              <AlertTriangle className="mr-1 inline h-3 w-3 text-amber-400" />
                            )}
                            {formatQty(quantity)}
                          </td>
                        );
                      }),
                    )}
                    <td className="border-l border-(--border) bg-(--surface-subtle) px-4 py-3 text-right font-mono font-semibold tabular-nums text-(--foreground)">
                      {formatQty(visibleRowTotal(row))}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-(--border-strong) bg-(--surface-subtle)">
                  <th
                    scope="row"
                    className="sticky left-0 z-10 bg-(--surface-subtle) px-4 py-3 text-left text-xs font-bold uppercase tracking-wide text-(--foreground)"
                  >
                    Total
                  </th>
                  {sections.flatMap((section) =>
                    section.columns.map((display, indexInSection) => (
                      <td
                        key={display.key}
                        className={`px-4 py-3 text-right font-mono font-bold tabular-nums text-(--foreground) ${
                          indexInSection === 0 ? "border-l border-(--border)" : ""
                        } ${section.channel === "AMAZON" ? "bg-amber-500/5" : ""}`}
                      >
                        {formatQty(displayColumnTotal(display))}
                      </td>
                    )),
                  )}
                  <td className="border-l border-(--border) px-4 py-3 text-right font-mono font-bold tabular-nums text-(--accent-secondary)">
                    {formatQty(visibleGrandTotal)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {data && (
        <p className="text-xs text-(--foreground-subtle)">
          Showing <span className="font-medium">{activeBucket?.label}</span> stock ·
          reconciled {new Date(data.asOf).toLocaleString("en-IN")} · a dash (—) means no data
          was reported, not zero stock.
          {data.grouping === "GROUPED" && groupedColumnCount > 0 && (
            <>
              {" "}
              Grouped columns are marked ×n; click the header to see each warehouse. Totals
              are unaffected by grouping.
            </>
          )}
        </p>
      )}
    </div>
  );
}
