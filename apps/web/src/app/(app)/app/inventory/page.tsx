"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type {
  PaginatedResult,
  ReconciledPositionItem,
  WarehouseItem,
} from "@aii/shared";
import {
  AlertCircle,
  Boxes,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { PageHeader } from "@/components/app/not-implemented-panel";
import { ApiError, apiRequest, isAbortError } from "@/lib/api-client";

export default function InventoryPage() {
  const [items, setItems] = useState<ReconciledPositionItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 25;
  const [warehouses, setWarehouses] = useState<WarehouseItem[]>([]);
  const [warehouseFilter, setWarehouseFilter] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadWarehouses = useCallback(async () => {
    try {
      const res = await apiRequest<PaginatedResult<WarehouseItem>>(
        "/warehouses?pageSize=100",
      );
      setWarehouses(res.items);
    } catch {
      // Non-fatal
    }
  }, []);

  // `signal` comes from the effect below: the search box is a dependency, so
  // a request goes out per keystroke and an older reply could otherwise land
  // last and show rows that no longer match the search or the warehouse.
  const loadPositions = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      qs.set("page", String(page));
      qs.set("pageSize", String(pageSize));
      if (warehouseFilter) qs.set("warehouseId", warehouseFilter);
      if (search.trim()) qs.set("search", search.trim());

      const res = await apiRequest<PaginatedResult<ReconciledPositionItem>>(
        `/reconciliation/positions?${qs.toString()}`,
        { signal },
      );
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      if (isAbortError(err)) return;
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to load reconciled inventory positions.",
      );
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [page, warehouseFilter, search]);

  useEffect(() => {
    void loadWarehouses();
  }, [loadWarehouses]);

  useEffect(() => {
    const controller = new AbortController();
    void loadPositions(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadPositions]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory Bucket Explorer"
        description="Authoritative per-SKU, per-warehouse stock visibility separating on-hand, reserved, damaged, blocked, available, and in-transit pools without double counting."
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void loadPositions()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-(--border) bg-(--surface) px-3 py-2 text-xs font-medium text-(--foreground-muted) hover:bg-(--surface-subtle) transition-colors duration-150"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />
              Refresh
            </button>
            <Link
              href="/app/reconciliation"
              className="inline-flex items-center gap-1.5 rounded-lg bg-(--accent-primary) px-3.5 py-2 text-xs font-semibold text-white hover:bg-(--accent-primary-hover) transition-colors duration-150"
            >
              Source Reconciliation →
            </Link>
          </div>
        }
      />

      <div className="flex items-center gap-2 rounded-xl border border-blue-500/30 bg-blue-500/10 px-4 py-3 text-xs text-blue-300">
        <ShieldCheck className="h-4 w-4 shrink-0 text-(--accent-primary)" />
        <span>
          <strong>Bucket Safety:</strong> In-transit stock is tracked separately
          and never added to destination available inventory prior to physical
          receipt. Missing buckets remain <code>null</code> (Unavailable) rather
          than coerced to zero.
        </span>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid gap-3 rounded-xl border border-(--border) bg-(--surface) p-4 sm:grid-cols-3">
        <div className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-(--foreground-subtle)" />
          <input
            type="text"
            aria-label="Search inventory positions"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search SKU code, SKU name, or warehouse..."
            className="w-full rounded-lg border border-(--border) py-2 pl-9 pr-3 text-sm focus:border-(--accent-primary)"
          />
        </div>
        <select
          aria-label="Filter inventory by warehouse"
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

      <div className="overflow-hidden rounded-xl border border-(--border) bg-(--surface)">
        {loading ? (
          <div className="space-y-3 p-6">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-12 animate-pulse rounded bg-(--surface-subtle)" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <Boxes className="mx-auto h-8 w-8 text-(--foreground-subtle)" />
            <p className="mt-2 text-sm font-semibold text-(--foreground)">
              No reconciled stock positions available
            </p>
            <p className="mt-1 text-xs text-(--foreground-subtle)">
              Upload an inventory snapshot under Data Imports and run
              Reconciliation to inspect separated warehouse stock pools.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                <tr>
                  <th className="px-3 py-3 font-semibold">SKU</th>
                  <th className="px-3 py-3 font-semibold">Warehouse</th>
                  <th className="px-3 py-3 text-right font-semibold">On-Hand</th>
                  <th className="px-3 py-3 text-right font-semibold">Reserved</th>
                  <th className="px-3 py-3 text-right font-semibold">Damaged</th>
                  <th className="px-3 py-3 text-right font-semibold">Blocked</th>
                  <th className="px-3 py-3 text-right font-semibold">Available</th>
                  <th className="px-3 py-3 text-right font-semibold">In-Transit</th>
                  <th className="px-3 py-3 font-semibold">Source & Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-(--border)">
                {items.map((p) => (
                  <tr key={p.id} className="hover:bg-(--surface-subtle) transition-colors duration-150">
                    <td className="px-3 py-2.5">
                      <Link
                        href={`/app/stockout-intelligence/${p.skuId}`}
                        className="font-mono font-medium text-(--foreground) hover:text-(--accent-primary) transition-colors duration-150"
                      >
                        {p.skuCode}
                      </Link>
                      <span className="block text-[11px] text-(--foreground-subtle)">
                        {p.skuName}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-(--foreground-muted)">
                      {p.warehouseCode}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">
                      {p.onHandQty ?? "Unavailable"}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">
                      {p.reservedQty ?? "Unavailable"}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">
                      {p.damagedQty ?? "Unavailable"}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">
                      {p.blockedQty ?? "Unavailable"}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold text-emerald-400">
                      {p.availableQty ?? "Unavailable"}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-(--foreground-muted)">
                      {p.inTransitQty ?? "Unavailable"}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="block font-medium text-(--foreground)">
                        {p.status}
                      </span>
                      <span className="text-[11px] text-(--foreground-subtle)">
                        {p.authoritativeSourceCode ?? "Snapshot"}
                      </span>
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
              Page {page} of {totalPages} ({total} positions)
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
  );
}
