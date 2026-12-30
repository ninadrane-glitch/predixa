"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  type PaginatedResult,
  type ProductCategoryItem,
  ProductFormSchema,
  type ProductItem,
} from "@aii/shared";
import Link from "next/link";
import { Archive, Boxes, Pencil, Plus, RotateCcw, Search } from "lucide-react";
import { PageHeader } from "@/components/app/not-implemented-panel";
import { useAppSession } from "@/components/app/session-provider";
import { ApiError, apiRequest, isAbortError } from "@/lib/api-client";

export default function ProductsPage() {
  const { user } = useAppSession();
  const role = user?.activeOrganization?.role ?? "VIEWER";
  const canEdit = role === "OWNER" || role === "ADMIN" || role === "MANAGER";

  const [data, setData] = useState<PaginatedResult<ProductItem> | null>(null);
  const [categories, setCategories] = useState<ProductCategoryItem[]>([]);
  const [search, setSearch] = useState("");
  const [includeInactive, setIncludeInactive] = useState(false);
  const [sortBy, setSortBy] = useState<"name" | "productCode" | "createdAt">("name");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [productCode, setProductCode] = useState("");
  const [name, setName] = useState("");
  const [brand, setBrand] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [showForm, setShowForm] = useState(false);

  const [newCatCode, setNewCatCode] = useState("");
  const [newCatName, setNewCatName] = useState("");

  // `signal` comes from the effect below: the search box is a dependency, so
  // a request goes out per keystroke and a reply for "a" could otherwise
  // land after the reply for "abc" and repaint the wrong rows.
  const loadProducts = useCallback(async (signal?: AbortSignal) => {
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

      const [prodRes, catRes] = await Promise.all([
        apiRequest<PaginatedResult<ProductItem>>(`/products?${qs.toString()}`, { signal }),
        apiRequest<ProductCategoryItem[]>("/categories", { signal }),
      ]);
      setData(prodRes);
      setCategories(catRes);
    } catch (err) {
      if (isAbortError(err)) return;
      setError(err instanceof ApiError ? err.message : "Failed to load products.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [includeInactive, page, search, sortBy, sortOrder]);

  useEffect(() => {
    const controller = new AbortController();
    void loadProducts(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadProducts, user?.activeOrganization?.organizationId]);

  function openCreate() {
    setEditingId(null);
    setProductCode("");
    setName("");
    setBrand("");
    setDescription("");
    setCategoryId("");
    setShowForm(true);
  }

  function openEdit(item: ProductItem) {
    setEditingId(item.id);
    setProductCode(item.productCode);
    setName(item.name);
    setBrand(item.brand ?? "");
    setDescription(item.description ?? "");
    setCategoryId(item.categoryId ?? "");
    setShowForm(true);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    const parsed = ProductFormSchema.safeParse({
      productCode,
      name,
      brand: brand.trim() || undefined,
      description: description.trim() || undefined,
      categoryId: categoryId || null,
      isActive: true,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid product data.");
      return;
    }

    try {
      if (editingId) {
        await apiRequest(`/products/${editingId}`, {
          method: "PATCH",
          body: parsed.data,
        });
        setSuccess("Product updated.");
      } else {
        await apiRequest("/products", {
          method: "POST",
          body: parsed.data,
        });
        setSuccess("Product created.");
      }
      setShowForm(false);
      await loadProducts();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save product.");
    }
  }

  async function handleArchiveToggle(item: ProductItem) {
    setError(null);
    setSuccess(null);
    try {
      await apiRequest(`/products/${item.id}/archive`, {
        method: "PATCH",
        body: { isActive: !item.isActive },
      });
      setSuccess(item.isActive ? "Product archived." : "Product restored.");
      await loadProducts();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update status.");
    }
  }

  async function handleCreateCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    try {
      await apiRequest("/categories", {
        method: "POST",
        body: { code: newCatCode, name: newCatName },
      });
      setNewCatCode("");
      setNewCatName("");
      setSuccess("Category created.");
      await loadProducts();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to add category.");
    }
  }

  return (
    <div>
      <PageHeader
        title="Products & Categories"
        description="Manage parent products and product categories scoped to your organization."
        actions={
          <div className="flex items-center gap-2">
            <Link
              href="/app/inventory/skus"
              className="inline-flex items-center gap-1.5 rounded-lg border border-(--border) bg-(--surface) px-4 py-2 text-xs font-medium text-(--foreground) hover:border-(--border-strong) transition-colors duration-150"
            >
              <Boxes className="h-4 w-4" /> SKUs
            </Link>
            {canEdit ? (
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex items-center gap-1.5 rounded-lg bg-(--accent-primary) px-4 py-2 text-xs font-medium text-white hover:bg-(--accent-primary-hover) transition-colors duration-150"
              >
                <Plus className="h-4 w-4" /> New Product
              </button>
            ) : null}
          </div>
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
            {editingId ? "Edit Product" : "Create Product"}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="prod-code" className="block text-xs font-medium text-(--foreground-muted)">
                Product Code *
              </label>
              <input
                id="prod-code"
                required
                value={productCode}
                onChange={(e) => setProductCode(e.target.value.toUpperCase())}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="prod-name" className="block text-xs font-medium text-(--foreground-muted)">
                Product Name *
              </label>
              <input
                id="prod-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="prod-brand" className="block text-xs font-medium text-(--foreground-muted)">
                Brand
              </label>
              <input
                id="prod-brand"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="prod-cat" className="block text-xs font-medium text-(--foreground-muted)">
                Category
              </label>
              <select
                id="prod-cat"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) bg-(--surface) px-3 py-2 text-sm transition-colors duration-150 placeholder:text-(--foreground-subtle) hover:border-zinc-400 focus:border-(--accent-primary)"
              >
                <option value="">Uncategorized</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name} ({cat.code})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="prod-desc" className="block text-xs font-medium text-(--foreground-muted)">
              Description
            </label>
            <input
              id="prod-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              className="rounded-lg bg-(--accent-primary) px-4 py-2 text-xs font-medium text-white hover:bg-(--accent-primary-hover) transition-colors duration-150"
            >
              {editingId ? "Save Changes" : "Create Product"}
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

      {/* Search & Filters */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-(--border) bg-(--surface) p-3.5">
        <div className="relative flex-1 min-w-55">
          <Search className="absolute top-2.5 left-3 h-4 w-4 text-(--foreground-subtle)" />
          <input
            aria-label="Search products"
            placeholder="Search by code, name, or brand..."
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
            aria-label="Sort products by"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as "name" | "productCode" | "createdAt")}
            className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-2"
          >
            <option value="name">Sort: Name</option>
            <option value="productCode">Sort: Code</option>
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

      {/* Products Table */}
      <div className="overflow-x-auto rounded-xl border border-(--border) bg-(--surface)">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
            <tr>
              <th className="px-4 py-3 font-medium">Code</th>
              <th className="px-4 py-3 font-medium">Name &amp; Brand</th>
              <th className="px-4 py-3 font-medium">Category</th>
              <th className="px-4 py-3 font-medium">SKUs</th>
              <th className="px-4 py-3 font-medium">Status</th>
              {canEdit && <th className="px-4 py-3 text-right font-medium">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-(--border)">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-sm text-(--foreground-subtle)">
                  Loading products...
                </td>
              </tr>
            ) : !data || data.items.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-sm text-(--foreground-subtle)">
                  No products found.
                </td>
              </tr>
            ) : (
              data.items.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-(--foreground)">
                    {item.productCode}
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-(--foreground)">{item.name}</p>
                    {item.brand && <p className="text-xs text-(--foreground-subtle)">{item.brand}</p>}
                  </td>
                  <td className="px-4 py-3 text-xs text-(--foreground-muted)">
                    {item.categoryName ?? "—"}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-(--foreground-muted)">
                    {item.skuCount}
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

      {canEdit && (
        <form
          onSubmit={handleCreateCategory}
          className="mt-8 flex flex-wrap items-end gap-3 rounded-xl border border-(--border) bg-(--surface) p-4"
        >
          <div>
            <label htmlFor="cat-code" className="block text-xs font-medium text-(--foreground-muted)">
              New Category Code
            </label>
            <input
              id="cat-code"
              required
              placeholder="SKINCARE"
              value={newCatCode}
              onChange={(e) => setNewCatCode(e.target.value.toUpperCase())}
              className="mt-1 rounded-lg border border-(--border-strong) px-3 py-1.5 font-mono text-xs"
            />
          </div>
          <div className="flex-1 min-w-50">
            <label htmlFor="cat-name" className="block text-xs font-medium text-(--foreground-muted)">
              Category Name
            </label>
            <input
              id="cat-name"
              required
              placeholder="Skincare & Serums"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-1.5 text-xs"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg border border-(--border-strong) bg-(--surface) px-3.5 py-2 text-xs font-medium text-(--foreground) hover:bg-(--surface-subtle) transition-colors duration-150"
          >
            Add Category
          </button>
        </form>
      )}
    </div>
  );
}
