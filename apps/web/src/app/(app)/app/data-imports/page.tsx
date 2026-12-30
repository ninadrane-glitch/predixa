import type { DatasetType } from "@aii/shared";
import { DataImportsClient } from "./data-imports-client";

/**
 * Resolves the ?tab= deep link on the server so the client component can take
 * the starting report type as a plain prop. Reading it here instead of from
 * `window` in an effect keeps the client component free of a mount-time state
 * write, which React Compiler cannot optimise around.
 */
const TAB_TO_DATASET_TYPE: Record<string, DatasetType> = {
  stock: "INVENTORY_SNAPSHOT",
  sales: "SALES_HISTORY",
  masters: "SKUS",
  inbound: "PURCHASE_ORDERS",
};

export default async function DataImportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const requested = params.tab;
  const tab = Array.isArray(requested) ? requested[0] : requested;

  return (
    <DataImportsClient
      initialDatasetType={
        (tab ? TAB_TO_DATASET_TYPE[tab] : undefined) ?? "INVENTORY_SNAPSHOT"
      }
    />
  );
}
