import type { DatasetType } from "./enums.js";
import { DATASET_SPECS, normalizeHeaderName, suggestColumnMappings } from "./import-specs.js";

/**
 * Picking the data sheet and the header row out of a real-world workbook.
 *
 * Exported reports are written for people, not parsers. An "Amazon Sales
 * Report" workbook opens on a formatted summary sheet with a title banner in
 * row 1 and the actual order lines on a later sheet called "Data". Reading
 * sheet 1 row 1 gives a single column holding the report's title, nothing maps,
 * and the upload looks broken even though the file is fine.
 *
 * So instead of trusting position, score every sheet on how much it looks like
 * a table of this dataset, and say why the winner won.
 */

/** A candidate header row inside a sheet, with the rows that follow it. */
export interface SheetCandidate {
  /** Worksheet name. */
  name: string;
  /**
   * The sheet's leading cells as a grid of trimmed strings, row-major,
   * including any banner rows. Only the first `HEADER_SCAN_ROWS` are needed.
   */
  grid: readonly (readonly string[])[];
  /** Total non-empty rows in the sheet, banner rows included. */
  totalRows: number;
}

export interface SheetChoice {
  /** Worksheet to read. */
  sheetName: string;
  /** 1-based row holding the column headers. */
  headerRowNumber: number;
  /** The headers found on that row. */
  headers: string[];
  /** Score the winner earned; higher is a better table. */
  score: number;
  /** Plain-language account of why this sheet and row were chosen. */
  reason: string;
}

/** How many leading rows of a sheet are examined for a header row. */
export const HEADER_SCAN_ROWS = 15;

/** A header cell longer than this reads as prose or a title, not a column name. */
const MAX_HEADER_CELL_LENGTH = 60;

function nonEmpty(cells: readonly string[]): string[] {
  return cells.map((c) => c.trim()).filter((c) => c !== "");
}

/**
 * How strongly one row reads as a header row for `datasetType`.
 *
 * Returns null when the row cannot be a header row at all.
 */
export function scoreHeaderRow(
  row: readonly string[],
  followingRow: readonly string[] | undefined,
  datasetType: DatasetType,
): { score: number; mappedRequired: number; mappedTotal: number } | null {
  const filled = nonEmpty(row);
  if (filled.length < 2) {
    // A single-cell row is a title banner, never a table header.
    return null;
  }

  const distinct = new Set(filled.map((c) => normalizeHeaderName(c)));
  if (distinct.size < 2) {
    return null;
  }

  // A row whose cells are long sentences is a note, not a header.
  const longCells = filled.filter((c) => c.length > MAX_HEADER_CELL_LENGTH).length;
  if (longCells > 0) {
    return null;
  }

  const spec = DATASET_SPECS[datasetType];
  const requiredKeys = new Set(spec.fields.filter((f) => f.required).map((f) => f.key));

  const { suggestions } = suggestColumnMappings(datasetType, filled, []);
  let mappedRequired = 0;
  let mappedTotal = 0;
  for (const s of suggestions) {
    if (s.targetField && s.confidence === "HIGH") {
      mappedTotal += 1;
      if (requiredKeys.has(s.targetField)) {
        mappedRequired += 1;
      }
    }
  }

  // A real header row is followed by a row of comparable width.
  const followingFilled = followingRow ? nonEmpty(followingRow).length : 0;
  const widthAgreement =
    followingFilled === 0 ? 0 : Math.min(followingFilled, filled.length) / filled.length;

  const score =
    mappedRequired * 100 + // covering the required fields matters most
    mappedTotal * 10 +
    distinct.size * 2 +
    widthAgreement * 20;

  return { score, mappedRequired, mappedTotal };
}

/**
 * Chooses the sheet and header row that best hold a table of `datasetType`.
 *
 * Returns null when no sheet has anything that reads as a header row, so the
 * caller can fall back and report honestly rather than guess.
 */
export function pickDataSheet(
  candidates: readonly SheetCandidate[],
  datasetType: DatasetType,
): SheetChoice | null {
  let best: (SheetChoice & { mappedRequired: number; mappedTotal: number }) | null = null;

  for (const candidate of candidates) {
    const limit = Math.min(candidate.grid.length, HEADER_SCAN_ROWS);
    for (let i = 0; i < limit; i += 1) {
      const row = candidate.grid[i];
      if (!row) continue;
      const scored = scoreHeaderRow(row, candidate.grid[i + 1], datasetType);
      if (!scored) continue;

      // Rows below the header row are the sheet's payload; a sheet with more
      // of them is the data sheet rather than a small summary table.
      const dataRows = Math.max(0, candidate.totalRows - (i + 1));
      const score = scored.score + Math.min(Math.log10(dataRows + 1) * 15, 45);

      if (!best || score > best.score) {
        best = {
          sheetName: candidate.name,
          headerRowNumber: i + 1,
          headers: nonEmpty(row),
          score,
          reason: "",
          mappedRequired: scored.mappedRequired,
          mappedTotal: scored.mappedTotal,
        };
      }
    }
  }

  if (!best) {
    return null;
  }

  const multiSheet = candidates.length > 1;
  const parts: string[] = [];
  if (multiSheet) {
    parts.push(`Read the "${best.sheetName}" sheet`);
  } else {
    parts.push(`Read "${best.sheetName}"`);
  }
  if (best.headerRowNumber > 1) {
    parts.push(`with column names on row ${String(best.headerRowNumber)}`);
  }
  parts.push(
    `because it has ${String(best.mappedTotal)} recognised column${best.mappedTotal === 1 ? "" : "s"}`,
  );

  return {
    sheetName: best.sheetName,
    headerRowNumber: best.headerRowNumber,
    headers: best.headers,
    score: best.score,
    reason: `${parts.join(" ")}.`,
  };
}
