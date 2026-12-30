/**
 * Full-snapshot supersession.
 *
 * A FULL_SNAPSHOT report is the complete stock picture for its source, for the
 * scope it covers. So when a source sends a newer full report, every row from
 * that source's older reports in the same scope is retired, including rows
 * for SKUs or warehouses the new report no longer lists. Without this, a
 * product dropped from today's file would keep yesterday's quantity forever.
 *
 * Scope:
 * - a report with no warehouse (one file covering the whole network) covers
 *   every warehouse, so it supersedes all older reports of that source;
 * - a report tied to one warehouse supersedes older reports of that source
 *   for that warehouse only, leaving other warehouses alone.
 *
 * Different sources never supersede each other: combining sources is the job
 * of SourceOwnershipRule priority, not of upload order. MOVEMENT_DELTA reports
 * are additive by definition and must never be passed through this filter.
 */

export interface SnapshotScope {
  id: string;
  sourceSystemId: string | null;
  /** null when one report covers every warehouse. */
  warehouseId: string | null;
  snapshotAt: Date;
}

export type SupersededCheck = (
  snapshotId: string,
  itemWarehouseId: string,
) => boolean;

/**
 * Returns a check that is true when the row from `snapshotId` at
 * `itemWarehouseId` has been replaced by a newer full report from the same
 * source. Snapshots with the same timestamp never supersede each other.
 */
export function buildSupersededCheck(
  snapshots: readonly SnapshotScope[],
): SupersededCheck {
  const byId = new Map<string, SnapshotScope>();
  /** sourceId -> newest network-wide report time */
  const latestWhole = new Map<string, number>();
  /** `${sourceId}:${warehouseId}` -> newest single-warehouse report time */
  const latestScoped = new Map<string, number>();

  for (const s of snapshots) {
    byId.set(s.id, s);
    if (!s.sourceSystemId) continue;
    const t = s.snapshotAt.getTime();
    if (s.warehouseId === null) {
      if (t > (latestWhole.get(s.sourceSystemId) ?? -Infinity)) {
        latestWhole.set(s.sourceSystemId, t);
      }
    } else {
      const key = `${s.sourceSystemId}:${s.warehouseId}`;
      if (t > (latestScoped.get(key) ?? -Infinity)) {
        latestScoped.set(key, t);
      }
    }
  }

  return (snapshotId, itemWarehouseId) => {
    const s = byId.get(snapshotId);
    // Unknown snapshots and rows without a source are never retired: there is
    // nothing to compare them with, and dropping data silently is worse.
    if (!s || !s.sourceSystemId) return false;
    const t = s.snapshotAt.getTime();
    const newestCovering = Math.max(
      latestWhole.get(s.sourceSystemId) ?? -Infinity,
      latestScoped.get(`${s.sourceSystemId}:${itemWarehouseId}`) ?? -Infinity,
    );
    return t < newestCovering;
  };
}
