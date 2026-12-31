import { Children } from "react";
import Link from "next/link";
import { ArrowUpRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { AnimatedNumber } from "./animated-number";

/**
 * One headline figure. Every KPI in the app renders through this so the label,
 * the number and the footnote sit on the same baselines on every page, and so a
 * card that navigates somewhere looks different from one that does not.
 */

export type StatTone = "neutral" | "positive" | "warning" | "critical" | "info";

const VALUE_TONE: Record<StatTone, string> = {
  neutral: "text-(--foreground)",
  positive: "text-emerald-400",
  warning: "text-amber-400",
  critical: "text-red-400",
  info: "text-(--accent-primary)",
};

const HOVER_TONE: Record<StatTone, string> = {
  neutral: "hover:border-(--border-strong)",
  positive: "hover:border-emerald-500/40",
  warning: "hover:border-amber-500/40",
  critical: "hover:border-red-500/40",
  info: "hover:border-blue-500/40",
};

/**
 * The icon sits in a soft tinted tile. The tint carries the same severity the
 * number does, which is what lets a wall of ten figures be scanned by colour
 * before a single label is read.
 */
const TILE_TONE: Record<StatTone, string> = {
  neutral: "bg-(--accent-primary-soft) text-(--accent-primary)",
  positive: "bg-emerald-500/12 text-emerald-400",
  warning: "bg-amber-500/14 text-amber-400",
  critical: "bg-rose-500/12 text-rose-400",
  info: "bg-sky-500/12 text-sky-400",
};

export function StatCard({
  label,
  value,
  caption,
  tone = "neutral",
  href,
  icon: Icon,
  className,
}: {
  label: string;
  value: string | number;
  caption?: string;
  tone?: StatTone;
  href?: string;
  /** Shown in a tinted tile beside the figure. */
  icon?: LucideIcon;
  className?: string;
}) {
  const body = (
    <>
      {/* The accent edge is the second channel for severity, so a tile needing
          attention is findable without reading ten numbers. A card with an
          icon tile already carries its tone there, so it does not get an edge
          as well — two markers for one meaning is noise. */}
      {!Icon && (tone === "critical" || tone === "warning") && (
        <span
          aria-hidden
          className={cn(
            "absolute inset-y-3 left-0 w-0.75 rounded-r-full",
            tone === "critical" ? "bg-rose-600" : "bg-amber-500",
          )}
        />
      )}

      {/* The icon and label share the top row; the figure gets a row of its
          own beneath them. Stacking it beside the tile looked tidier with
          short counts but left a currency value about 110px to live in, so
          "₹1,38,550.00" wrapped mid-number and "Unavailable" split mid-word.
          A number that breaks across lines cannot be read at a glance, which
          is the only thing these cards are for. */}
      {/* The "go there" arrow is chrome, not content, so it is pinned to the
          corner rather than competing with the label for the row's width. In
          flow it was a third flex child and took 22px the label needed. */}
      {href && (
        <ArrowUpRight
          aria-hidden
          className="absolute right-3.5 top-3.5 h-3.5 w-3.5 text-(--foreground-subtle) transition-all duration-150 group-hover:translate-x-px group-hover:-translate-y-px group-hover:text-(--accent-primary)"
        />
      )}

      {/* Two cards fit a 390px phone. Beside its icon tile the label had
          about 90px, narrower than the single word "RECOMMENDATIONS", so it
          either ran under the card's clipped edge or broke as "RECOMME /
          NDATIONS". Below 640px the tile takes a line of its own and the
          label gets the card's full width, which every label in the product
          fits on two lines. From 640px up there is room for the row, and the
          row is tighter, so it comes back. */}
      <div className="flex items-start gap-2 sm:flex-row sm:gap-2.5 max-sm:flex-col">
        {Icon && (
          <span
            aria-hidden
            className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-(--radius-tile)",
              TILE_TONE[tone],
            )}
          >
            <Icon className="h-4.5 w-4.5" strokeWidth={2} />
          </span>
        )}

        {/* Two lines of label room on every card, used or not, so one long
            label never drops its own number below the row beside it. `min-w-0`
            is what lets it yield at all: a flex child defaults to
            `min-width: auto` and refuses to shrink below its longest word,
            however it is told to wrap. */}
        <p
          className={cn(
            "min-h-[2.1em] min-w-0 flex-1 text-[11px] font-medium uppercase leading-[1.15] tracking-wider text-(--foreground-muted)",
            // Below 640px the tile is on its own line above, so no label line
            // ever runs under the pinned arrow and the full width is free.
            href && "sm:pr-4",
            "sm:pt-0.5",
            // The last resort, and it does have to be here: at 320px two
            // cards leave about 106px, still short of "RECOMMENDATIONS".
            // Breaking the word is ugly; clipping it is worse.
            "[hyphens:auto] wrap-break-word",
          )}
        >
          {label}
        </p>
      </div>

      {/* leading-none keeps the number optically centred in its own row no
          matter how tall the glyphs are; tabular-nums stops the digits
          shuffling sideways when the value updates. A long figure shrinks to
          fit rather than wrapping. */}
      <p
        className={cn(
          "mt-2.5 overflow-hidden text-ellipsis whitespace-nowrap text-[20px] font-semibold leading-none tracking-tight tabular-nums sm:text-[23px]",
          VALUE_TONE[tone],
        )}
        title={typeof value === "string" ? value : undefined}
      >
        {typeof value === "number" ? <AnimatedNumber value={value} /> : value}
      </p>

      {caption && (
        <p className="mt-auto pt-2.5 text-[11px] leading-[1.45] text-(--foreground-muted) wrap-anywhere">
          {caption}
        </p>
      )}
    </>
  );

  const shell = cn(
    "group relative flex min-h-[124px] flex-col overflow-hidden rounded-xl border border-(--border) bg-(--surface) p-4 sm:p-[18px]",
    className,
  );

  if (!href) return <div className={shell}>{body}</div>;

  return (
    <Link
      href={href}
      className={cn(
        shell,
        // A linked card lifts 2px and warms its border on hover, so what is
        // clickable is obvious without a second visual language.
        "pressable transition-[border-color,box-shadow,transform] duration-150",
        "hover:-translate-y-0.5 hover:shadow-(--elev-raised)",
        HOVER_TONE[tone],
      )}
    >
      {body}
    </Link>
  );
}

/**
 * Written out rather than built from the count, because Tailwind reads class
 * names out of the source text and never sees one that is assembled at
 * runtime.
 */
const XL_TRACKS: Record<number, string> = {
  1: "xl:grid-cols-2",
  2: "xl:grid-cols-2",
  3: "xl:grid-cols-3",
  4: "xl:grid-cols-4",
  5: "xl:grid-cols-5",
  6: "xl:grid-cols-6",
};

/**
 * The standard KPI grid: two rows of five on a wide screen.
 *
 * Pass `heading` to show the group's name above the cards. A screen with more
 * than about five figures reads as a wall of numbers unless they are grouped,
 * so a page splitting its KPIs into "needs a decision" and "what you hold"
 * should label both.
 */
export function StatGrid({
  children,
  label,
  heading,
  description,
}: {
  children: React.ReactNode;
  label: string;
  heading?: string;
  description?: string;
}) {
  return (
    <section aria-label={heading ? undefined : label} aria-labelledby={heading ? `statgrid-${label.replace(/\W+/g, "-")}` : undefined}>
      {heading && (
        <div className="mb-2.5">
          <h2
            id={`statgrid-${label.replace(/\W+/g, "-")}`}
            className="text-sm font-semibold text-(--foreground)"
          >
            {heading}
          </h2>
          {description && (
            <p className="text-xs text-(--foreground-subtle)">
              {description}
            </p>
          )}
        </div>
      )}
      {/* Two up even on the narrowest phone: one card per row turned ten KPIs
          into roughly 1,500px of scrolling before the first chart.

          The widest track follows the count, so a strip of four fills its row
          instead of leaving a fifth column empty beside it. */}
      <div
        className={cn(
          "stagger-children grid grid-cols-2 gap-3 lg:grid-cols-3",
          XL_TRACKS[Children.count(children)] ?? "xl:grid-cols-5",
        )}
      >
        {children}
      </div>
    </section>
  );
}
