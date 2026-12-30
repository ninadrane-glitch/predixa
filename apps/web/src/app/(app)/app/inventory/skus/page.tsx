"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  COST_BASES,
  type CostBasis,
  DEFAULT_CURRENCY_CODE,
  formatCurrencyAmount,
  type PaginatedResult,
  type ProductItem,
  SkuFormSchema,
  type SkuItem,
} from "@aii/shared";
import { Archive, Pencil, Plus, RotateCcw, Search } from "lucide-react";
import { PageHeader } from "@/components/app/not-implemented-panel";
import { useAppSession } from "@/components/app/session-provider";
import { ApiError, apiRequest, isAbortError } from "@/lib/api-client";

export default function SkusPage() {
  const { user } = useAppSession();
  const role = user?.activeOrganization?.role ?? "VIEWER";
  const canEdit = role === "OWNER" || role === "ADMIN" || role === "MANAGER";
  const orgCurrency = user?.activeOrganization?.currencyCode ?? DEFAULT_CURRENCY_CODE;

  const [data, setData] = useState<PaginatedResult<SkuItem> | null>(null);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [search, setSearch] = useState("");
  const [includeInactive, setIncludeInactive] = useState(false);
  const [sortBy, setSortBy] = useState<"name" | "skuCode" | "unitCost" | "createdAt">("name");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [skuCode, setSkuCode] = useState("");
  const [name, setName] = useState("");
  const [productId, setProductId] = useState("");
  const [variant, setVariant] = useState("");
  const [uom, setUom] = useState("UNIT");
  const [barcode, setBarcode] = useState("");
  const [costBasis, setCostBasis] = useState<CostBasis | "">("");
  const [unitCost, setUnitCost] = useState("");
  const [sellingPrice, setSellingPrice] = useState("");

  // `signal` comes from the effect below: the search box is a dependency, so
  // a request goes out per keystroke and an older reply could otherwise land
  // last and show rows that no longer match what was typed.
  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: "15",
        sortBy,
        sortOrder,
        includeInactive: String(includeInactive),
      });
      if (search.trim()) qs.set("search", search.trim());

      const [skusRes, prodRes] = await Promise.all([
        apiRequest<PaginatedResult<SkuItem>>(`/skus?${qs.toString()}`, { signal }),
        apiRequest<PaginatedResult<ProductItem>>("/products?pageSize=100", { signal }),
      ]);
      setData(skusRes);
      setProducts(prodRes.items);
    } catch (err) {
      if (isAbortError(err)) return;
      setError(err instanceof ApiError ? err.message : "Failed to load SKUs.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [includeInactive, page, search, sortBy, sortOrder]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => {
      controller.abort();
    };
  }, [load, user?.activeOrganization?.organizationId]);

  function openCreate() {
    setEditingId(null);
    setSkuCode("");
    setName("");
    setProductId("");
    setVariant("");
    setUom("UNIT");
    setBarcode("");
    setCostBasis("");
    setUnitCost("");
    setSellingPrice("");
    setShowForm(true);
  }

  function openEdit(item: SkuItem) {
    setEditingId(item.id);
    setSkuCode(item.skuCode);
    setName(item.name);
    setProductId(item.productId ?? "");
    setVariant(item.variant ?? "");
    setUom(item.uom);
    setBarcode(item.barcode ?? "");
    setCostBasis((item.costBasis as CostBasis) ?? "");
    setUnitCost(item.unitCost !== null ? String(item.unitCost) : "");
    setSellingPrice(item.sellingPrice !== null ? String(item.sellingPrice) : "");
    setShowForm(true);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    const parsed = SkuFormSchema.safeParse({
      skuCode,
      name,
      productId: productId || null,
      variant: variant.trim() || undefined,
      uom,
      barcode: barcode.trim() || undefined,
      costBasis: costBasis || null,
      unitCost: unitCost.trim() ? Number(unitCost) : null,
      sellingPrice: sellingPrice.trim() ? Number(sellingPrice) : null,
      currencyCode: orgCurrency,
      isActive: true,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid SKU details.");
      return;
    }

    try {
      if (editingId) {
        await apiRequest(`/skus/${editingId}`, {
          method: "PATCH",
          body: parsed.data,
        });
        setSuccess("SKU updated.");
      } else {
        await apiRequest("/skus", {
          method: "POST",
          body: parsed.data,
        });
        setSuccess("SKU created.");
      }
      setShowForm(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save SKU.");
    }
  }

  async function handleArchiveToggle(item: SkuItem) {
    setError(null);
    setSuccess(null);
    try {
      await apiRequest(`/skus/${item.id}/archive`, {
        method: "PATCH",
        body: { isActive: !item.isActive },
      });
      setSuccess(
        item.isActive
          ? "SKU deactivated (historical references preserved)."
          : "SKU reactivated.",
      );
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update SKU.");
    }
  }

  return (
    <div>
      <PageHeader
        title="SKU Catalog"
        description="Manage sellable SKUs, variants, units of measure, barcodes, and optional unit cost basis. SKUs are archived—never hard-deleted."
        actions={
          canEdit ? (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-(--accent-primary) px-4 py-2 text-xs font-medium text-white hover:bg-(--accent-primary-hover) transition-colors duration-150"
            >
              <Plus className="h-4 w-4" /> New SKU
            </button>
          ) : null
        }
      />

      {error && (
        <div role="alert" className="mb-4 rounded-lg border border-red-500/30 bg-(--danger-soft) px-4 py-3 text-sm text-(--danger)">
          {error}
        </div>
      )}
      {success && (
        <div role="status" className="mb-4 rounded-lg border border-(--accent-primary-border) bg-(--accent-primary-soft) px-4 py-3 text-sm text-(--accent-primary-hover)">
          {success}
        </div>
      )}

      {showForm && canEdit && (
        <form
          onSubmit={handleSubmit}
          className="mb-6 space-y-4 rounded-2xl border border-(--border) bg-(--surface) p-6"
        >
          <h2 className="text-base font-semibold text-(--foreground)">
            {editingId ? "Edit SKU" : "Create SKU"}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="sku-code" className="block text-xs font-medium text-(--foreground-muted)">
                Internal SKU Code *
              </label>
              <input
                id="sku-code"
                required
                value={skuCode}
                onChange={(e) => setSkuCode(e.target.value.toUpperCase())}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="sku-name" className="block text-xs font-medium text-(--foreground-muted)">
                SKU Name *
              </label>
              <input
                id="sku-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="sku-product" className="block text-xs font-medium text-(--foreground-muted)">
                Parent Product
              </label>
              <select
                id="sku-product"
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) bg-(--surface) px-3 py-2 text-sm transition-colors duration-150 placeholder:text-(--foreground-subtle) hover:border-zinc-400 focus:border-(--accent-primary)"
              >
                <option value="">Standalone SKU</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.productCode})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="sku-variant" className="block text-xs font-medium text-(--foreground-muted)">
                Variant
              </label>
              <input
                id="sku-variant"
                placeholder="e.g. 30ml, Size M"
                value={variant}
                onChange={(e) => setVariant(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="sku-uom" className="block text-xs font-medium text-(--foreground-muted)">
                Unit of Measure
              </label>
              <input
                id="sku-uom"
                value={uom}
                onChange={(e) => setUom(e.target.value.toUpperCase())}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="sku-barcode" className="block text-xs font-medium text-(--foreground-muted)">
                Barcode / EAN / UPC
              </label>
              <input
                id="sku-barcode"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="sku-costBasis" className="block text-xs font-medium text-(--foreground-muted)">
                Cost Basis (optional)
              </label>
              <select
                id="sku-costBasis"
                value={costBasis}
                onChange={(e) => setCostBasis(e.target.value as CostBasis | "")}
                className="mt-1 w-full rounded-lg border border-(--border-strong) bg-(--surface) px-3 py-2 text-sm transition-colors duration-150 placeholder:text-(--foreground-subtle) hover:border-zinc-400 focus:border-(--accent-primary)"
              >
                <option value="">Not specified</option>
                {COST_BASES.map((cb) => (
                  <option key={cb} value={cb}>
                    {cb}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="sku-unitCost" className="block text-xs font-medium text-(--foreground-muted)">
                Unit Cost ({orgCurrency}, optional)
              </label>
              <input
                id="sku-unitCost"
                type="number"
                step="0.01"
                min="0"
                placeholder="Leave blank if unknown"
                value={unitCost}
                onChange={(e) => setUnitCost(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="sku-sellingPrice" className="block text-xs font-medium text-(--foreground-muted)">
                Selling Price ({orgCurrency}, optional)
              </label>
              <input
                id="sku-sellingPrice"
                type="number"
                step="0.01"
                min="0"
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>

          <div className="flex gap-2">
            <button
              type="submit"
              className="rounded-lg bg-(--accent-primary) px-4 py-2 text-xs font-medium text-white hover:bg-(--accent-primary-hover) transition-colors duration-150"
            >
              {editingId ? "Save Changes" : "Create SKU"}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg border border-(--border-strong) px-4 py-2 text-xs font-medium text-(--foreground-muted)"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-(--border) bg-(--surface) p-3.5">
        <div className="relative flex-1 min-w-55">
          <Search className="absolute top-2.5 left-3 h-4 w-4 text-(--foreground-subtle)" />
          <input
            aria-label="Search SKUs"
            placeholder="Search by SKU code, name, variant, or barcode..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-lg border border-(--border) bg-(--background) py-2 pr-3 pl-9 text-sm"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            aria-label="Sort SKUs by"
            value={sortBy}
            onChange={(e) =>
              setSortBy(e.target.value as "name" | "skuCode" | "unitCost" | "createdAt")
            }
            className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-2"
          >
            <option value="name">Sort: Name</option>
            <option value="skuCode">Sort: SKU Code</option>
            <option value="unitCost">Sort: Unit Cost</option>
            <option value="createdAt">Sort: Created</option>
          </select>
          <button
            type="button"
            onClick={() => setSortOrder((o) => (o === "asc" ? "desc" : "asc"))}
            className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-2 font-mono uppercase"
          >
            {sortOrder}
          </button>
          <label className="inline-flex items-center gap-1.5 px-2 text-(--foreground-muted)">
            <input
              type="checkbox"
              checked={includeInactive}
              onChange={(e) => {
                setIncludeInactive(e.target.checked);
                setPage(1);
              }}
            />
            Show archived
          </label>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-(--border) bg-(--surface)">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
            <tr>
              <th className="px-4 py-3 font-medium">SKU Code</th>
              <th className="px-4 py-3 font-medium">Name / Variant</th>
              <th className="px-4 py-3 font-medium">Product / Category</th>
              <th className="px-4 py-3 font-medium">UoM / Barcode</th>
              <th className="px-4 py-3 font-medium">Unit Cost</th>
              <th className="px-4 py-3 font-medium">Status</th>
              {canEdit && <th className="px-4 py-3 text-right font-medium">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-(--border)">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-sm text-(--foreground-subtle)">
                  Loading SKUs...
                </td>
              </tr>
            ) : !data || data.items.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-sm text-(--foreground-subtle)">
                  No SKUs found.
                </td>
              </tr>
            ) : (
              data.items.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-(--foreground)">
                    {item.skuCode}
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-(--foreground)">{item.name}</p>
                    {item.variant && <p className="text-xs text-(--foreground-subtle)">{item.variant}</p>}
                  </td>
                  <td className="px-4 py-3 text-xs text-(--foreground-muted)">
                    <p>{item.productName ?? "—"}</p>
                    {item.categoryName && <p className="text-(--foreground-subtle)">{item.categoryName}</p>}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-(--foreground-muted)">
                    <p>{item.uom}</p>
                    {item.barcode && <p className="text-(--foreground-subtle)">{item.barcode}</p>}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-(--foreground)">
                    {formatCurrencyAmount(item.unitCost, item.currencyCode)}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <span
                      className={
                        item.isActive
                          ? "rounded-full bg-(--accent-primary-soft) px-2.5 py-0.5 font-medium text-(--accent-primary-hover)"
                          : "rounded-full bg-(--surface-subtle) px-2.5 py-0.5 font-medium text-(--foreground-muted)"
                      }
                    >
                      {item.isActive ? "Active" : "Archived"}
                    </span>
                  </td>
                  {canEdit && (
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(item)}
                          className="rounded border border-(--border) px-2 py-1 text-xs text-(--foreground-muted) hover:bg-(--surface-subtle) transition-colors duration-150"
                        >
                          <Pencil className="inline h-3 w-3" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleArchiveToggle(item)}
                          className="rounded border border-(--border) px-2 py-1 text-xs text-(--foreground-muted) hover:bg-(--surface-subtle) transition-colors duration-150"
                        >
                          {item.isActive ? (
                            <>
                              <Archive className="inline h-3 w-3" /> Archive
                            </>
                          ) : (
                            <>
                              <RotateCcw className="inline h-3 w-3" /> Restore
                            </>
                          )}
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {data && data.totalPages > 1 && (
        <div className="mt-4 flex items-center justify-between text-xs text-(--foreground-muted)">
          <span>
            Page {data.page} of {data.totalPages} ({data.total} total)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="rounded border border-(--border) bg-(--surface) px-3 py-1 disabled:opacity-50"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= data.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="rounded border border-(--border) bg-(--surface) px-3 py-1 disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
