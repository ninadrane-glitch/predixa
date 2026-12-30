import type { ImportBatchStatus } from "./enums.js";

/**
 * Saying, in plain words, what happened to an uploaded file.
 *
 * The import engine records exact counts — accepted, rejected, duplicate,
 * replaced — and row-level codes such as `UNKNOWN_SKU`. Those are correct and
 * they are what the audit log needs, but on their own they mislead: a file
 * uploaded a second time reads as "0 accepted / 14,817 rejected", which looks
 * like total failure when in fact nothing was lost and nothing was counted
 * twice.
 *
 * Everything here is deterministic text built from counts the engine already
 * produced. No number is recomputed, and no wording invents a cause the
 * engine did not record.
 */

export type ImportOutcomeTone = "GOOD" | "MIXED" | "BAD" | "RUNNING";

export interface ImportOutcomeCounts {
  status: ImportBatchStatus;
  totalRows: number;
  validRows: number;
  errorRows: number;
  warningRows: number;
  duplicateRows: number;
  /** Rows that superseded an identical row from an earlier import. */
  replacedRows?: number | null;
  unmappedSkuRows: number;
  unmappedWarehouseRows: number;
  errorMessage?: string | null;
}

export interface ImportOutcomeVerdict {
  tone: ImportOutcomeTone;
  /** One sentence that answers "did this work?". */
  headline: string;
  /** What that means for the numbers in the app. */
  detail: string;
  /** What to do next, or null when nothing is needed. */
  nextStep: string | null;
}

function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

function rows(n: number): string {
  return `${n.toLocaleString("en-IN")} ${plural(n, "row", "rows")}`;
}

/**
 * Turns an import's counts into a verdict a warehouse manager can act on.
 *
 * The order of the cases matters: "already imported" has to be recognised
 * before "nothing was accepted", because the counts look identical and only
 * the duplicate share tells them apart.
 */
export function explainImportOutcome(
  counts: ImportOutcomeCounts,
): ImportOutcomeVerdict {
  const {
    status,
    totalRows,
    validRows,
    errorRows,
    warningRows,
    duplicateRows,
    unmappedSkuRows,
    unmappedWarehouseRows,
  } = counts;
  const replacedRows = counts.replacedRows ?? 0;

  if (status === "QUEUED" || status === "PROCESSING") {
    return {
      tone: "RUNNING",
      headline: "Reading your file.",
      detail: `${rows(totalRows)} to check. This page updates on its own.`,
      nextStep: null,
    };
  }

  if (status === "PENDING_CONFIRMATION") {
    return {
      tone: "RUNNING",
      headline: "Waiting for you to confirm the columns.",
      detail:
        "Nothing has been added yet. Check the column mapping above, then confirm the import.",
      nextStep: "Confirm the import to load these rows.",
    };
  }

  if (status === "FAILED") {
    return {
      tone: "BAD",
      headline: "This file could not be imported.",
      detail:
        counts.errorMessage?.trim() ??
        "The import stopped before any row was saved. Nothing in the app changed.",
      nextStep: "Fix the problem above and upload the file again.",
    };
  }

  // A re-upload of a file already loaded. Every row matches one already held,
  // so nothing is new — which is a safe result, not a failure.
  const duplicateShare = totalRows > 0 ? duplicateRows / totalRows : 0;
  if (validRows === 0 && duplicateRows > 0 && duplicateShare >= 0.9) {
    return {
      tone: "GOOD",
      headline: "This file was already imported.",
      detail: `Every row here matches one Predixa already holds, so nothing was added and nothing was counted twice. Your existing numbers are unchanged.`,
      nextStep: null,
    };
  }

  const extras: string[] = [];
  if (replacedRows > 0) {
    extras.push(
      `${rows(replacedRows)} replaced older ${plural(replacedRows, "figure", "figures")} for the same ${plural(replacedRows, "day and SKU", "days and SKUs")} — the newer file wins, so nothing is double-counted.`,
    );
  }
  if (duplicateRows > 0 && validRows > 0) {
    extras.push(
      `${rows(duplicateRows)} appeared more than once and ${plural(duplicateRows, "was", "were")} counted once.`,
    );
  }
  if (unmappedSkuRows > 0) {
    extras.push(
      `${rows(unmappedSkuRows)} name a SKU that is not in your catalogue yet.`,
    );
  }
  if (unmappedWarehouseRows > 0) {
    extras.push(
      `${rows(unmappedWarehouseRows)} name a warehouse that is not set up yet.`,
    );
  }
  if (warningRows > 0) {
    extras.push(
      `${rows(warningRows)} came in with a warning — they were accepted, but worth a look.`,
    );
  }
  const extra = extras.length > 0 ? ` ${extras.join(" ")}` : "";

  if (validRows === 0 && errorRows > 0) {
    return {
      tone: "BAD",
      headline: "No rows were accepted from this file.",
      detail: `All ${rows(totalRows)} were rejected, so nothing in the app changed.${extra} The reasons are listed below.`,
      nextStep:
        "Check the reasons below, fix them in the spreadsheet, and upload it again.",
    };
  }

  if (validRows === 0 && totalRows === 0) {
    return {
      tone: "BAD",
      headline: "This file had no data rows.",
      detail:
        "Predixa found column headings but no rows underneath them. If the data is on another sheet, pick that sheet and upload again.",
      nextStep: "Check the sheet and the header row, then upload again.",
    };
  }

  if (errorRows > 0) {
    return {
      tone: "MIXED",
      headline: `${rows(validRows)} loaded. ${rows(errorRows)} did not.`,
      detail: `The accepted rows are already counted in your stock and demand figures.${extra} The rejected rows are listed below with the reason for each.`,
      nextStep:
        "Fix the rejected rows and upload just those, or ignore them if they do not matter.",
    };
  }

  return {
    tone: "GOOD",
    headline: `${rows(validRows)} loaded.`,
    detail: `Every row was accepted and is now counted in your stock and demand figures.${extra}`,
    nextStep: null,
  };
}

export interface ImportIssueExplanation {
  /** A short label for the group, e.g. "SKU not in your catalogue". */
  title: string;
  /** What the engine actually found. */
  meaning: string;
  /** What to change so it stops happening. */
  fix: string;
}

/**
 * Plain-English readings of every row-level code the import engine emits.
 *
 * Keep this in step with the `pushError` / `pushWarning` calls in
 * `import-runner.ts`; an unlisted code falls back to a generic reading rather
 * than disappearing.
 */
export const IMPORT_ISSUE_EXPLANATIONS: Readonly<
  Record<string, ImportIssueExplanation>
> = {
  MISSING_REQUIRED_FIELD: {
    title: "A required column was empty",
    meaning:
      "A column the import needs was blank in these rows, so the row could not be placed.",
    fix: "Fill the blank cells in your spreadsheet, or map the right column if the value is under a different heading.",
  },
  INVALID_NUMBER: {
    title: "A number could not be read",
    meaning:
      "A quantity or amount was not a plain number — usually a currency symbol, a comma, a dash, or text such as 'NA'.",
    fix: "Make the cell a plain number (1250, not ₹1,250 or 1,250.00/-). Leave it empty if you do not have the value; empty is not the same as zero.",
  },
  INVALID_DATE: {
    title: "A date could not be read",
    meaning:
      "The date was in a format Predixa could not recognise, or the cell held text instead of a date.",
    fix: "Use a real date cell, or write it as DD-MM-YYYY or YYYY-MM-DD.",
  },
  UNKNOWN_SKU: {
    title: "SKU not in your catalogue",
    meaning:
      "The SKU code in these rows does not match any SKU set up in Predixa, so the row has nothing to attach to.",
    fix: "Upload your SKU master first, or correct the SKU code in the file so it matches exactly.",
  },
  UNKNOWN_WAREHOUSE: {
    title: "Warehouse not set up",
    meaning:
      "The warehouse code in these rows does not match any warehouse in Predixa.",
    fix: "Add the warehouse in Warehouses, or correct the code in the file.",
  },
  UNKNOWN_SUPPLIER: {
    title: "Supplier not set up",
    meaning:
      "The supplier code in these rows does not match any supplier in Predixa.",
    fix: "Upload your supplier master first, or correct the supplier code in the file.",
  },
  UNKNOWN_PO: {
    title: "Purchase order not found",
    meaning:
      "The PO number on these receipt rows does not match any purchase order in Predixa.",
    fix: "Import the purchase order before its goods receipt, or correct the PO number.",
  },
  SKU_NOT_ON_PO: {
    title: "SKU is not on that purchase order",
    meaning:
      "These receipt rows record a SKU the purchase order never ordered, which would make received quantity exceed what was ordered.",
    fix: "Check the PO number, or add the line to the purchase order first.",
  },
  DUPLICATE_ROW_IN_FILE: {
    title: "The same record twice in one file",
    meaning:
      "Two rows in this file describe the same record. It was counted once, not twice.",
    fix: "Nothing to do unless the second row was meant to be a different record — then give it its own code.",
  },
  DUPLICATE_SALES_ROW: {
    title: "The same order line twice in one file",
    meaning:
      "Two rows share a date, SKU, channel and warehouse, so they look like the same sale. Only the first was counted.",
    fix: "If this file has one row per order line, map the order code column — that tells the lines apart and keeps them all.",
  },
  EMPTY_STOCK_BUCKETS: {
    title: "No stock quantity on the row",
    meaning:
      "The row named a SKU and a warehouse but gave no quantity in any stock column, so there is nothing to record.",
    fix: "Map the on-hand or available quantity column, or remove the empty rows.",
  },
  INVALID_PO_STATUS: {
    title: "Purchase order status not recognised",
    meaning:
      "The status on these rows is not one Predixa tracks (Unconfirmed, Confirmed, Partially received, Fully received, Cancelled).",
    fix: "Use one of those five words, or leave the column unmapped to default to Unconfirmed.",
  },
  SAME_WAREHOUSE_TRANSFER: {
    title: "Transfer from and to the same warehouse",
    meaning:
      "These transfer rows have the same source and destination, which moves no stock.",
    fix: "Correct one of the two warehouse codes.",
  },
  TOTAL_ROW_SKIPPED: {
    title: "A totals row was skipped",
    meaning:
      "A row that looked like a spreadsheet subtotal or grand total was left out, so totals are not counted as stock or sales.",
    fix: "Nothing to do. This is intended.",
  },
  CANCELLED_ORDER_SKIPPED: {
    title: "Cancelled order lines were skipped",
    meaning:
      "These lines were marked cancelled in your file, so they were not counted as demand.",
    fix: "Nothing to do. Cancelled orders should not drive a forecast.",
  },
  SALES_ROW_REPLACED: {
    title: "An earlier figure was replaced",
    meaning:
      "This order line was already imported. The newer file's version replaces it, so it is not double-counted.",
    fix: "Nothing to do. This is what 'newest file wins' means.",
  },
  MISSING_PRODUCT_COST: {
    title: "No cost price given",
    meaning:
      "The SKU was accepted but has no cost, so margin and inventory value cannot be worked out for it.",
    fix: "Add a cost column to the SKU file, or upload a product cost file.",
  },
  UNRECOGNIZED_DISPOSITION: {
    title: "Stock condition not recognised",
    meaning:
      "The condition on these rows (sellable, damaged, expired and so on) was not a word Predixa knows, so it was treated as unknown.",
    fix: "Use Sellable or Unsellable, or leave the column unmapped.",
  },
  SUPPLIER_SKU_UNMAPPED: {
    title: "Supplier's own SKU code not linked",
    meaning:
      "The supplier's code for this SKU is not linked to your SKU, so it was matched on your code alone.",
    fix: "Nothing to do unless the match looks wrong.",
  },
};

const GENERIC_ISSUE: ImportIssueExplanation = {
  title: "Row could not be used",
  meaning:
    "Predixa recorded a problem with these rows but has no plain-English reading for this code yet.",
  fix: "Open the row log below to see the exact message for each row.",
};

/** Never throws: an unknown code gets a generic reading, never silence. */
export function explainImportIssue(code: string): ImportIssueExplanation {
  return IMPORT_ISSUE_EXPLANATIONS[code] ?? GENERIC_ISSUE;
}

/** One row-level code, how often it occurred, and what to do about it. */
export interface ImportIssueGroup extends ImportIssueExplanation {
  code: string;
  severity: "ERROR" | "WARNING";
  /** The column it concerns, when the engine recorded one. */
  field: string | null;
  rowCount: number;
  /** One real message from the log, so the reading can be checked. */
  sampleMessage: string | null;
}

/** What `GET /imports/:id/explain` returns. */
export interface ImportExplanation {
  verdict: ImportOutcomeVerdict;
  /** Grouped by code, biggest group first. */
  reasons: ImportIssueGroup[];
}
