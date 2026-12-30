"use client";

import { useState, type FormEvent } from "react";
import {
  DemoRequestSchema,
  type PublicInquiryResponse,
  SKU_BANDS,
  type SkuBand,
  WAREHOUSE_BANDS,
  type WarehouseBand,
} from "@aii/shared";
import { CheckCircle2, Loader2 } from "lucide-react";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001/api/v1";

export function DemoRequestForm() {
  const [fullName, setFullName] = useState("");
  const [workEmail, setWorkEmail] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [phone, setPhone] = useState("");
  const [warehouseBand, setWarehouseBand] = useState<WarehouseBand>("2-5");
  const [skuBand, setSkuBand] = useState<SkuBand>("250-1,000");
  const [primaryChallenge, setPrimaryChallenge] = useState("");
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<PublicInquiryResponse | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsed = DemoRequestSchema.safeParse({
      fullName,
      workEmail,
      companyName,
      phone: phone.trim() || undefined,
      warehouseBand,
      skuBand,
      primaryChallenge: primaryChallenge.trim() || undefined,
      message: message.trim() || undefined,
      website: website || undefined,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Please review your demo request.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch(`${API_BASE_URL}/public/demo-requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });

      const body = (await response.json().catch(() => ({}))) as Omit<
        Partial<PublicInquiryResponse>,
        "message"
      > & {
        message?: string | string[];
      };

      if (!response.ok) {
        const errMessage =
          typeof body.message === "string"
            ? body.message
            : Array.isArray(body.message)
              ? body.message.join(", ")
              : `Unable to submit demo request (status ${String(response.status)}).`;
        throw new Error(errMessage);
      }

      setSubmitted(body as PublicInquiryResponse);
      setFullName("");
      setWorkEmail("");
      setCompanyName("");
      setPhone("");
      setPrimaryChallenge("");
      setMessage("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Network error while booking demo. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (submitted) {
    return (
      <div
        role="status"
        className="rounded-2xl border border-(--accent-primary-border) bg-(--accent-primary-soft) p-6"
      >
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-(--accent-primary)" />
          <div className="space-y-2">
            <h2 className="text-lg font-semibold text-(--foreground)">
              Demo request saved
            </h2>
            <p className="text-sm text-(--foreground-muted)">{submitted.message}</p>
            <p className="font-mono text-xs text-(--foreground-muted)">
              Request ID: {submitted.id}
            </p>
            <button
              type="button"
              onClick={() => setSubmitted(null)}
              className="mt-2 inline-flex rounded-lg border border-(--border-strong) bg-(--surface) px-3 py-1.5 text-xs font-medium text-(--foreground) hover:bg-(--surface-subtle) transition-colors duration-150"
            >
              Submit another request
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="space-y-5 rounded-2xl border border-(--border) bg-(--surface) p-6 sm:p-8"
    >
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-500/30 bg-(--danger-soft) px-4 py-3 text-sm text-(--danger)"
        >
          {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="demo-fullName" className="block text-sm font-medium text-(--foreground)">
            Full Name <span className="text-red-400">*</span>
          </label>
          <input
            id="demo-fullName"
            name="fullName"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-(--border-strong) bg-(--surface) px-3.5 py-2.5 text-sm text-(--foreground) focus:border-(--accent-primary)"
          />
        </div>
        <div>
          <label htmlFor="demo-workEmail" className="block text-sm font-medium text-(--foreground)">
            Work Email <span className="text-red-400">*</span>
          </label>
          <input
            id="demo-workEmail"
            name="workEmail"
            type="email"
            required
            value={workEmail}
            onChange={(e) => setWorkEmail(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-(--border-strong) bg-(--surface) px-3.5 py-2.5 text-sm text-(--foreground) focus:border-(--accent-primary)"
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="demo-companyName" className="block text-sm font-medium text-(--foreground)">
            Company / Brand Name <span className="text-red-400">*</span>
          </label>
          <input
            id="demo-companyName"
            name="companyName"
            required
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-(--border-strong) bg-(--surface) px-3.5 py-2.5 text-sm text-(--foreground) focus:border-(--accent-primary)"
          />
        </div>
        <div>
          <label htmlFor="demo-phone" className="block text-sm font-medium text-(--foreground)">
            Phone (optional)
          </label>
          <input
            id="demo-phone"
            name="phone"
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-(--border-strong) bg-(--surface) px-3.5 py-2.5 text-sm text-(--foreground) focus:border-(--accent-primary)"
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="demo-warehouseBand" className="block text-sm font-medium text-(--foreground)">
            Active Warehouses / FCs <span className="text-red-400">*</span>
          </label>
          <select
            id="demo-warehouseBand"
            name="warehouseBand"
            value={warehouseBand}
            onChange={(e) => setWarehouseBand(e.target.value as WarehouseBand)}
            className="mt-1.5 w-full rounded-lg border border-(--border-strong) bg-(--surface) px-3.5 py-2.5 text-sm text-(--foreground) focus:border-(--accent-primary)"
          >
            {WAREHOUSE_BANDS.map((band) => (
              <option key={band} value={band}>
                {band} {band === "1" ? "Warehouse" : "Warehouses"}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="demo-skuBand" className="block text-sm font-medium text-(--foreground)">
            Active SKUs <span className="text-red-400">*</span>
          </label>
          <select
            id="demo-skuBand"
            name="skuBand"
            value={skuBand}
            onChange={(e) => setSkuBand(e.target.value as SkuBand)}
            className="mt-1.5 w-full rounded-lg border border-(--border-strong) bg-(--surface) px-3.5 py-2.5 text-sm text-(--foreground) focus:border-(--accent-primary)"
          >
            {SKU_BANDS.map((band) => (
              <option key={band} value={band}>
                {band} SKUs
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label htmlFor="demo-primaryChallenge" className="block text-sm font-medium text-(--foreground)">
          Primary Inventory Priority (optional)
        </label>
        <input
          id="demo-primaryChallenge"
          name="primaryChallenge"
          value={primaryChallenge}
          onChange={(e) => setPrimaryChallenge(e.target.value)}
          placeholder="e.g. Multi-warehouse stockouts, excess capital, PO reconciliation"
          className="mt-1.5 w-full rounded-lg border border-(--border-strong) bg-(--surface) px-3.5 py-2.5 text-sm text-(--foreground) focus:border-(--accent-primary)"
        />
      </div>

      <div>
        <label htmlFor="demo-message" className="block text-sm font-medium text-(--foreground)">
          Current Data Sources / Notes (optional)
        </label>
        <textarea
          id="demo-message"
          name="message"
          rows={3}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="e.g. Monthly Tally, Unicommerce, Shopify, and Amazon CSV exports..."
          className="mt-1.5 w-full rounded-lg border border-(--border-strong) bg-(--surface) px-3.5 py-2.5 text-sm text-(--foreground) focus:border-(--accent-primary)"
        />
      </div>

      <div className="hidden" aria-hidden="true">
        <label htmlFor="demo-website">Website</label>
        <input
          id="demo-website"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          value={website}
          onChange={(e) => setWebsite(e.target.value)}
        />
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-(--accent-primary) px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-(--accent-primary-hover) disabled:opacity-60 sm:w-auto disabled:cursor-not-allowed"
      >
        {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
        {submitting ? "Submitting request..." : "Request Walkthrough"}
      </button>
    </form>
  );
}
