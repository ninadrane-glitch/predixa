"use client";

import { useState, type FormEvent } from "react";
import {
  DATASET_SPECS,
  DATASET_TYPES,
  DATE_INTERPRETATIONS,
  POOL_RELATIONSHIPS,
  QUANTITY_FIELD_MEANINGS,
  REPORT_GRANULARITIES,
  SOURCE_SYSTEM_TYPES,
  type DatasetType,
  type DateInterpretation,
  type PoolRelationship,
  type QuantityFieldMeaning,
  type ReportGranularity,
  type SourceOwnershipRuleItem,
  type SourceSystemOption,
  type SourceSystemType,
  type WarehouseItem,
} from "@aii/shared";
import { Plus, Trash2 } from "lucide-react";
import { ApiError, apiRequest } from "@/lib/api-client";

interface SourceRulesTabProps {
  sources: SourceSystemOption[];
  warehouses: WarehouseItem[];
  rules: SourceOwnershipRuleItem[];
  canEdit: boolean;
  onRefresh: () => Promise<void>;
  onError: (msg: string | null) => void;
  onSuccess: (msg: string | null) => void;
}

export function SourceRulesTab({
  sources,
  warehouses,
  rules,
  canEdit,
  onRefresh,
  onError,
  onSuccess,
}: SourceRulesTabProps) {
  const [newSourceCode, setNewSourceCode] = useState("");
  const [newSourceName, setNewSourceName] = useState("");
  const [newSourceType, setNewSourceType] =
    useState<SourceSystemType>("UNICOMMERCE");
  const [savingSource, setSavingSource] = useState(false);

  const [sourceSystemId, setSourceSystemId] = useState(sources[0]?.id ?? "");
  const [warehouseId, setWarehouseId] = useState("");
  const [datasetType, setDatasetType] = useState<DatasetType>("INVENTORY_SNAPSHOT");
  const [priority, setPriority] = useState("10");
  const [isPrimary, setIsPrimary] = useState(true);
  const [reportGranularity, setReportGranularity] =
    useState<ReportGranularity>("FULL_SNAPSHOT");
  const [quantityFieldMeaning, setQuantityFieldMeaning] =
    useState<QuantityFieldMeaning>("STANDARD_BUCKETS");
  const [snapshotTimezone, setSnapshotTimezone] = useState("Asia/Kolkata");
  const [dateInterpretation, setDateInterpretation] =
    useState<DateInterpretation>("END_OF_DAY");
  const [includesReservedQty, setIncludesReservedQty] = useState(true);
  const [includesBlockedQty, setIncludesBlockedQty] = useState(true);
  const [includesDamagedQty, setIncludesDamagedQty] = useState(false);
  const [includesInTransitQty, setIncludesInTransitQty] = useState(false);
  const [poolRelationship, setPoolRelationship] =
    useState<PoolRelationship>("OVERLAPPING_POOL");
  const [relatedSourceSystemId, setRelatedSourceSystemId] = useState("");
  const [autoResolveConflicts, setAutoResolveConflicts] = useState(true);
  const [notes, setNotes] = useState("");
  const [savingRule, setSavingRule] = useState(false);

  const effectiveSourceId = sourceSystemId || sources[0]?.id || "";

  async function handleCreateSource(e: FormEvent) {
    e.preventDefault();
    onError(null);
    onSuccess(null);
    setSavingSource(true);
    try {
      const created = await apiRequest<SourceSystemOption>(
        "/reconciliation/sources",
        {
          method: "POST",
          body: {
            code: newSourceCode,
            name: newSourceName,
            type: newSourceType,
          },
        },
      );
      setNewSourceCode("");
      setNewSourceName("");
      setSourceSystemId(created.id);
      onSuccess(`Registered source system "${created.name}".`);
      await onRefresh();
    } catch (err) {
      onError(
        err instanceof ApiError
          ? err.message
          : "Failed to register source system.",
      );
    } finally {
      setSavingSource(false);
    }
  }

  async function handleSaveRule(e: FormEvent) {
    e.preventDefault();
    if (!effectiveSourceId) {
      onError("Select or create a source system first.");
      return;
    }
    onError(null);
    onSuccess(null);
    setSavingRule(true);
    try {
      await apiRequest<SourceOwnershipRuleItem>("/reconciliation/source-rules", {
        method: "PUT",
        body: {
          sourceSystemId: effectiveSourceId,
          warehouseId: warehouseId || undefined,
          datasetType,
          priority: Number(priority) || 100,
          isPrimary,
          reportGranularity,
          quantityFieldMeaning,
          snapshotTimezone: snapshotTimezone.trim() || "Asia/Kolkata",
          dateInterpretation,
          includesReservedQty,
          includesBlockedQty,
          includesDamagedQty,
          includesInTransitQty,
          poolRelationship,
          relatedSourceSystemId: relatedSourceSystemId || undefined,
          autoResolveConflicts,
          isActive: true,
          notes: notes.trim() || undefined,
        },
      });
      setNotes("");
      onSuccess("Saved Source Ownership rule cleanly.");
      await onRefresh();
    } catch (err) {
      onError(
        err instanceof ApiError
          ? err.message
          : "Failed to save Source Ownership rule.",
      );
    } finally {
      setSavingRule(false);
    }
  }

  async function handleDeactivate(ruleId: string) {
    onError(null);
    onSuccess(null);
    try {
      await apiRequest(`/reconciliation/source-rules/${ruleId}`, {
        method: "DELETE",
      });
      onSuccess("Source ownership rule deactivated.");
      await onRefresh();
    } catch (err) {
      onError(
        err instanceof ApiError ? err.message : "Failed to deactivate rule.",
      );
    }
  }

  return (
    <div className="space-y-6">
      {canEdit ? (
        <form
          onSubmit={(e) => void handleCreateSource(e)}
          className="grid gap-3 rounded-xl border border-(--border) bg-(--surface) p-4 sm:grid-cols-4"
        >
          <div>
            <label
              htmlFor="new-source-code"
              className="block text-xs font-medium text-(--foreground-muted)"
            >
              Source Code
            </label>
            <input
              id="new-source-code"
              required
              placeholder="e.g. UNICOMMERCE_WMS"
              value={newSourceCode}
              onChange={(e) => setNewSourceCode(e.target.value)}
              className="mt-1 w-full rounded-lg border border-(--border) px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label
              htmlFor="new-source-name"
              className="block text-xs font-medium text-(--foreground-muted)"
            >
              Source Display Name
            </label>
            <input
              id="new-source-name"
              required
              placeholder="e.g. Unicommerce India"
              value={newSourceName}
              onChange={(e) => setNewSourceName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-(--border) px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label
              htmlFor="new-source-type"
              className="block text-xs font-medium text-(--foreground-muted)"
            >
              Platform Type
            </label>
            <select
              id="new-source-type"
              value={newSourceType}
              onChange={(e) =>
                setNewSourceType(e.target.value as SourceSystemType)
              }
              className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-3 py-1.5 text-xs"
            >
              {SOURCE_SYSTEM_TYPES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={savingSource}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-400 hover:bg-emerald-500/20 disabled:opacity-60 transition-colors duration-150"
            >
              <Plus className="h-3.5 w-3.5" />
              {savingSource ? "Registering..." : "Register Source System"}
            </button>
          </div>
        </form>
      ) : null}

      {canEdit ? (
        <form
          onSubmit={(e) => void handleSaveRule(e)}
          className="space-y-4 rounded-xl border border-(--border) bg-(--surface) p-5"
        >
          <div>
            <h3 className="text-sm font-semibold text-(--foreground)">
              Configure Source Ownership &amp; Pool Rule
            </h3>
            <p className="text-xs text-(--foreground-subtle)">
              Define source precedence, warehouse pool ownership, quantity field
              meaning, timezone interpretation, bucket inclusions, and
              overlapping/separate pool relationships.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="rule-source"
                className="block text-xs font-medium text-(--foreground-muted)"
              >
                Source System
              </label>
              <select
                id="rule-source"
                value={effectiveSourceId}
                onChange={(e) => setSourceSystemId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-3 py-2 text-xs"
              >
                {sources.length === 0 ? (
                  <option value="">No source systems yet</option>
                ) : (
                  sources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label
                htmlFor="rule-warehouse"
                className="block text-xs font-medium text-(--foreground-muted)"
              >
                Warehouse / Pool Ownership Scope
              </label>
              <select
                id="rule-warehouse"
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-3 py-2 text-xs"
              >
                <option value="">All Warehouses (Org Default)</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="rule-dataset"
                className="block text-xs font-medium text-(--foreground-muted)"
              >
                Report Dataset
              </label>
              <select
                id="rule-dataset"
                value={datasetType}
                onChange={(e) => setDatasetType(e.target.value as DatasetType)}
                className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-3 py-2 text-xs"
              >
                {DATASET_TYPES.map((dt) => (
                  <option key={dt} value={dt}>
                    {DATASET_SPECS[dt].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="rule-priority"
                className="block text-xs font-medium text-(--foreground-muted)"
              >
                Precedence Priority (1 = Highest)
              </label>
              <input
                id="rule-priority"
                type="number"
                min={1}
                max={1000}
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border) px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label
                htmlFor="rule-granularity"
                className="block text-xs font-medium text-(--foreground-muted)"
              >
                Report Mode (Snapshot vs Movement/Delta)
              </label>
              <select
                id="rule-granularity"
                value={reportGranularity}
                onChange={(e) =>
                  setReportGranularity(e.target.value as ReportGranularity)
                }
                className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-3 py-2 text-xs"
              >
                {REPORT_GRANULARITIES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="rule-qty-meaning"
                className="block text-xs font-medium text-(--foreground-muted)"
              >
                Quantity Field Meaning
              </label>
              <select
                id="rule-qty-meaning"
                value={quantityFieldMeaning}
                onChange={(e) =>
                  setQuantityFieldMeaning(e.target.value as QuantityFieldMeaning)
                }
                className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-3 py-2 text-xs"
              >
                {QUANTITY_FIELD_MEANINGS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="rule-timezone"
                className="block text-xs font-medium text-(--foreground-muted)"
              >
                Snapshot Timezone (IANA)
              </label>
              <input
                id="rule-timezone"
                value={snapshotTimezone}
                onChange={(e) => setSnapshotTimezone(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border) px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label
                htmlFor="rule-date-interp"
                className="block text-xs font-medium text-(--foreground-muted)"
              >
                Snapshot Date Interpretation
              </label>
              <select
                id="rule-date-interp"
                value={dateInterpretation}
                onChange={(e) =>
                  setDateInterpretation(e.target.value as DateInterpretation)
                }
                className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-3 py-2 text-xs"
              >
                {DATE_INTERPRETATIONS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="rule-pool-rel"
                className="block text-xs font-medium text-(--foreground-muted)"
              >
                Duplicate Pool Relationship
              </label>
              <select
                id="rule-pool-rel"
                value={poolRelationship}
                onChange={(e) =>
                  setPoolRelationship(e.target.value as PoolRelationship)
                }
                className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-3 py-2 text-xs"
              >
                {POOL_RELATIONSHIPS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="rule-related-source"
                className="block text-xs font-medium text-(--foreground-muted)"
              >
                Overlaps / Mirrors Source (Optional)
              </label>
              <select
                id="rule-related-source"
                value={relatedSourceSystemId}
                onChange={(e) => setRelatedSourceSystemId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-3 py-2 text-xs"
              >
                <option value="">None specified</option>
                {sources
                  .filter((s) => s.id !== effectiveSourceId)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="rule-notes"
                className="block text-xs font-medium text-(--foreground-muted)"
              >
                Governance Notes
              </label>
              <input
                id="rule-notes"
                placeholder="e.g. WMS owns B2C rack stock; Amazon FBA owns FC only"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 w-full rounded-lg border border-(--border) px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid gap-2.5 rounded-lg border border-(--border) bg-(--surface-subtle) p-3 text-xs sm:grid-cols-3">
            <label className="flex items-center gap-2 text-(--foreground)">
              <input
                type="checkbox"
                checked={isPrimary}
                onChange={(e) => setIsPrimary(e.target.checked)}
              />
              Primary authoritative source for this scope
            </label>
            <label className="flex items-center gap-2 text-(--foreground)">
              <input
                type="checkbox"
                checked={autoResolveConflicts}
                onChange={(e) => setAutoResolveConflicts(e.target.checked)}
              />
              Auto-resolve disagreements using precedence rank
            </label>
            <label className="flex items-center gap-2 text-(--foreground)">
              <input
                type="checkbox"
                checked={includesReservedQty}
                onChange={(e) => setIncludesReservedQty(e.target.checked)}
              />
              Reported qty includes reserved units
            </label>
            <label className="flex items-center gap-2 text-(--foreground)">
              <input
                type="checkbox"
                checked={includesBlockedQty}
                onChange={(e) => setIncludesBlockedQty(e.target.checked)}
              />
              Reported qty includes blocked units
            </label>
            <label className="flex items-center gap-2 text-(--foreground)">
              <input
                type="checkbox"
                checked={includesDamagedQty}
                onChange={(e) => setIncludesDamagedQty(e.target.checked)}
              />
              Reported qty includes damaged units
            </label>
            <label className="flex items-center gap-2 text-(--foreground)">
              <input
                type="checkbox"
                checked={includesInTransitQty}
                onChange={(e) => setIncludesInTransitQty(e.target.checked)}
              />
              Report bundles in-transit units (warn if unseparated)
            </label>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingRule || !effectiveSourceId}
              className="rounded-lg bg-(--accent-primary) px-4 py-2 text-xs font-medium text-white hover:bg-(--accent-primary) disabled:opacity-50 transition-colors duration-150 disabled:cursor-not-allowed"
            >
              {savingRule ? "Saving Rule..." : "Save Source Ownership Rule"}
            </button>
          </div>
        </form>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-(--border) bg-(--surface)">
        <table className="min-w-full divide-y divide-(--border) text-xs">
          <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
            <tr>
              <th className="px-3 py-2.5 font-medium">Source</th>
              <th className="px-3 py-2.5 font-medium">Scope / Pool</th>
              <th className="px-3 py-2.5 font-medium">Precedence</th>
              <th className="px-3 py-2.5 font-medium">Mode &amp; Meaning</th>
              <th className="px-3 py-2.5 font-medium">Timezone / Date</th>
              <th className="px-3 py-2.5 font-medium">Pool Relationship</th>
              <th className="px-3 py-2.5 font-medium">Status</th>
              {canEdit ? (
                <th className="px-3 py-2.5 text-right font-medium">Actions</th>
              ) : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-(--border)">
            {rules.length === 0 ? (
              <tr>
                <td
                  colSpan={canEdit ? 8 : 7}
                  className="px-4 py-6 text-center text-(--foreground-subtle)"
                >
                  No Source Ownership rules configured yet. Default behavior
                  treats overlapping sources as unresolved conflicts requiring
                  manual review when they disagree.
                </td>
              </tr>
            ) : (
              rules.map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2.5 font-medium text-(--foreground)">
                    {r.sourceSystemName}
                    <div className="text-[11px] font-normal text-(--foreground-subtle)">
                      {r.datasetType}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-(--foreground-muted)">
                    {r.warehouseCode
                      ? `${r.warehouseCode} (${r.warehouseName ?? ""})`
                      : "All Warehouses"}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-(--foreground)">
                    #{r.priority}{" "}
                    {r.isPrimary ? (
                      <span className="ml-1 rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-sans font-medium text-emerald-400">
                        PRIMARY
                      </span>
                    ) : null}
                    <div className="text-[11px] font-sans text-(--foreground-subtle)">
                      {r.autoResolveConflicts ? "Auto-precedence" : "Manual review"}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-(--foreground-muted)">
                    {r.reportGranularity}
                    <div className="text-[11px] text-(--foreground-subtle)">
                      {r.quantityFieldMeaning}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-(--foreground-muted)">
                    {r.snapshotTimezone}
                    <div className="text-[11px] text-(--foreground-subtle)">
                      {r.dateInterpretation}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-(--foreground-muted)">
                    {r.poolRelationship}
                    {r.relatedSourceSystemCode ? (
                      <div className="text-[11px] text-(--foreground-subtle)">
                        Related: {r.relatedSourceSystemCode}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        r.isActive
                          ? "bg-emerald-500/10 text-emerald-400"
                          : "bg-(--surface-subtle) text-(--foreground-subtle)"
                      }`}
                    >
                      {r.isActive ? "Active" : "Inactive"}
                    </span>
                  </td>
                  {canEdit ? (
                    <td className="px-3 py-2.5 text-right">
                      {r.isActive ? (
                        <button
                          type="button"
                          onClick={() => void handleDeactivate(r.id)}
                          className="inline-flex items-center gap-1 rounded border border-(--border) px-2 py-1 text-[11px] text-(--foreground-muted) hover:bg-(--surface-subtle) transition-colors duration-150"
                        >
                          <Trash2 className="h-3 w-3" />
                          Deactivate
                        </button>
                      ) : null}
                    </td>
                  ) : null}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
