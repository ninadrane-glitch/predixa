"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Collapsible filter bar.
 *
 * The dashboard's seven filter controls stack on a phone and filled the whole
 * first screen, so no KPI was visible until the user scrolled past every
 * control — the page led with its settings instead of its answers. Below `sm`
 * the controls now collapse behind a toggle that reports how many filters are
 * active, so the numbers come first and the controls stay one tap away. From
 * `sm` up the bar is always open and the toggle is not rendered, so desktop
 * behaviour is unchanged.
 */
export function FilterPanel({
  activeCount,
  label = "Filters",
  children,
}: {
  /** How many filters currently hold a non-default value. */
  activeCount: number;
  label?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <section
      aria-label="Filters"
      className="rounded-xl border border-(--border) bg-(--surface) p-3 sm:p-4"
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full items-center justify-between gap-2 rounded-lg px-1 py-2 text-left text-sm font-medium text-(--foreground-muted) transition-colors hover:bg-(--surface-subtle) sm:hidden"
      >
        <span className="inline-flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-(--foreground-subtle)" />
          {label}
          {activeCount > 0 && (
            <span className="rounded-full bg-(--accent-primary-soft) px-2 py-0.5 text-[11px] font-semibold text-(--accent-primary-hover)">
              {activeCount} active
            </span>
          )}
        </span>
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-(--foreground-subtle) transition-transform duration-200 ease-(--ease-out)",
            open && "rotate-180",
          )}
        />
      </button>

      <div
        id={panelId}
        className={cn(
          // Every cell is a bottom-aligned column, so a label that wraps to two
          // lines (e.g. "Recommendation Status" in a narrow column) no longer
          // pushes its own control below the row of controls beside it.
          "grid items-end gap-x-3 gap-y-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8",
          "*:flex *:min-w-0 *:flex-col *:justify-end",
          open ? "mt-3 sm:mt-0" : "hidden sm:grid",
        )}
      >
        {children}
      </div>
    </section>
  );
}
