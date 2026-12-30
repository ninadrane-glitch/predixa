import Link from "next/link";
import { Clock } from "lucide-react";

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-(--border) pb-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-(--foreground)">
          {title}
        </h1>
        <p className="mt-1 text-sm text-(--foreground-muted)">{description}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function NotImplementedPanel({
  title,
  description,
  moduleName,
}: {
  title: string;
  description: string;
  moduleName: string;
}) {
  return (
    <div>
      <PageHeader title={title} description={description} />
      <div className="rounded-2xl border border-dashed border-(--border-strong) bg-(--surface) p-8 text-center">
        <div className="mx-auto mb-3 inline-flex h-10 w-10 items-center justify-center rounded-full bg-(--accent-secondary-soft) text-(--accent-secondary)">
          <Clock className="h-5 w-5" />
        </div>
        <span className="inline-block rounded-full border border-(--accent-secondary-border) bg-(--accent-secondary-soft) px-3 py-0.5 text-xs font-medium text-(--accent-secondary)">
          Not Yet Implemented
        </span>
        <h2 className="mt-3 text-lg font-semibold text-(--foreground)">
          {moduleName} is scheduled for an upcoming stage
        </h2>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-(--foreground-muted)">
          No fabricated inventory metrics or placeholder actions are displayed here.
          In the meantime, configure your catalog, SKUs, warehouses, and suppliers.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <Link
            href="/app/products"
            className="rounded-lg bg-(--accent-primary) px-4 py-2 text-xs font-medium text-white hover:bg-(--accent-primary-hover) transition-colors duration-150"
          >
            Manage Products
          </Link>
          <Link
            href="/app/warehouses"
            className="rounded-lg border border-(--border-strong) bg-(--surface) px-4 py-2 text-xs font-medium text-(--foreground) hover:bg-(--surface-subtle) transition-colors duration-150"
          >
            Manage Warehouses
          </Link>
          <Link
            href="/app/suppliers"
            className="rounded-lg border border-(--border-strong) bg-(--surface) px-4 py-2 text-xs font-medium text-(--foreground) hover:bg-(--surface-subtle) transition-colors duration-150"
          >
            Manage Suppliers
          </Link>
        </div>
      </div>
    </div>
  );
}
