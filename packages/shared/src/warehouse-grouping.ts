/**
 * Warehouse grouping for the Stock Matrix.
 *
 * The raw warehouse list is unreadable as columns: 36 of them, where several
 * are the same physical location under two codes (GURGAON_MSK and
 * GURGAON_MSK_B2B), and 19 are Amazon fulfilment centres that a brand cannot
 * send stock to one by one anyway.
 *
 * So the matrix groups them:
 *   - every Amazon FC collapses into one column, "AMZ";
 *   - the brand's own and 3PL warehouses group by location, so Gurgaon is one
 *     column that opens into GURGAON_MSK and GURGAON_MSK_B2B.
 *
 * Nothing is summed twice: each warehouse belongs to exactly one group, and a
 * group's total is the sum of its members. The split is derived from the
 * warehouse name, which is the only channel signal the imported files carry;
 * `basis` records which rule fired so the UI can show it and a human can
 * correct it.
 */

export type WarehouseChannel = "AMAZON" | "OWN";

export interface WarehouseGroupingInput {
  id: string;
  code: string;
  name: string;
  city?: string | null;
}

export interface WarehouseGroupMember {
  id: string;
  code: string;
  name: string;
  /** What distinguishes this member inside its group: "MSK", "MSK B2B", "Maersk". */
  memberLabel: string;
}

export interface WarehouseGroup {
  key: string;
  label: string;
  channel: WarehouseChannel;
  members: WarehouseGroupMember[];
  basis: string;
}

/**
 * Operator and channel words: the 3PL running the site and the order stream it
 * serves, neither of which is the location. Deliberately a short, known list —
 * stripping generic words like "FC" or "Hub" would mangle a name such as
 * "Mumbai West FC", which is the warehouse's actual name and not a suffix.
 */
const OPERATOR_TOKENS = new Set([
  "MSK",
  "PRM",
  "PRMRETAIL",
  "HOLISOL",
  "MAERSK",
  "B2B",
  "B2C",
]);

/** Written as the operator writes them, for the member label. */
const OPERATOR_DISPLAY: Record<string, string> = {
  MSK: "MSK",
  PRM: "PRM",
  PRMRETAIL: "PRM Retail",
  HOLISOL: "Holisol",
  MAERSK: "Maersk",
  B2B: "B2B",
  B2C: "B2C",
};

export function isAmazonWarehouse(w: { name: string }): boolean {
  return /\bamazon\b/i.test(w.name);
}

function tokenize(text: string): string[] {
  return text
    .split(/[^A-Za-z0-9]+/)
    .filter((t) => t.length > 0)
    .map((t) => t.toUpperCase());
}

function titleCase(token: string): string {
  return token.charAt(0) + token.slice(1).toLowerCase();
}

/**
 * The location a warehouse sits in, as an uppercase key. Falls back to the
 * city, then to the whole name, so a warehouse is never dropped or merged by
 * accident.
 */
export function locationKeyOf(w: WarehouseGroupingInput): {
  key: string;
  label: string;
  basis: string;
} {
  const tokens = tokenize(w.name);
  const location = tokens.filter((t) => !OPERATOR_TOKENS.has(t) && !/^\d+$/.test(t));
  if (location.length > 0) {
    // Nothing was stripped, so the name is already just the location: keep it
    // exactly as written rather than re-casing someone's own label.
    if (location.length === tokens.length) {
      return {
        key: location.join("_"),
        label: w.name,
        basis: "the warehouse name, which carries no operator suffix",
      };
    }
    return {
      key: location.join("_"),
      label: location.map(titleCase).join(" "),
      basis: "the location in the warehouse name, with the operator suffix dropped",
    };
  }
  if (w.city && w.city.trim().length > 0) {
    const city = tokenize(w.city);
    return {
      key: city.join("_"),
      label: city.map(titleCase).join(" "),
      basis: "the warehouse city, because its name is only an operator code",
    };
  }
  return { key: w.code.toUpperCase(), label: w.name, basis: "the warehouse code; no location found" };
}

function memberLabelOf(w: WarehouseGroupingInput, locationKey: string): string {
  const locationTokens = new Set(locationKey.split("_"));
  const operators = tokenize(w.name)
    .filter((t) => !locationTokens.has(t))
    .map((t) => OPERATOR_DISPLAY[t] ?? titleCase(t));
  return operators.length > 0 ? operators.join(" ") : w.code;
}

export function groupWarehouses(
  warehouses: readonly WarehouseGroupingInput[],
): WarehouseGroup[] {
  const amazon: WarehouseGroupMember[] = [];
  const own = new Map<string, WarehouseGroup>();

  for (const w of warehouses) {
    if (isAmazonWarehouse(w)) {
      amazon.push({ id: w.id, code: w.code, name: w.name, memberLabel: w.code });
      continue;
    }
    const { key, label, basis } = locationKeyOf(w);
    const group = own.get(key) ?? {
      key: `OWN:${key}`,
      label,
      channel: "OWN" as const,
      members: [],
      basis,
    };
    group.members.push({
      id: w.id,
      code: w.code,
      name: w.name,
      memberLabel: memberLabelOf(w, key),
    });
    own.set(key, group);
  }

  // Two warehouses in one group can share an operator ("Holisol-Kolkata" and
  // "Kolkata_Holisol"). An ambiguous sub-label is worse than a code, so the
  // code is appended wherever a label is not unique within its group.
  for (const group of own.values()) {
    const seen = new Map<string, number>();
    for (const m of group.members) seen.set(m.memberLabel, (seen.get(m.memberLabel) ?? 0) + 1);
    for (const m of group.members) {
      if ((seen.get(m.memberLabel) ?? 0) > 1) m.memberLabel = `${m.memberLabel} (${m.code})`;
    }
    group.members.sort((a, b) => a.memberLabel.localeCompare(b.memberLabel));
  }

  const groups = [...own.values()].sort((a, b) => a.label.localeCompare(b.label));
  if (amazon.length > 0) {
    groups.push({
      key: "AMAZON",
      label: "AMZ",
      channel: "AMAZON",
      members: amazon.sort((a, b) => a.code.localeCompare(b.code)),
      basis: "the warehouse name says Amazon",
    });
  }
  return groups;
}

/** Group key for one warehouse id, for rolling quantities up. */
export function groupKeyByWarehouseId(groups: readonly WarehouseGroup[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const g of groups) {
    for (const m of g.members) map.set(m.id, g.key);
  }
  return map;
}
