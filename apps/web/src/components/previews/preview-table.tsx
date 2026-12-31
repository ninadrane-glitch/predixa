import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * How a column is presented once the table becomes a list on small screens:
 *
 * - `eyebrow`: small line above the title (e.g. a priority score)
 * - `title`:   identifies the row
 * - `status`:  pill beside the title
 * - `lead`:    the decision itself, full width
 * - `field`:   label/value pair
 */
type ColumnRole = "eyebrow" | "title" | "status" | "lead" | "field";

export type PreviewColumn = {
  key: string;
  label: string;
  role: ColumnRole;
  className?: string;
};

export type PreviewRow = { id: string; cells: Record<string, ReactNode> };

/**
 * A table from `md` up, and a stacked list below it. A four-to-eight column
 * table cannot be read at phone width: it either clips or wraps every cell to
 * one word per line. Both views render from the same rows so they cannot drift.
 */
export function PreviewTable({
  columns,
  rows,
}: Readonly<{ columns: PreviewColumn[]; rows: PreviewRow[] }>) {
  const byRole = (role: ColumnRole) => columns.filter((c) => c.role === role);
  const fields = byRole("field");

  return (
    <div className="overflow-hidden rounded-lg border border-(--border)">
      <ul className="divide-y divide-(--border) bg-(--surface) md:hidden">
        {rows.map((row) => (
          <li key={row.id} className="space-y-2.5 p-3.5 text-[13px]">
            <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
              <div className="min-w-0">
                {byRole("eyebrow").map((c) => (
                  <div key={c.key} className={cn("mb-0.5 text-xs", c.className)}>
                    {row.cells[c.key]}
                  </div>
                ))}
                {byRole("title").map((c) => (
                  <div key={c.key} className={c.className}>
                    {row.cells[c.key]}
                  </div>
                ))}
              </div>
              {byRole("status").map((c) => (
                <div key={c.key}>{row.cells[c.key]}</div>
              ))}
            </div>

            {byRole("lead").map((c) => (
              <div key={c.key} className={cn("leading-snug", c.className)}>
                {row.cells[c.key]}
              </div>
            ))}

            {fields.length > 0 && (
              <dl
                className={cn(
                  "grid gap-x-4 gap-y-1.5",
                  fields.length > 2 && "grid-cols-2",
                )}
              >
                {fields.map((c) => (
                  <div
                    key={c.key}
                    className={cn(
                      "flex flex-wrap items-baseline justify-between gap-x-2",
                      fields.length > 2 && "last:odd:col-span-2",
                    )}
                  >
                    <dt className="text-xs text-(--foreground-subtle)">{c.label}</dt>
                    <dd className={c.className}>{row.cells[c.key]}</dd>
                  </div>
                ))}
              </dl>
            )}
          </li>
        ))}
      </ul>

      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] uppercase tracking-wide text-(--foreground-subtle)">
            <tr>
              {columns.map((c) => (
                <th key={c.key} className="px-3 py-2.5 font-medium">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-(--border) bg-(--surface)">
            {rows.map((row) => (
              <tr key={row.id}>
                {columns.map((c) => (
                  <td key={c.key} className={cn("px-3 py-2.5", c.className)}>
                    {row.cells[c.key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Row identity: a name with its location or context underneath. */
export function RowTitle({
  name,
  detail,
}: Readonly<{ name: string; detail?: ReactNode }>) {
  return (
    <>
      <p className="font-medium text-(--foreground)">{name}</p>
      {detail && <p className="text-xs text-(--foreground-subtle)">{detail}</p>}
    </>
  );
}
