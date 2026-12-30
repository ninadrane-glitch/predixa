"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  type PaginatedResult,
  WarehouseFormSchema,
  type WarehouseItem,
} from "@aii/shared";
import { Archive, Pencil, Plus, RotateCcw, Search } from "lucide-react";
import { PageHeader } from "@/components/app/not-implemented-panel";
import { useAppSession } from "@/components/app/session-provider";
import { ApiError, apiRequest, isAbortError } from "@/lib/api-client";

export default function WarehousesPage() {
  const { user } = useAppSession();
  const role = user?.activeOrganization?.role ?? "VIEWER";
  const canEdit = role === "OWNER" || role === "ADMIN" || role === "MANAGER";

  const [data, setData] = useState<PaginatedResult<WarehouseItem> | null>(null);
  const [search, setSearch] = useState("");
  const [includeInactive, setIncludeInactive] = useState(false);
  const [sortBy, setSortBy] = useState<"name" | "code" | "city" | "createdAt">("name");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [address, setAddress] = useState("");
  const [timezone, setTimezone] = useState("");
  const [notes, setNotes] = useState("");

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

      const res = await apiRequest<PaginatedResult<WarehouseItem>>(
        `/warehouses?${qs.toString()}`,
        { signal },
      );
      setData(res);
    } catch (err) {
      if (isAbortError(err)) return;
      setError(err instanceof ApiError ? err.message : "Failed to load warehouses.");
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
    setCode("");
    setName("");
    setCity("");
    setState("");
    setAddress("");
    setTimezone("");
    setNotes("");
    setShowForm(true);
  }

  function openEdit(item: WarehouseItem) {
    setEditingId(item.id);
    setCode(item.code);
    setName(item.name);
    setCity(item.city ?? "");
    setState(item.state ?? "");
    setAddress(item.address ?? "");
    setTimezone(item.timezone ?? "");
    setNotes(item.notes ?? "");
    setShowForm(true);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    const parsed = WarehouseFormSchema.safeParse({
      code,
      name,
      city: city.trim() || undefined,
      state: state.trim() || undefined,
      address: address.trim() || undefined,
      timezone: timezone.trim() || undefined,
      notes: notes.trim() || undefined,
      isFulfillmentEnabled: true,
      isActive: true,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid warehouse input.");
      return;
    }

    try {
      if (editingId) {
        await apiRequest(`/warehouses/${editingId}`, {
          method: "PATCH",
          body: parsed.data,
        });
        setSuccess("Warehouse updated.");
      } else {
        await apiRequest("/warehouses", {
          method: "POST",
          body: parsed.data,
        });
        setSuccess("Warehouse created.");
      }
      setShowForm(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save warehouse.");
    }
  }

  async function handleArchiveToggle(item: WarehouseItem) {
    setError(null);
    setSuccess(null);
    try {
      await apiRequest(`/warehouses/${item.id}/archive`, {
        method: "PATCH",
        body: { isActive: !item.isActive },
      });
      setSuccess(item.isActive ? "Warehouse archived." : "Warehouse restored.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update warehouse.");
    }
  }

  return (
    <div>
      <PageHeader
        title="Warehouses"
        description="Manage stocking locations, fulfillment hubs, optional node timezones, and operational notes."
        actions={
          canEdit ? (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-(--accent-primary) px-4 py-2 text-xs font-medium text-white hover:bg-(--accent-primary-hover) transition-colors duration-150"
            >
              <Plus className="h-4 w-4" /> New Warehouse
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
            {editingId ? "Edit Warehouse" : "Create Warehouse"}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="wh-code" className="block text-xs font-medium text-(--foreground-muted)">
                Code *
              </label>
              <input
                id="wh-code"
                required
                placeholder="BLR-01"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="wh-name" className="block text-xs font-medium text-(--foreground-muted)">
                Name *
              </label>
              <input
                id="wh-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="wh-city" className="block text-xs font-medium text-(--foreground-muted)">
                City
              </label>
              <input
                id="wh-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="wh-state" className="block text-xs font-medium text-(--foreground-muted)">
                State
              </label>
              <input
                id="wh-state"
                value={state}
                onChange={(e) => setState(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="wh-tz" className="block text-xs font-medium text-(--foreground-muted)">
                Timezone (optional override)
              </label>
              <input
                id="wh-tz"
                placeholder="Asia/Kolkata"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="wh-address" className="block text-xs font-medium text-(--foreground-muted)">
                Address
              </label>
              <input
                id="wh-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label htmlFor="wh-notes" className="block text-xs font-medium text-(--foreground-muted)">
              Notes
            </label>
            <input
              id="wh-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              className="rounded-lg bg-(--accent-primary) px-4 py-2 text-xs font-medium text-white hover:bg-(--accent-primary-hover) transition-colors duration-150"
            >
              {editingId ? "Save Changes" : "Create Warehouse"}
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
            aria-label="Search warehouses"
            placeholder="Search by code, name, city, or state..."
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
            aria-label="Sort warehouses by"
            value={sortBy}
            onChange={(e) =>
              setSortBy(e.target.value as "name" | "code" | "city" | "createdAt")
            }
            className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-2"
          >
            <option value="name">Sort: Name</option>
            <option value="code">Sort: Code</option>
            <option value="city">Sort: City</option>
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
              <th className="px-4 py-3 font-medium">Code</th>
              <th className="px-4 py-3 font-medium">Name</th>
              <th className="px-4 py-3 font-medium">Location</th>
              <th className="px-4 py-3 font-medium">Timezone</th>
              <th className="px-4 py-3 font-medium">Status</th>
              {canEdit && <th className="px-4 py-3 text-right font-medium">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-(--border)">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-sm text-(--foreground-subtle)">
                  Loading warehouses...
                </td>
              </tr>
            ) : !data || data.items.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-sm text-(--foreground-subtle)">
                  No warehouses found.
                </td>
              </tr>
            ) : (
              data.items.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-(--foreground)">
                    {item.code}
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-(--foreground)">{item.name}</p>
                    {item.notes && <p className="text-xs text-(--foreground-subtle)">{item.notes}</p>}
                  </td>
                  <td className="px-4 py-3 text-xs text-(--foreground-muted)">
                    {[item.city, item.state].filter(Boolean).join(", ") || "—"}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-(--foreground-muted)">
                    {item.timezone ?? "Org Default"}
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
    </div>
  );
}
