"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";

/**
 * The welcome panel at the top of the dashboard.
 *
 * It exists to orient rather than to inform: the figures below it carry the
 * numbers, so this says who is looking, what the page is about, and the one
 * thing worth doing next. Everything in it is derived from real session data
 * or passed in by the page — there is no invented metric here.
 */

/**
 * The time of day in the organisation's own timezone, not the browser's. A
 * Bengaluru operator opening the page at 9am should be greeted with "morning"
 * even when the laptop is still set to another country.
 */
function greetingFor(timezone: string | undefined): string {
  let hour: number;
  try {
    hour = Number(
      new Intl.DateTimeFormat("en-GB", {
        hour: "numeric",
        hour12: false,
        timeZone: timezone,
      }).format(new Date()),
    );
  } catch {
    // An unknown timezone string must not take the page down with it.
    hour = new Date().getHours();
  }
  if (!Number.isFinite(hour)) hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/** The first name alone — a full legal name in a greeting reads as a form. */
function firstName(fullName: string | undefined): string | null {
  const first = (fullName ?? "").trim().split(/\s+/)[0];
  return first && first.length > 0 ? first : null;
}

export function GreetingHero({
  fullName,
  timezone,
  headline,
  subline,
  action,
  aside,
}: {
  fullName?: string;
  timezone?: string;
  /** The one sentence that says what this screen is for. */
  headline: string;
  subline: string;
  action?: { label: string; href: string };
  /** A short standing note on the right — a principle, not a statistic. */
  aside?: { quote: string; attribution?: string };
}) {
  const name = firstName(fullName);

  return (
    <section
      data-enter
      className="relative overflow-hidden rounded-2xl border border-(--border) bg-(--surface) px-6 py-7 sm:px-8 sm:py-8"
    >
      {/* Two soft washes and a ring of light give the panel depth without an
          illustration that would have to be drawn, licensed and maintained. */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(38rem 22rem at 88% -40%, rgba(91,108,255,0.16), transparent 62%), radial-gradient(26rem 18rem at 102% 120%, rgba(139,124,255,0.14), transparent 60%)",
        }}
      />
      <span
        aria-hidden
        className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full border border-(--accent-primary-border)/50"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute -right-4 -top-10 h-44 w-44 rounded-full border border-(--accent-primary-border)/40"
      />

      <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-2xl">
          <p className="text-sm font-medium text-(--foreground-muted)">
            {greetingFor(timezone)}
            {name ? `, ${name}` : ""}
          </p>
          <h1 className="mt-1.5 text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] text-(--foreground) sm:text-[32px]">
            {headline}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-(--foreground-muted)">
            {subline}
          </p>

          {action && (
            <Link
              href={action.href}
              className="pressable mt-5 inline-flex items-center gap-1.5 rounded-(--radius-tile) bg-(--accent-primary) px-4 py-2.5 text-sm font-semibold text-white transition-[background-color,box-shadow,transform] duration-150 hover:bg-(--accent-primary-hover) hover:shadow-(--elev-raised)"
            >
              {action.label}
              <ArrowRight className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5" />
            </Link>
          )}
        </div>

        {aside && (
          <figure className="shrink-0 border-(--border) pt-5 lg:max-w-[14rem] lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
            <blockquote className="text-sm font-medium leading-relaxed text-(--foreground)">
              {aside.quote}
            </blockquote>
            <span
              aria-hidden
              className="mt-3 block h-[3px] w-10 rounded-full bg-(--accent-primary)"
            />
            {aside.attribution && (
              <figcaption className="mt-2 text-xs text-(--foreground-subtle)">
                {aside.attribution}
              </figcaption>
            )}
          </figure>
        )}
      </div>
    </section>
  );
}
