"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  DEFAULT_CURRENCY_CODE,
  DEFAULT_TIMEZONE,
  type OnboardingStatePayload,
  type OnboardingSupplierDraft,
  type OnboardingWarehouseDraft,
  SAFETY_STOCK_METHODS,
  type SafetyStockMethod,
  SALES_CHANNELS,
  type SalesChannel,
} from "@aii/shared";
import { Check, Plus, Trash2 } from "lucide-react";
import { SessionProvider, useAppSession } from "@/components/app/session-provider";
import { ApiError, apiRequest } from "@/lib/api-client";

const STEP_LABELS = [
  "Business Profile",
  "Sales Channels",
  "Warehouses",
  "Suppliers",
  "Planning Preferences",
  "Create Workspace",
] as const;

const CHANNEL_LABELS: Record<SalesChannel, string> = {
  AMAZON: "Amazon",
  FLIPKART: "Flipkart",
  SHOPIFY: "Shopify",
  WEBSITE: "Own Website (D2C)",
  RETAIL: "Retail / B2B",
  OTHER: "Other",
};

const SAFETY_METHOD_LABELS: Record<SafetyStockMethod, string> = {
  DAYS_OF_COVER: "Days of Cover (Recommended)",
  FIXED_UNITS: "Fixed Safety Units",
  SERVICE_LEVEL: "Service-Level Buffer",
};

function OnboardingWizardInner() {
  const router = useRouter();
  const { user, refreshUser, logout } = useAppSession();

  const [step, setStep] = useState(1);
  const [loadingState, setLoadingState] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const [businessName, setBusinessName] = useState("");
  const [industry, setIndustry] = useState("");
  const [currencyCode, setCurrencyCode] = useState(DEFAULT_CURRENCY_CODE);
  const [timezone, setTimezone] = useState(DEFAULT_TIMEZONE);
  const [salesChannels, setSalesChannels] = useState<SalesChannel[]>(["SHOPIFY"]);
  const [warehouses, setWarehouses] = useState<OnboardingWarehouseDraft[]>([
    { name: "", code: "", city: "", state: "", address: "" },
  ]);
  const [suppliers, setSuppliers] = useState<OnboardingSupplierDraft[]>([
    { name: "", code: "", skuCode: "", defaultLeadTimeDays: 14 },
  ]);
  const [defaultReviewPeriodDays, setDefaultReviewPeriodDays] = useState(7);
  const [targetStockCoverageDays, setTargetStockCoverageDays] = useState(30);
  const [defaultSafetyStockDays, setDefaultSafetyStockDays] = useState(7);
  const [safetyStockMethod, setSafetyStockMethod] =
    useState<SafetyStockMethod>("DAYS_OF_COVER");

  const activeRole = user?.activeOrganization?.role ?? "VIEWER";
  const canEditOnboarding =
    activeRole === "OWNER" || activeRole === "ADMIN" || activeRole === "MANAGER";

  useEffect(() => {
    async function load() {
      try {
        const state = await apiRequest<OnboardingStatePayload>("/onboarding");
        setStep(Math.min(Math.max(state.onboardingStep || 1, 1), 6));
        setBusinessName(state.businessProfile.businessName);
        setIndustry(state.businessProfile.industry || "D2C Consumer Brand");
        setCurrencyCode(state.businessProfile.currencyCode || DEFAULT_CURRENCY_CODE);
        setTimezone(state.businessProfile.timezone || DEFAULT_TIMEZONE);
        if (state.salesChannels.length > 0) {
          setSalesChannels(state.salesChannels);
        }
        if (state.warehouses.length > 0) {
          setWarehouses(state.warehouses);
        }
        if (state.suppliers.length > 0) {
          setSuppliers(state.suppliers);
        }
        setDefaultReviewPeriodDays(state.planningPreferences.defaultReviewPeriodDays);
        setTargetStockCoverageDays(state.planningPreferences.targetStockCoverageDays);
        setDefaultSafetyStockDays(state.planningPreferences.defaultSafetyStockDays);
        setSafetyStockMethod(state.planningPreferences.safetyStockMethod);
      } catch (err) {
        setError(
          err instanceof ApiError ? err.message : "Failed to load onboarding state.",
        );
      } finally {
        setLoadingState(false);
      }
    }
    void load();
  }, []);

  function buildPayload(nextStep: number) {
    const cleanWarehouses = warehouses
      .filter((w) => w.name.trim() && w.code.trim())
      .map((w) => ({
        name: w.name.trim(),
        code: w.code.trim().toUpperCase(),
        city: w.city?.trim() || undefined,
        state: w.state?.trim() || undefined,
        address: w.address?.trim() || undefined,
      }));

    const cleanSuppliers = suppliers
      .filter((s) => s.name.trim() && s.code.trim())
      .map((s) => ({
        name: s.name.trim(),
        code: s.code.trim().toUpperCase(),
        skuCode: s.skuCode?.trim().toUpperCase() || undefined,
        defaultLeadTimeDays:
          s.defaultLeadTimeDays !== null && s.defaultLeadTimeDays !== undefined
            ? Number(s.defaultLeadTimeDays)
            : null,
      }));

    return {
      onboardingStep: nextStep,
      businessProfile: {
        businessName: businessName.trim(),
        industry: industry.trim(),
        currencyCode: currencyCode.trim().toUpperCase(),
        timezone: timezone.trim(),
      },
      salesChannels,
      warehouses: cleanWarehouses,
      suppliers: cleanSuppliers,
      planningPreferences: {
        defaultReviewPeriodDays: Number(defaultReviewPeriodDays),
        targetStockCoverageDays: Number(targetStockCoverageDays),
        defaultSafetyStockDays: Number(defaultSafetyStockDays),
        safetyStockMethod,
      },
    };
  }

  async function saveProgress(targetStep: number) {
    setError(null);
    setSavedNotice(null);
    setSaving(true);
    try {
      await apiRequest<OnboardingStatePayload>("/onboarding/progress", {
        method: "PUT",
        body: buildPayload(targetStep),
      });
      setStep(targetStep);
      setSavedNotice("Progress saved.");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Unable to save onboarding step.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleComplete() {
    setError(null);
    setSaving(true);
    try {
      await apiRequest<OnboardingStatePayload>("/onboarding/complete", {
        method: "POST",
        body: buildPayload(6),
      });
      await refreshUser();
      router.push("/app/dashboard");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to complete onboarding.",
      );
    } finally {
      setSaving(false);
    }
  }

  function toggleChannel(channel: SalesChannel) {
    setSalesChannels((prev) =>
      prev.includes(channel) ? prev.filter((c) => c !== channel) : [...prev, channel],
    );
  }

  if (loadingState) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-12 text-sm text-(--foreground-muted)">
        Loading onboarding progress...
      </div>
    );
  }

  return (
    <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-(--accent-primary)">
            Workspace Onboarding
          </p>
          <h1 className="text-2xl font-semibold text-(--foreground)">
            Configure {businessName || "your organization"}
          </h1>
          <p className="mt-1 text-sm text-(--foreground-muted)">
            Progress saves automatically to your organization so you can resume anytime.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/"
            className="rounded-lg px-3 py-1.5 text-xs font-medium text-(--foreground-muted) transition-colors hover:bg-(--surface-subtle) hover:text-(--foreground)"
          >
            Public site
          </Link>
          <button
            type="button"
            onClick={() => void logout()}
            className="rounded-lg border border-(--border-strong) bg-(--surface) px-3 py-1.5 text-xs font-medium text-(--foreground-muted) transition-colors hover:bg-(--surface-subtle)"
          >
            Sign out
          </button>
        </div>
      </div>

      {/* Stepper */}
      <ol className="mb-8 grid grid-cols-2 gap-2 sm:grid-cols-6">
        {STEP_LABELS.map((label, idx) => {
          const stepNum = idx + 1;
          const active = step === stepNum;
          const done = step > stepNum;
          return (
            <li key={label}>
              <button
                type="button"
                onClick={() => setStep(stepNum)}
                className={`flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs font-medium ${
                  active
                    ? "border-(--accent-primary) bg-(--accent-primary-soft) text-(--accent-primary-hover)"
                    : done
                      ? "border-(--border) bg-(--surface) text-(--foreground)"
                      : "border-(--border) bg-(--surface-subtle) text-(--foreground-subtle)"
                }`}
              >
                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-(--surface) font-mono text-[11px] ring-1 ring-zinc-200">
                  {done ? <Check className="h-3 w-3 text-(--accent-primary)" /> : stepNum}
                </span>
                <span className="truncate">{label}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {!canEditOnboarding && (
        <div className="mb-4 rounded-lg border border-amber-500/30 bg-(--warning-soft) px-4 py-3 text-sm text-amber-400">
          Your role ({activeRole}) is read-only. An Owner, Admin, or Manager must
          complete onboarding setup.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-red-500/30 bg-(--danger-soft) px-4 py-3 text-sm text-(--danger)"
        >
          {error}
        </div>
      )}
      {savedNotice && (
        <div className="mb-4 rounded-lg border border-(--accent-primary-border) bg-(--accent-primary-soft) px-4 py-2 text-xs font-medium text-(--accent-primary-hover)">
          {savedNotice}
        </div>
      )}

      <div className="rounded-2xl border border-(--border) bg-(--surface) p-6 sm:p-8">
        {step === 1 && (
          <div className="space-y-4">
            <h2 className="text-lg font-semibold text-(--foreground)">
              1. Business Profile
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="ob-businessName" className="block text-sm font-medium text-(--foreground-muted)">
                  Business Name
                </label>
                <input
                  id="ob-businessName"
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="ob-industry" className="block text-sm font-medium text-(--foreground-muted)">
                  Industry
                </label>
                <input
                  id="ob-industry"
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  placeholder="e.g. Beauty & Personal Care, Apparel, Food & Beverage"
                  className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="ob-currency" className="block text-sm font-medium text-(--foreground-muted)">
                  Currency (3-letter ISO)
                </label>
                <input
                  id="ob-currency"
                  maxLength={3}
                  value={currencyCode}
                  onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())}
                  className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label htmlFor="ob-timezone" className="block text-sm font-medium text-(--foreground-muted)">
                  Business Timezone (IANA)
                </label>
                <input
                  id="ob-timezone"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 font-mono text-sm"
                />
              </div>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <h2 className="text-lg font-semibold text-(--foreground)">
              2. Sales Channels
            </h2>
            <p className="text-sm text-(--foreground-muted)">
              Select the sales channels your inventory serves.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {SALES_CHANNELS.map((ch) => {
                const selected = salesChannels.includes(ch);
                return (
                  <label
                    key={ch}
                    className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3.5 text-sm font-medium ${
                      selected
                        ? "border-(--accent-primary) bg-(--accent-primary-soft) text-(--accent-primary-hover)"
                        : "border-(--border) bg-(--surface) text-(--foreground-muted)"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => toggleChannel(ch)}
                      className="h-4 w-4 accent-(--accent-primary)"
                    />
                    {CHANNEL_LABELS[ch]}
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-(--foreground)">
                  3. Warehouses
                </h2>
                <p className="text-sm text-(--foreground-muted)">
                  Add initial fulfillment centers (you can add or edit warehouses later).
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setWarehouses((prev) => [
                    ...prev,
                    { name: "", code: "", city: "", state: "", address: "" },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-lg border border-(--border-strong) px-3 py-1.5 text-xs font-medium text-(--foreground-muted) hover:bg-(--surface-subtle) transition-colors duration-150"
              >
                <Plus className="h-3.5 w-3.5" /> Add Warehouse
              </button>
            </div>

            <div className="space-y-3">
              {warehouses.map((wh, index) => (
                <div
                  key={index}
                  className="grid gap-3 rounded-xl border border-(--border) bg-(--background) p-4 sm:grid-cols-12"
                >
                  <input
                    placeholder="Warehouse Name (e.g. Bengaluru FC)"
                    value={wh.name}
                    onChange={(e) =>
                      setWarehouses((prev) =>
                        prev.map((item, i) =>
                          i === index ? { ...item, name: e.target.value } : item,
                        ),
                      )
                    }
                    className="rounded-lg border border-(--border-strong) bg-(--surface) px-3 py-2 text-sm sm:col-span-4"
                  />
                  <input
                    placeholder="Code (e.g. BLR-01)"
                    value={wh.code}
                    onChange={(e) =>
                      setWarehouses((prev) =>
                        prev.map((item, i) =>
                          i === index
                            ? { ...item, code: e.target.value.toUpperCase() }
                            : item,
                        ),
                      )
                    }
                    className="rounded-lg border border-(--border-strong) bg-(--surface) px-3 py-2 font-mono text-sm sm:col-span-2"
                  />
                  <input
                    placeholder="City"
                    value={wh.city ?? ""}
                    onChange={(e) =>
                      setWarehouses((prev) =>
                        prev.map((item, i) =>
                          i === index ? { ...item, city: e.target.value } : item,
                        ),
                      )
                    }
                    className="rounded-lg border border-(--border-strong) bg-(--surface) px-3 py-2 text-sm sm:col-span-2"
                  />
                  <input
                    placeholder="State"
                    value={wh.state ?? ""}
                    onChange={(e) =>
                      setWarehouses((prev) =>
                        prev.map((item, i) =>
                          i === index ? { ...item, state: e.target.value } : item,
                        ),
                      )
                    }
                    className="rounded-lg border border-(--border-strong) bg-(--surface) px-3 py-2 text-sm sm:col-span-3"
                  />
                  <button
                    type="button"
                    aria-label="Remove warehouse"
                    onClick={() =>
                      setWarehouses((prev) => prev.filter((_, i) => i !== index))
                    }
                    className="inline-flex items-center justify-center rounded-lg border border-(--border) bg-(--surface) p-2 text-(--foreground-subtle) hover:text-red-400 sm:col-span-1 transition-colors duration-150"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                  <input
                    placeholder="Optional street address"
                    value={wh.address ?? ""}
                    onChange={(e) =>
                      setWarehouses((prev) =>
                        prev.map((item, i) =>
                          i === index ? { ...item, address: e.target.value } : item,
                        ),
                      )
                    }
                    className="rounded-lg border border-(--border-strong) bg-(--surface) px-3 py-2 text-sm sm:col-span-12"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-(--foreground)">
                  4. Suppliers &amp; Initial SKU Link
                </h2>
                <p className="text-sm text-(--foreground-muted)">
                  Optionally add key suppliers, an example SKU code, and known lead times.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setSuppliers((prev) => [
                    ...prev,
                    { name: "", code: "", skuCode: "", defaultLeadTimeDays: null },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-lg border border-(--border-strong) px-3 py-1.5 text-xs font-medium text-(--foreground-muted) hover:bg-(--surface-subtle) transition-colors duration-150"
              >
                <Plus className="h-3.5 w-3.5" /> Add Supplier
              </button>
            </div>

            <div className="space-y-3">
              {suppliers.map((sup, index) => (
                <div
                  key={index}
                  className="grid gap-3 rounded-xl border border-(--border) bg-(--background) p-4 sm:grid-cols-12"
                >
                  <input
                    placeholder="Supplier Name"
                    value={sup.name}
                    onChange={(e) =>
                      setSuppliers((prev) =>
                        prev.map((item, i) =>
                          i === index ? { ...item, name: e.target.value } : item,
                        ),
                      )
                    }
                    className="rounded-lg border border-(--border-strong) bg-(--surface) px-3 py-2 text-sm sm:col-span-4"
                  />
                  <input
                    placeholder="Code (e.g. SUP-01)"
                    value={sup.code}
                    onChange={(e) =>
                      setSuppliers((prev) =>
                        prev.map((item, i) =>
                          i === index
                            ? { ...item, code: e.target.value.toUpperCase() }
                            : item,
                        ),
                      )
                    }
                    className="rounded-lg border border-(--border-strong) bg-(--surface) px-3 py-2 font-mono text-sm sm:col-span-2"
                  />
                  <input
                    placeholder="Sample SKU (optional)"
                    value={sup.skuCode ?? ""}
                    onChange={(e) =>
                      setSuppliers((prev) =>
                        prev.map((item, i) =>
                          i === index
                            ? { ...item, skuCode: e.target.value.toUpperCase() }
                            : item,
                        ),
                      )
                    }
                    className="rounded-lg border border-(--border-strong) bg-(--surface) px-3 py-2 font-mono text-sm sm:col-span-3"
                  />
                  <input
                    type="number"
                    min={1}
                    max={365}
                    placeholder="Lead days"
                    value={sup.defaultLeadTimeDays ?? ""}
                    onChange={(e) =>
                      setSuppliers((prev) =>
                        prev.map((item, i) =>
                          i === index
                            ? {
                                ...item,
                                defaultLeadTimeDays: e.target.value
                                  ? Number(e.target.value)
                                  : null,
                              }
                            : item,
                        ),
                      )
                    }
                    className="rounded-lg border border-(--border-strong) bg-(--surface) px-3 py-2 text-sm sm:col-span-2"
                  />
                  <button
                    type="button"
                    aria-label="Remove supplier"
                    onClick={() =>
                      setSuppliers((prev) => prev.filter((_, i) => i !== index))
                    }
                    className="inline-flex items-center justify-center rounded-lg border border-(--border) bg-(--surface) p-2 text-(--foreground-subtle) hover:text-red-400 sm:col-span-1 transition-colors duration-150"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-4">
            <h2 className="text-lg font-semibold text-(--foreground)">
              5. Planning Preferences
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="ob-review" className="block text-sm font-medium text-(--foreground-muted)">
                  Default Review Period (days)
                </label>
                <input
                  id="ob-review"
                  type="number"
                  min={1}
                  max={60}
                  value={defaultReviewPeriodDays}
                  onChange={(e) => setDefaultReviewPeriodDays(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="ob-coverage" className="block text-sm font-medium text-(--foreground-muted)">
                  Target Stock Coverage (days)
                </label>
                <input
                  id="ob-coverage"
                  type="number"
                  min={7}
                  max={365}
                  value={targetStockCoverageDays}
                  onChange={(e) => setTargetStockCoverageDays(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="ob-safety" className="block text-sm font-medium text-(--foreground-muted)">
                  Default Safety Stock (days)
                </label>
                <input
                  id="ob-safety"
                  type="number"
                  min={0}
                  max={90}
                  value={defaultSafetyStockDays}
                  onChange={(e) => setDefaultSafetyStockDays(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="ob-method" className="block text-sm font-medium text-(--foreground-muted)">
                  Safety-Stock Method
                </label>
                <select
                  id="ob-method"
                  value={safetyStockMethod}
                  onChange={(e) =>
                    setSafetyStockMethod(e.target.value as SafetyStockMethod)
                  }
                  className="mt-1 w-full rounded-lg border border-(--border-strong) bg-(--surface) px-3 py-2 text-sm transition-colors duration-150 placeholder:text-(--foreground-subtle) hover:border-zinc-400 focus:border-(--accent-primary)"
                >
                  {SAFETY_STOCK_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {SAFETY_METHOD_LABELS[m]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        )}

        {step === 6 && (
          <div className="space-y-4">
            <h2 className="text-lg font-semibold text-(--foreground)">
              6. Create Workspace &amp; Open Dashboard
            </h2>
            <p className="text-sm text-(--foreground-muted)">
              Confirm your setup below. Submitting initializes your workspace and takes
              you to the dashboard.
            </p>
            <dl className="grid gap-3 rounded-xl border border-(--border) bg-(--background) p-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-(--foreground-subtle)">Organization</dt>
                <dd className="font-medium text-(--foreground)">
                  {businessName} ({industry})
                </dd>
              </div>
              <div>
                <dt className="text-xs text-(--foreground-subtle)">Currency &amp; Timezone</dt>
                <dd className="font-mono text-(--foreground)">
                  {currencyCode} &bull; {timezone}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-(--foreground-subtle)">Sales Channels</dt>
                <dd className="text-(--foreground)">
                  {salesChannels.length > 0 ? salesChannels.join(", ") : "None selected"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-(--foreground-subtle)">Warehouses &amp; Suppliers</dt>
                <dd className="text-(--foreground)">
                  {warehouses.filter((w) => w.name && w.code).length} warehouses &bull;{" "}
                  {suppliers.filter((s) => s.name && s.code).length} suppliers
                </dd>
              </div>
            </dl>
          </div>
        )}

        {/* Footer controls */}
        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-(--border) pt-5">
          <div className="flex gap-2">
            {step > 1 && (
              <button
                type="button"
                disabled={saving}
                onClick={() => setStep((s) => Math.max(1, s - 1))}
                className="rounded-lg border border-(--border-strong) bg-(--surface) px-4 py-2 text-sm font-medium text-(--foreground-muted) hover:bg-(--surface-subtle) transition-colors duration-150"
              >
                Back
              </button>
            )}
            {canEditOnboarding && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveProgress(step)}
                className="rounded-lg border border-(--border-strong) bg-(--surface) px-4 py-2 text-sm font-medium text-(--foreground-muted) hover:bg-(--surface-subtle) transition-colors duration-150"
              >
                Save Progress
              </button>
            )}
          </div>

          {step < 6 ? (
            <button
              type="button"
              disabled={saving || !canEditOnboarding}
              onClick={() => void saveProgress(step + 1)}
              className="rounded-lg bg-(--accent-primary) px-5 py-2 text-sm font-medium text-white hover:bg-(--accent-primary-hover) disabled:opacity-60 transition-colors duration-150 disabled:cursor-not-allowed"
            >
              {saving ? "Saving..." : "Save & Continue"}
            </button>
          ) : (
            <button
              type="button"
              disabled={saving || !canEditOnboarding}
              onClick={() => void handleComplete()}
              className="rounded-lg bg-(--accent-primary) px-5 py-2 text-sm font-medium text-white hover:bg-(--accent-primary-hover) disabled:opacity-60 transition-colors duration-150 disabled:cursor-not-allowed"
            >
              {saving ? "Creating workspace..." : "Launch Dashboard"}
            </button>
          )}
        </div>
      </div>
    </main>
  );
}

export default function OnboardingPage() {
  return (
    <SessionProvider>
      <OnboardingWizardInner />
    </SessionProvider>
  );
}
