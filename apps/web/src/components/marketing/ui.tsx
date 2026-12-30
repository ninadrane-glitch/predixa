import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-8 w-8 items-center justify-center rounded-lg bg-(--accent-primary) text-white shadow-(--elev-card)",
        className,
      )}
      aria-hidden="true"
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <path d="M14 17.5h7" />
        <path d="M17.5 14v7" />
      </svg>
    </span>
  );
}

export function ButtonLink({
  href,
  variant = "primary",
  size = "md",
  className,
  children,
}: {
  href: string;
  variant?: "primary" | "secondary" | "ghost";
  size?: "sm" | "md" | "lg";
  className?: string;
  children: ReactNode;
}) {
  const variantClasses = {
    // The glow is the brand's one indulgence, and it belongs on the single
    // action the page is actually asking for.
    primary:
      "bg-(--accent-primary) text-white hover:bg-(--accent-primary-hover) shadow-[0_1px_2px_rgba(0,0,0,0.4),0_8px_24px_-8px_rgba(139,92,246,0.55)] hover:shadow-[0_1px_2px_rgba(0,0,0,0.4),0_10px_30px_-8px_rgba(139,92,246,0.75)]",
    secondary:
      "border border-(--border-strong) bg-(--surface) text-(--foreground) hover:border-(--accent-primary-border) hover:bg-(--surface-subtle)",
    ghost:
      "text-(--foreground-muted) hover:bg-(--surface-subtle) hover:text-(--foreground)",
  }[variant];

  const sizeClasses = {
    sm: "px-3 py-1.5 text-xs",
    md: "px-4 py-2.5 text-sm",
    lg: "px-5 py-3 text-sm",
  }[size];

  return (
    <Link
      href={href}
      className={cn(
        "btn-arrow pressable inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-[background-color,border-color,box-shadow,transform] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent-primary)",
        variantClasses,
        sizeClasses,
        className,
      )}
    >
      {children}
    </Link>
  );
}

export function StatusPill({
  tone = "green",
  children,
}: {
  tone?: "green" | "blue" | "amber" | "neutral";
  children: ReactNode;
}) {
  const toneClasses = {
    green:
      "border-(--accent-primary-border) bg-(--accent-primary-soft) text-(--accent-primary-hover)",
    blue: "border-(--accent-secondary-border) bg-(--accent-secondary-soft) text-(--accent-secondary)",
    amber: "border-amber-500/30 bg-(--warning-soft) text-(--warning)",
    neutral: "border-(--border) bg-(--surface-subtle) text-(--foreground-muted)",
  }[tone];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium",
        toneClasses,
      )}
    >
      {children}
    </span>
  );
}

export function SectionContainer({
  id,
  subtle = false,
  tint = false,
  className,
  children,
}: {
  id?: string;
  subtle?: boolean;
  tint?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className={cn(
        "relative py-16 sm:py-22",
        tint
          ? "border-y border-(--border)"
          : subtle
            ? "border-y border-(--border) bg-(--surface-subtle)"
            : "bg-(--background)",
        className,
      )}
    >
      {/* A soft periwinkle→violet wash that breaks the alternating white/grey
          rhythm with the brand's own colour, without competing with the cards
          that sit on top of it. aria-hidden; no pointer events. */}
      {tint && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,var(--accent-primary-soft),transparent_55%),radial-gradient(42rem_28rem_at_88%_0%,var(--accent-secondary-soft),transparent_60%)]"
        />
      )}
      <div className="relative mx-auto max-w-6xl px-4 sm:px-6">{children}</div>
    </section>
  );
}

/**
 * A section label, set in the mono face with a violet tick.
 *
 * This replaces the pill that used to sit here: a coloured pill above every
 * heading is the stock template signature, and it competed with the real
 * status pills used inside the product for actual state.
 */
export function Eyebrow({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <p className={cn("eyebrow flex items-center gap-2", className)}>
      <span
        aria-hidden="true"
        className="inline-block h-1 w-1 rounded-full bg-(--accent-primary)"
      />
      {children}
    </p>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  description,
  centered = false,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  centered?: boolean;
}) {
  return (
    <div className={cn("max-w-2xl", centered && "mx-auto text-center")}>
      {eyebrow && (
        <Eyebrow className={cn("mb-4", centered && "justify-center")}>
          {eyebrow}
        </Eyebrow>
      )}
      <h2 className="display-lg text-(--foreground)">{title}</h2>
      {description && (
        <p className="mt-4 text-[15px] leading-[1.7] text-(--foreground-muted)">
          {description}
        </p>
      )}
    </div>
  );
}
