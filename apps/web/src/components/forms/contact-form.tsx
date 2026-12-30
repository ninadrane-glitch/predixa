"use client";

import { useState, type FormEvent } from "react";
import { ContactInquirySchema, type PublicInquiryResponse } from "@aii/shared";
import { CheckCircle2, Loader2 } from "lucide-react";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001/api/v1";

export function ContactForm() {
  const [fullName, setFullName] = useState("");
  const [workEmail, setWorkEmail] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [phone, setPhone] = useState("");
  const [topic, setTopic] = useState("Product & Onboarding");
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<PublicInquiryResponse | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsed = ContactInquirySchema.safeParse({
      fullName,
      workEmail,
      companyName,
      phone: phone.trim() || undefined,
      topic,
      message,
      website: website || undefined,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Please review the form fields.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch(`${API_BASE_URL}/public/contact`, {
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
              : `Unable to submit inquiry (status ${String(response.status)}).`;
        throw new Error(errMessage);
      }

      setSubmitted(body as PublicInquiryResponse);
      setFullName("");
      setWorkEmail("");
      setCompanyName("");
      setPhone("");
      setMessage("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Network error while sending inquiry. Please try again.",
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
            <h2 className="text-lg font-semibold text-(--foreground)">Inquiry received</h2>
            <p className="text-sm text-(--foreground-muted)">{submitted.message}</p>
            <p className="font-mono text-xs text-(--foreground-muted)">
              Reference ID: {submitted.id}
            </p>
            <button
              type="button"
              onClick={() => setSubmitted(null)}
              className="mt-2 inline-flex rounded-lg border border-(--border-strong) bg-(--surface) px-3 py-1.5 text-xs font-medium text-(--foreground) hover:bg-(--surface-subtle) transition-colors duration-150"
            >
              Send another inquiry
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
          <label htmlFor="contact-fullName" className="block text-sm font-medium text-(--foreground)">
            Full Name <span className="text-red-400">*</span>
          </label>
          <input
            id="contact-fullName"
            name="fullName"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-(--border-strong) bg-(--surface) px-3.5 py-2.5 text-sm text-(--foreground) focus:border-(--accent-primary)"
          />
        </div>
        <div>
          <label htmlFor="contact-workEmail" className="block text-sm font-medium text-(--foreground)">
            Work Email <span className="text-red-400">*</span>
          </label>
          <input
            id="contact-workEmail"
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
          <label htmlFor="contact-companyName" className="block text-sm font-medium text-(--foreground)">
            Company / Brand Name <span className="text-red-400">*</span>
          </label>
          <input
            id="contact-companyName"
            name="companyName"
            required
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-(--border-strong) bg-(--surface) px-3.5 py-2.5 text-sm text-(--foreground) focus:border-(--accent-primary)"
          />
        </div>
        <div>
          <label htmlFor="contact-phone" className="block text-sm font-medium text-(--foreground)">
            Phone (optional)
          </label>
          <input
            id="contact-phone"
            name="phone"
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-(--border-strong) bg-(--surface) px-3.5 py-2.5 text-sm text-(--foreground) focus:border-(--accent-primary)"
          />
        </div>
      </div>

      <div>
        <label htmlFor="contact-topic" className="block text-sm font-medium text-(--foreground)">
          Topic
        </label>
        <select
          id="contact-topic"
          name="topic"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          className="mt-1.5 w-full rounded-lg border border-(--border-strong) bg-(--surface) px-3.5 py-2.5 text-sm text-(--foreground) focus:border-(--accent-primary)"
        >
          <option value="Product & Onboarding">Product &amp; Onboarding</option>
          <option value="Data Formats & Imports">Data Formats &amp; Imports</option>
          <option value="Pricing & Multi-Warehouse Setup">Pricing &amp; Multi-Warehouse Setup</option>
          <option value="Security & Multi-Tenancy">Security &amp; Multi-Tenancy</option>
        </select>
      </div>

      <div>
        <label htmlFor="contact-message" className="block text-sm font-medium text-(--foreground)">
          How can we help? <span className="text-red-400">*</span>
        </label>
        <textarea
          id="contact-message"
          name="message"
          rows={4}
          required
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Tell us about your warehouses, SKU count, and reporting exports..."
          className="mt-1.5 w-full rounded-lg border border-(--border-strong) bg-(--surface) px-3.5 py-2.5 text-sm text-(--foreground) focus:border-(--accent-primary)"
        />
      </div>

      <div className="hidden" aria-hidden="true">
        <label htmlFor="contact-website">Website</label>
        <input
          id="contact-website"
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
        {submitting ? "Sending inquiry..." : "Send Inquiry"}
      </button>
    </form>
  );
}
