"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  FORECAST_METHOD_CODES,
  type ForecastMethodCode,
  type OrganizationSettingsDetail,
  SAFETY_STOCK_METHODS,
  type SafetyStockMethod,
  UserProfileUpdateSchema,
} from "@aii/shared";
import { PageHeader } from "@/components/app/not-implemented-panel";
import { useAppSession } from "@/components/app/session-provider";
import { ApiError, apiRequest } from "@/lib/api-client";

export default function SettingsPage() {
  const { user, refreshUser } = useAppSession();
  const role = user?.activeOrganization?.role ?? "VIEWER";
  const canEditOrg = role === "OWNER" || role === "ADMIN" || role === "MANAGER";

  const [orgName, setOrgName] = useState("");
  const [industry, setIndustry] = useState("");
  const [currencyCode, setCurrencyCode] = useState("INR");
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [defaultReviewPeriodDays, setDefaultReviewPeriodDays] = useState(7);
  const [targetStockCoverageDays, setTargetStockCoverageDays] = useState(30);
  const [defaultSafetyStockDays, setDefaultSafetyStockDays] = useState(7);
  const [safetyStockMethod, setSafetyStockMethod] =
    useState<SafetyStockMethod>("DAYS_OF_COVER");
  const [excessCoverDaysThreshold, setExcessCoverDaysThreshold] = useState(90);
  const [defaultForecastMethod, setDefaultForecastMethod] =
    useState<ForecastMethodCode>("MA_30");
  const [stockoutHorizonDays, setStockoutHorizonDays] = useState(30);
  const [stockoutHighRiskBufferPct, setStockoutHighRiskBufferPct] =
    useState(15);

  const [fullName, setFullName] = useState(user?.fullName ?? "");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    setFullName(user?.fullName ?? "");
    async function load() {
      setLoading(true);
      try {
        const org = await apiRequest<OrganizationSettingsDetail>(
          "/organizations/current",
        );
        setOrgName(org.name);
        setIndustry(org.industry ?? "");
        setCurrencyCode(org.currencyCode);
        setTimezone(org.timezone);
        setDefaultReviewPeriodDays(org.defaultReviewPeriodDays);
        setTargetStockCoverageDays(org.targetStockCoverageDays);
        setDefaultSafetyStockDays(org.defaultSafetyStockDays);
        setSafetyStockMethod(org.safetyStockMethod);
        setExcessCoverDaysThreshold(org.excessCoverDaysThreshold);
        setDefaultForecastMethod(org.defaultForecastMethod ?? "MA_30");
        setStockoutHorizonDays(org.stockoutHorizonDays ?? 30);
        setStockoutHighRiskBufferPct(org.stockoutHighRiskBufferPct ?? 15);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Failed to load settings.");
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [user?.activeOrganization?.organizationId, user?.fullName]);

  async function handleSaveOrg(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    try {
      await apiRequest("/organizations/current", {
        method: "PATCH",
        body: {
          name: orgName.trim(),
          industry: industry.trim() || undefined,
          currencyCode: currencyCode.trim().toUpperCase(),
          timezone: timezone.trim(),
          defaultReviewPeriodDays: Number(defaultReviewPeriodDays),
          targetStockCoverageDays: Number(targetStockCoverageDays),
          defaultSafetyStockDays: Number(defaultSafetyStockDays),
          safetyStockMethod,
          excessCoverDaysThreshold: Number(excessCoverDaysThreshold),
          defaultForecastMethod,
          stockoutHorizonDays: Number(stockoutHorizonDays),
          stockoutHighRiskBufferPct: Number(stockoutHighRiskBufferPct),
        },
      });
      await refreshUser();
      setSuccess("Organization settings updated.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update settings.");
    }
  }

  async function handleSaveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    const parsed = UserProfileUpdateSchema.safeParse({ fullName });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid user name.");
      return;
    }

    try {
      await apiRequest("/auth/me", {
        method: "PATCH",
        body: parsed.data,
      });
      await refreshUser();
      setSuccess("User profile updated.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update profile.");
    }
  }

  return (
    <div>
      <PageHeader
        title="Settings"
        description="Manage organization profile, currency, timezone, planning defaults, and your user profile."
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

      <div className="grid gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleSaveOrg}
          className="space-y-4 rounded-2xl border border-(--border) bg-(--surface) p-6 lg:col-span-8"
        >
          <h2 className="text-base font-semibold text-(--foreground)">
            Organization Profile &amp; Planning Defaults
          </h2>
          {loading ? (
            <p className="text-sm text-(--foreground-subtle)">Loading organization settings...</p>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="set-orgName" className="block text-xs font-medium text-(--foreground-muted)">
                    Organization Name
                  </label>
                  <input
                    id="set-orgName"
                    disabled={!canEditOrg}
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm disabled:bg-(--surface-subtle)"
                  />
                </div>
                <div>
                  <label htmlFor="set-industry" className="block text-xs font-medium text-(--foreground-muted)">
                    Industry
                  </label>
                  <input
                    id="set-industry"
                    disabled={!canEditOrg}
                    value={industry}
                    onChange={(e) => setIndustry(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm disabled:bg-(--surface-subtle)"
                  />
                </div>
                <div>
                  <label htmlFor="set-currency" className="block text-xs font-medium text-(--foreground-muted)">
                    Currency (ISO)
                  </label>
                  <input
                    id="set-currency"
                    maxLength={3}
                    disabled={!canEditOrg}
                    value={currencyCode}
                    onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())}
                    className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 font-mono text-sm disabled:bg-(--surface-subtle)"
                  />
                </div>
                <div>
                  <label htmlFor="set-timezone" className="block text-xs font-medium text-(--foreground-muted)">
                    Timezone (IANA)
                  </label>
                  <input
                    id="set-timezone"
                    disabled={!canEditOrg}
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 font-mono text-sm disabled:bg-(--surface-subtle)"
                  />
                </div>
                <div>
                  <label htmlFor="set-review" className="block text-xs font-medium text-(--foreground-muted)">
                    Default Review Period (days)
                  </label>
                  <input
                    id="set-review"
                    type="number"
                    min={1}
                    max={60}
                    disabled={!canEditOrg}
                    value={defaultReviewPeriodDays}
                    onChange={(e) => setDefaultReviewPeriodDays(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm disabled:bg-(--surface-subtle)"
                  />
                </div>
                <div>
                  <label htmlFor="set-coverage" className="block text-xs font-medium text-(--foreground-muted)">
                    Target Stock Coverage (days)
                  </label>
                  <input
                    id="set-coverage"
                    type="number"
                    min={7}
                    max={365}
                    disabled={!canEditOrg}
                    value={targetStockCoverageDays}
                    onChange={(e) => setTargetStockCoverageDays(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm disabled:bg-(--surface-subtle)"
                  />
                </div>
                <div>
                  <label htmlFor="set-safety" className="block text-xs font-medium text-(--foreground-muted)">
                    Default Safety Stock (days)
                  </label>
                  <input
                    id="set-safety"
                    type="number"
                    min={0}
                    max={90}
                    disabled={!canEditOrg}
                    value={defaultSafetyStockDays}
                    onChange={(e) => setDefaultSafetyStockDays(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm disabled:bg-(--surface-subtle)"
                  />
                </div>
                <div>
                  <label htmlFor="set-method" className="block text-xs font-medium text-(--foreground-muted)">
                    Safety-Stock Method
                  </label>
                  <select
                    id="set-method"
                    disabled={!canEditOrg}
                    value={safetyStockMethod}
                    onChange={(e) =>
                      setSafetyStockMethod(e.target.value as SafetyStockMethod)
                    }
                    className="mt-1 w-full rounded-lg border border-(--border-strong) bg-(--surface) px-3 py-2 text-sm disabled:bg-(--surface-subtle)"
                  >
                    {SAFETY_STOCK_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="set-excess" className="block text-xs font-medium text-(--foreground-muted)">
                  Excess Cover Threshold (days)
                </label>
                <input
                  id="set-excess"
                  type="number"
                  min={30}
                  max={365}
                  disabled={!canEditOrg}
                  value={excessCoverDaysThreshold}
                  onChange={(e) =>
                    setExcessCoverDaysThreshold(Number(e.target.value))
                  }
                  className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm disabled:bg-(--surface-subtle)"
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="set-forecast-method" className="block text-xs font-medium text-(--foreground-muted)">
                    Default Forecast Method
                  </label>
                  <select
                    id="set-forecast-method"
                    disabled={!canEditOrg}
                    value={defaultForecastMethod}
                    onChange={(e) =>
                      setDefaultForecastMethod(e.target.value as ForecastMethodCode)
                    }
                    className="mt-1 w-full rounded-lg border border-(--border-strong) bg-(--surface) px-3 py-2 text-sm disabled:bg-(--surface-subtle)"
                  >
                    {FORECAST_METHOD_CODES.map((fm) => (
                      <option key={fm} value={fm}>
                        {fm}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="set-stockout-horizon" className="block text-xs font-medium text-(--foreground-muted)">
                    Stockout Planning Horizon (days)
                  </label>
                  <input
                    id="set-stockout-horizon"
                    type="number"
                    min={7}
                    max={180}
                    disabled={!canEditOrg}
                    value={stockoutHorizonDays}
                    onChange={(e) =>
                      setStockoutHorizonDays(Number(e.target.value))
                    }
                    className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm disabled:bg-(--surface-subtle)"
                  />
                </div>
                <div>
                  <label htmlFor="set-high-risk-buf" className="block text-xs font-medium text-(--foreground-muted)">
                    High-Risk ROP Buffer (%)
                  </label>
                  <input
                    id="set-high-risk-buf"
                    type="number"
                    min={0}
                    max={100}
                    disabled={!canEditOrg}
                    value={stockoutHighRiskBufferPct}
                    onChange={(e) =>
                      setStockoutHighRiskBufferPct(Number(e.target.value))
                    }
                    className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm disabled:bg-(--surface-subtle)"
                  />
                </div>
              </div>

              {canEditOrg ? (
                <button
                  type="submit"
                  className="rounded-lg bg-(--accent-primary) px-4 py-2 text-xs font-medium text-white hover:bg-(--accent-primary-hover) transition-colors duration-150"
                >
                  Save Organization Settings
                </button>
              ) : (
                <p className="text-xs text-(--foreground-subtle)">
                  Read-only role ({role}). Only Owners, Admins, and Managers can update organization settings.
                </p>
              )}
            </>
          )}
        </form>

        <form
          onSubmit={handleSaveProfile}
          className="space-y-4 rounded-2xl border border-(--border) bg-(--surface) p-6 lg:col-span-4"
        >
          <h2 className="text-base font-semibold text-(--foreground)">User Profile</h2>
          <div>
            <label htmlFor="set-email" className="block text-xs font-medium text-(--foreground-muted)">
              Email
            </label>
            <input
              id="set-email"
              disabled
              value={user?.email ?? ""}
              className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface-subtle) px-3 py-2 text-sm text-(--foreground-subtle)"
            />
          </div>
          <div>
            <label htmlFor="set-fullName" className="block text-xs font-medium text-(--foreground-muted)">
              Full Name
            </label>
            <input
              id="set-fullName"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-(--border-strong) px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 transition-colors duration-150"
          >
            Update Profile
          </button>
        </form>
      </div>
    </div>
  );
}
