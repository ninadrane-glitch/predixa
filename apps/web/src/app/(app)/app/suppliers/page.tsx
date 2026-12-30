"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  DEFAULT_CURRENCY_CODE,
  formatCurrencyAmount,
  type PaginatedResult,
  type SkuItem,
  SupplierFormSchema,
  type SupplierItem,
  type SupplierSkuMappingItem,
  SupplierSkuMappingSchema,
} from "@aii/shared";
import { Archive, Link2, Pencil, Plus, RotateCcw, Search } from "lucide-react";
import { PageHeader } from "@/components/app/not-implemented-panel";
import { useAppSession } from "@/components/app/session-provider";
import { ApiError, apiRequest, isAbortError } from "@/lib/api-client";

export default function SuppliersPage() {
  const { user } = useAppSession();
  const role = user?.activeOrganization?.role ?? "VIEWER";
  const canEdit = role === "OWNER" || role === "ADMIN" || role === "MANAGER";
  const orgCurrency = user?.activeOrganization?.currencyCode ?? DEFAULT_CURRENCY_CODE;

  const [data, setData] = useState<PaginatedResult<SupplierItem> | null>(null);
  const [skus, setSkus] = useState<SkuItem[]>([]);
  const [search, setSearch] = useState("");
  const [includeInactive, setIncludeInactive] = useState(false);
  const [sortBy, setSortBy] = useState<"name" | "code" | "defaultLeadTimeDays" | "createdAt">("name");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [paymentTerms, setPaymentTerms] = useState("");
  const [currencyCode, setCurrencyCode] = useState(orgCurrency);
  const [defaultLeadTimeDays, setDefaultLeadTimeDays] = useState("");
  const [defaultMoqUnits, setDefaultMoqUnits] = useState("");
  const [minOrderValue, setMinOrderValue] = useState("");
  const [moqNotes, setMoqNotes] = useState("");

  // Supplier-SKU Mapping State
  const [selectedSupplier, setSelectedSupplier] = useState<SupplierItem | null>(null);
  const [mappings, setMappings] = useState<SupplierSkuMappingItem[]>([]);
  const [mapSkuId, setMapSkuId] = useState("");
  const [mapSupplierSkuRef, setMapSupplierSkuRef] = useState("");
  const [mapUnitCost, setMapUnitCost] = useState("");
  const [mapMoqUnits, setMapMoqUnits] = useState("");
  const [mapOrderMultiple, setMapOrderMultiple] = useState("");
  const [mapMinOrderValue, setMapMinOrderValue] = useState("");
  const [mapLeadTimeDays, setMapLeadTimeDays] = useState("");
  const [mapIsPrimary, setMapIsPrimary] = useState(true);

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

      const [supRes, skuRes] = await Promise.all([
        apiRequest<PaginatedResult<SupplierItem>>(`/suppliers?${qs.toString()}`, { signal }),
        apiRequest<PaginatedResult<SkuItem>>("/skus?pageSize=100", { signal }),
      ]);
      setData(supRes);
      setSkus(skuRes.items);
    } catch (err) {
      if (isAbortError(err)) return;
      setError(err instanceof ApiError ? err.message : "Failed to load suppliers.");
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

  async function openMappings(sup: SupplierItem) {
    setSelectedSupplier(sup);
    setError(null);
    try {
      const list = await apiRequest<SupplierSkuMappingItem[]>(`/suppliers/${sup.id}/skus`);
      setMappings(list);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load SKU mappings.");
    }
  }

  function openCreate() {
    setEditingId(null);
    setCode("");
    setName("");
    setContactPerson("");
    setContactEmail("");
    setPhone("");
    setAddress("");
    setPaymentTerms("");
    setCurrencyCode(orgCurrency);
    setDefaultLeadTimeDays("");
    setDefaultMoqUnits("");
    setMinOrderValue("");
    setMoqNotes("");
    setShowForm(true);
  }

  function openEdit(item: SupplierItem) {
    setEditingId(item.id);
    setCode(item.code);
    setName(item.name);
    setContactPerson(item.contactPerson ?? "");
    setContactEmail(item.contactEmail ?? "");
    setPhone(item.phone ?? "");
    setAddress(item.address ?? "");
    setPaymentTerms(item.paymentTerms ?? "");
    setCurrencyCode(item.currencyCode);
    setDefaultLeadTimeDays(
      item.defaultLeadTimeDays !== null ? String(item.defaultLeadTimeDays) : "",
    );
    setDefaultMoqUnits(
      item.defaultMoqUnits !== null ? String(item.defaultMoqUnits) : "",
    );
    setMinOrderValue(
      item.minOrderValue !== null ? String(item.minOrderValue) : "",
    );
    setMoqNotes(item.moqNotes ?? "");
    setShowForm(true);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    const parsed = SupplierFormSchema.safeParse({
      code,
      name,
      contactPerson: contactPerson.trim() || undefined,
      contactEmail: contactEmail.trim(),
      phone: phone.trim() || undefined,
      address: address.trim() || undefined,
      paymentTerms: paymentTerms.trim() || undefined,
      currencyCode,
      defaultLeadTimeDays: defaultLeadTimeDays.trim()
        ? Number(defaultLeadTimeDays)
        : null,
      defaultMoqUnits: defaultMoqUnits.trim() ? Number(defaultMoqUnits) : null,
      minOrderValue: minOrderValue.trim() ? Number(minOrderValue) : null,
      moqNotes: moqNotes.trim() || undefined,
      isActive: true,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid supplier fields.");
      return;
    }

    try {
      if (editingId) {
        await apiRequest(`/suppliers/${editingId}`, {
          method: "PATCH",
          body: parsed.data,
        });
        setSuccess("Supplier updated.");
      } else {
        await apiRequest("/suppliers", {
          method: "POST",
          body: parsed.data,
        });
        setSuccess("Supplier created.");
      }
      setShowForm(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save supplier.");
    }
  }

  async function handleArchiveToggle(item: SupplierItem) {
    setError(null);
    setSuccess(null);
    try {
      await apiRequest(`/suppliers/${item.id}/archive`, {
        method: "PATCH",
        body: { isActive: !item.isActive },
      });
      setSuccess(item.isActive ? "Supplier archived." : "Supplier restored.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update supplier.");
    }
  }

  async function handleUpsertMapping(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedSupplier) return;
    setError(null);
    setSuccess(null);

    const parsed = SupplierSkuMappingSchema.safeParse({
      skuId: mapSkuId,
      supplierSkuRef: mapSupplierSkuRef.trim() || undefined,
      unitCost: mapUnitCost.trim() ? Number(mapUnitCost) : null,
      currencyCode: selectedSupplier.currencyCode,
      moqUnits: mapMoqUnits.trim() ? Number(mapMoqUnits) : null,
      orderMultiple: mapOrderMultiple.trim() ? Number(mapOrderMultiple) : null,
      minOrderValue: mapMinOrderValue.trim() ? Number(mapMinOrderValue) : null,
      leadTimeDays: mapLeadTimeDays.trim() ? Number(mapLeadTimeDays) : null,
      isPrimary: mapIsPrimary,
      isActive: true,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid supplier SKU mapping.");
      return;
    }

    try {
      await apiRequest(`/suppliers/${selectedSupplier.id}/skus`, {
        method: "PUT",
        body: parsed.data,
      });
      setSuccess("Supplier-SKU mapping saved.");
      setMapSkuId("");
      setMapSupplierSkuRef("");
      setMapUnitCost("");
      setMapMoqUnits("");
      setMapOrderMultiple("");
      setMapMinOrderValue("");
      setMapLeadTimeDays("");
      await openMappings(selectedSupplier);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save mapping.");
    }
  }

  async function handleDeactivateMapping(mappingId: string) {
    if (!selectedSupplier) return;
    setError(null);
    try {
      await apiRequest(
        `/suppliers/${selectedSupplier.id}/skus/${mappingId}/deactivate`,
        { method: "PATCH" },
      );
      await openMappings(selectedSupplier);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to remove mapping.");
    }
  }

  return (
    <div>
      <PageHeader
        title="Suppliers & SKU Mappings"
        description="Manage vendor terms, MOQs, lead times, and per-SKU unit costs and order multiples."
        actions={
          canEdit ? (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-(--accent-primary) px-4 py-2 text-xs font-medium text-white hover:bg-(--accent-primary-hover) transition-colors duration-150"
            >
              <Plus className="h-4 w-4" /> New Supplier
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
            {editingId ? "Edit Supplier" : "Create Supplier"}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="sup-code" className="block text-xs font-medium text-(--foreground-muted)">
                Code *
              </label>
              <input
                id="sup-code"
                required
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="sup-name" className="block text-xs font-medium text-(--foreground-muted)">
                Supplier Name *
              </label>
              <input
                id="sup-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="sup-person" className="block text-xs font-medium text-(--foreground-muted)">
                Contact Person
              </label>
              <input
                id="sup-person"
                value={contactPerson}
                onChange={(e) => setContactPerson(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="sup-email" className="block text-xs font-medium text-(--foreground-muted)">
                Contact Email
              </label>
              <input
                id="sup-email"
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="sup-phone" className="block text-xs font-medium text-(--foreground-muted)">
                Phone
              </label>
              <input
                id="sup-phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="sup-terms" className="block text-xs font-medium text-(--foreground-muted)">
                Payment Terms
              </label>
              <input
                id="sup-terms"
                placeholder="e.g. Net 30, 50% Advance"
                value={paymentTerms}
                onChange={(e) => setPaymentTerms(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="sup-currency" className="block text-xs font-medium text-(--foreground-muted)">
                Currency
              </label>
              <input
                id="sup-currency"
                maxLength={3}
                value={currencyCode}
                onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="sup-lead" className="block text-xs font-medium text-(--foreground-muted)">
                Default Lead Time (days)
              </label>
              <input
                id="sup-lead"
                type="number"
                min={1}
                max={365}
                value={defaultLeadTimeDays}
                onChange={(e) => setDefaultLeadTimeDays(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="sup-moq" className="block text-xs font-medium text-(--foreground-muted)">
                Default MOQ Units
              </label>
              <input
                id="sup-moq"
                type="number"
                min={1}
                value={defaultMoqUnits}
                onChange={(e) => setDefaultMoqUnits(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="sup-mov" className="block text-xs font-medium text-(--foreground-muted)">
                Minimum Order Value
              </label>
              <input
                id="sup-mov"
                type="number"
                step="0.01"
                min={0}
                value={minOrderValue}
                onChange={(e) => setMinOrderValue(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="sup-address" className="block text-xs font-medium text-(--foreground-muted)">
                Address
              </label>
              <input
                id="sup-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="sup-moqNotes" className="block text-xs font-medium text-(--foreground-muted)">
                MOQ Rules / Notes
              </label>
              <input
                id="sup-moqNotes"
                value={moqNotes}
                onChange={(e) => setMoqNotes(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              className="rounded-lg bg-(--accent-primary) px-4 py-2 text-xs font-medium text-white hover:bg-(--accent-primary-hover) transition-colors duration-150"
            >
              {editingId ? "Save Changes" : "Create Supplier"}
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
            aria-label="Search suppliers"
            placeholder="Search by code, name, contact person, or email..."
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
            aria-label="Sort suppliers by"
            value={sortBy}
            onChange={(e) =>
              setSortBy(
                e.target.value as "name" | "code" | "defaultLeadTimeDays" | "createdAt",
              )
            }
            className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-2"
          >
            <option value="name">Sort: Name</option>
            <option value="code">Sort: Code</option>
            <option value="defaultLeadTimeDays">Sort: Lead Time</option>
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
              <th className="px-4 py-3 font-medium">Supplier / Contact</th>
              <th className="px-4 py-3 font-medium">Terms &amp; Lead Time</th>
              <th className="px-4 py-3 font-medium">Mapped SKUs</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-(--border)">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-sm text-(--foreground-subtle)">
                  Loading suppliers...
                </td>
              </tr>
            ) : !data || data.items.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-sm text-(--foreground-subtle)">
                  No suppliers found.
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
                    <p className="text-xs text-(--foreground-subtle)">
                      {[item.contactPerson, item.contactEmail].filter(Boolean).join(" • ") || "—"}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-xs text-(--foreground-muted)">
                    <p>
                      {item.defaultLeadTimeDays !== null
                        ? `${String(item.defaultLeadTimeDays)}d lead`
                        : "Lead time unset"}{" "}
                      &bull; {item.currencyCode}
                    </p>
                    {item.paymentTerms && (
                      <p className="text-(--foreground-subtle)">{item.paymentTerms}</p>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-(--foreground-muted)">
                    {item.skuMappingsCount}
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
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => void openMappings(item)}
                        className="rounded border border-(--border) px-2 py-1 text-xs text-(--accent-secondary) hover:bg-blue-500/10 transition-colors duration-150"
                      >
                        <Link2 className="inline h-3 w-3" /> SKU Map
                      </button>
                      {canEdit && (
                        <>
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
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Supplier-SKU Mapping Panel */}
      {selectedSupplier && (
        <section className="mt-8 rounded-2xl border border-(--border) bg-(--surface) p-6">
          <div className="flex items-center justify-between border-b border-(--border) pb-4">
            <div>
              <h2 className="text-base font-semibold text-(--foreground)">
                SKU Mappings — {selectedSupplier.name} ({selectedSupplier.code})
              </h2>
              <p className="text-xs text-(--foreground-subtle)">
                Configure supplier SKU code, unit cost, MOQ, order multiple, and lead time.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedSupplier(null)}
              className="rounded-lg border border-(--border) px-3 py-1 text-xs text-(--foreground-muted)"
            >
              Close
            </button>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                <tr>
                  <th className="px-3 py-2">SKU</th>
                  <th className="px-3 py-2">Supplier Ref</th>
                  <th className="px-3 py-2">Unit Cost</th>
                  <th className="px-3 py-2">MOQ / Multiple</th>
                  <th className="px-3 py-2">Lead Time</th>
                  <th className="px-3 py-2">Primary</th>
                  {canEdit && <th className="px-3 py-2 text-right">Remove</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-(--border)">
                {mappings.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-4 text-center text-(--foreground-subtle)">
                      No SKUs mapped to this supplier yet.
                    </td>
                  </tr>
                ) : (
                  mappings.map((m) => (
                    <tr key={m.id}>
                      <td className="px-3 py-2 font-mono font-medium text-(--foreground)">
                        {m.skuCode} — {m.skuName}
                      </td>
                      <td className="px-3 py-2 font-mono text-(--foreground-muted)">
                        {m.supplierSkuRef ?? "—"}
                      </td>
                      <td className="px-3 py-2 font-mono">
                        {formatCurrencyAmount(m.unitCost, m.currencyCode)}
                      </td>
                      <td className="px-3 py-2 font-mono">
                        MOQ {m.moqUnits ?? "—"} / Mult {m.orderMultiple ?? "—"}
                        {m.minOrderValue !== null ? ` / MOV ${String(m.minOrderValue)}` : ""}
                      </td>
                      <td className="px-3 py-2 font-mono">
                        {m.leadTimeDays !== null ? `${String(m.leadTimeDays)}d` : "—"}
                      </td>
                      <td className="px-3 py-2">{m.isPrimary ? "Yes" : "No"}</td>
                      {canEdit && (
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => void handleDeactivateMapping(m.id)}
                            className="text-red-400 hover:underline"
                          >
                            Deactivate
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {canEdit && (
            <form
              onSubmit={handleUpsertMapping}
              className="mt-5 grid gap-3 border-t border-(--border) pt-4 sm:grid-cols-6"
            >
              <select
                required
                aria-label="Select SKU to map"
                value={mapSkuId}
                onChange={(e) => setMapSkuId(e.target.value)}
                className="rounded-lg border border-(--border-strong) bg-(--surface) px-2.5 py-2 text-xs sm:col-span-2"
              >
                <option value="">Select SKU...</option>
                {skus.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.skuCode} — {s.name}
                  </option>
                ))}
              </select>
              <input
                placeholder="Supplier SKU Ref"
                value={mapSupplierSkuRef}
                onChange={(e) => setMapSupplierSkuRef(e.target.value)}
                className="rounded-lg border border-(--border-strong) px-2.5 py-2 font-mono text-xs"
              />
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="Unit Cost"
                value={mapUnitCost}
                onChange={(e) => setMapUnitCost(e.target.value)}
                className="rounded-lg border border-(--border-strong) px-2.5 py-2 font-mono text-xs"
              />
              <input
                type="number"
                min="1"
                placeholder="MOQ"
                value={mapMoqUnits}
                onChange={(e) => setMapMoqUnits(e.target.value)}
                className="rounded-lg border border-(--border-strong) px-2.5 py-2 font-mono text-xs"
              />
              <input
                type="number"
                min="1"
                placeholder="Order Mult"
                value={mapOrderMultiple}
                onChange={(e) => setMapOrderMultiple(e.target.value)}
                className="rounded-lg border border-(--border-strong) px-2.5 py-2 font-mono text-xs"
              />
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="Min Order Value"
                value={mapMinOrderValue}
                onChange={(e) => setMapMinOrderValue(e.target.value)}
                className="rounded-lg border border-(--border-strong) px-2.5 py-2 font-mono text-xs"
              />
              <input
                type="number"
                min="1"
                max="365"
                placeholder="Lead Time (d)"
                value={mapLeadTimeDays}
                onChange={(e) => setMapLeadTimeDays(e.target.value)}
                className="rounded-lg border border-(--border-strong) px-2.5 py-2 font-mono text-xs"
              />
              <label className="inline-flex items-center gap-1.5 text-xs text-(--foreground-muted)">
                <input
                  type="checkbox"
                  checked={mapIsPrimary}
                  onChange={(e) => setMapIsPrimary(e.target.checked)}
                />
                Primary supplier
              </label>
              <button
                type="submit"
                className="rounded-lg bg-(--accent-primary) px-3 py-2 text-xs font-medium text-white hover:bg-(--accent-primary-hover) sm:col-span-2 transition-colors duration-150"
              >
                Save SKU Mapping
              </button>
            </form>
          )}
        </section>
      )}
    </div>
  );
}
