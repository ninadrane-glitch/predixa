import {
  HEADER_SCAN_ROWS,
  MAX_UPLOAD_COLUMNS,
  MAX_UPLOAD_ROWS,
  pickDataSheet,
  type DatasetType,
  type SheetCandidate,
} from "@aii/shared";
import { parse as parseCsv } from "csv-parse/sync";
import ExcelJS from "exceljs";

export interface ParsedTabularRow {
  rowNumber: number;
  raw: Record<string, string>;
}

export interface ParsedTabularDataset {
  format: "csv" | "xlsx";
  sheets: string[];
  selectedSheet: string | null;
  /** 1-based row the column names were read from. */
  headerRowNumber: number;
  /** Set when the sheet or header row was chosen rather than assumed. */
  sheetChoiceReason: string | null;
  headers: string[];
  rows: ParsedTabularRow[];
}

function normalizeCellValue(val: unknown): string {
  if (val === null || val === undefined) {
    return "";
  }
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    if ("result" in obj && obj.result !== undefined) {
      return normalizeCellValue(obj.result);
    }
    if ("richText" in obj && Array.isArray(obj.richText)) {
      return obj.richText
        .map((part) =>
          typeof part === "object" && part !== null && "text" in part
            ? String((part as { text: unknown }).text ?? "")
            : "",
        )
        .join("")
        .trim();
    }
    if ("text" in obj && typeof obj.text === "string") {
      return obj.text.trim();
    }
  }
  return String(val).trim();
}

function makeUniqueHeaders(rawHeaders: string[]): string[] {
  const seen = new Map<string, number>();
  return rawHeaders.map((raw, index) => {
    const base = raw.trim() || `Column_${String(index + 1)}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base} (${String(count + 1)})`;
  });
}

export async function parseTabularBuffer(
  buffer: Buffer,
  fileName: string,
  requestedSheetName?: string,
  datasetType?: DatasetType,
): Promise<ParsedTabularDataset> {
  const lower = fileName.toLowerCase();

  if (lower.endsWith(".csv")) {
    const text = buffer.toString("utf8").replace(/^\uFEFF/, "");
    const records = parseCsv(text, {
      columns: false,
      relax_column_count: true,
      skip_empty_lines: true,
      trim: true,
    }) as string[][];

    if (records.length === 0) {
      throw new Error("CSV file contains no header or data rows.");
    }
    if (records.length - 1 > MAX_UPLOAD_ROWS) {
      throw new Error(
        `CSV file exceeds maximum allowed data rows (${String(MAX_UPLOAD_ROWS)}). Split into smaller batches or increase limit.`,
      );
    }
    if ((records[0]?.length ?? 0) > MAX_UPLOAD_COLUMNS) {
      throw new Error(
        `CSV file exceeds maximum allowed columns (${String(MAX_UPLOAD_COLUMNS)}).`,
      );
    }

    const headers = makeUniqueHeaders(records[0] ?? []);
    const rows: ParsedTabularRow[] = [];

    for (let i = 1; i < records.length; i++) {
      const cells = records[i] ?? [];
      const raw: Record<string, string> = {};
      let hasAnyValue = false;
      for (let c = 0; c < headers.length; c++) {
        const header = headers[c]!;
        const value = (cells[c] ?? "").trim();
        if (value !== "") hasAnyValue = true;
        raw[header] = value;
      }
      if (hasAnyValue) {
        rows.push({ rowNumber: i + 1, raw });
      }
    }

    return {
      format: "csv",
      sheets: [],
      selectedSheet: null,
      headerRowNumber: 1,
      sheetChoiceReason: null,
      headers,
      rows,
    };
  }

  if (lower.endsWith(".xlsx")) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);

    const sheets = workbook.worksheets.map((ws) => ws.name);
    if (sheets.length === 0) {
      throw new Error("Excel workbook contains no worksheets.");
    }

    if (requestedSheetName && !sheets.includes(requestedSheetName)) {
      throw new Error(
        `Worksheet "${requestedSheetName}" was not found in workbook. Available sheets: ${sheets.join(", ")}.`,
      );
    }

    // Exported reports open on a formatted summary sheet and put the order
    // lines on a later one, often under a title banner. Score the sheets
    // instead of assuming the first sheet and the first row hold the table.
    let selectedSheet = requestedSheetName ?? sheets[0]!;
    let headerRowNumber = 1;
    let sheetChoiceReason: string | null = null;

    if (datasetType) {
      const scanSheets = requestedSheetName ? [requestedSheetName] : sheets;
      const candidates: SheetCandidate[] = [];
      for (const name of scanSheets) {
        const ws = workbook.getWorksheet(name);
        if (!ws) continue;
        const grid: string[][] = [];
        const width = Math.min(ws.columnCount, MAX_UPLOAD_COLUMNS);
        for (let r = 1; r <= Math.min(ws.rowCount, HEADER_SCAN_ROWS + 1); r += 1) {
          const row = ws.getRow(r);
          const cells: string[] = [];
          for (let c = 1; c <= width; c += 1) {
            cells.push(normalizeCellValue(row.getCell(c).value));
          }
          grid.push(cells);
        }
        candidates.push({ name, grid, totalRows: ws.rowCount });
      }

      const choice = pickDataSheet(candidates, datasetType);
      if (choice) {
        selectedSheet = choice.sheetName;
        headerRowNumber = choice.headerRowNumber;
        // Only worth explaining when it differs from the naive assumption.
        if (choice.sheetName !== sheets[0] || choice.headerRowNumber !== 1) {
          sheetChoiceReason = choice.reason;
        }
      }
    }

    const worksheet = workbook.getWorksheet(selectedSheet);
    if (!worksheet) {
      throw new Error(`Worksheet "${selectedSheet}" could not be read.`);
    }

    const headerRow = worksheet.getRow(headerRowNumber);
    const rawHeaders: string[] = [];
    const maxCols = Math.max(headerRow.cellCount, worksheet.columnCount);
    if (maxCols > MAX_UPLOAD_COLUMNS) {
      throw new Error(
        `Excel worksheet "${selectedSheet}" exceeds maximum allowed columns (${String(MAX_UPLOAD_COLUMNS)}).`,
      );
    }
    for (let c = 1; c <= maxCols; c++) {
      rawHeaders.push(normalizeCellValue(headerRow.getCell(c).value));
    }
    while (rawHeaders.length > 0 && rawHeaders[rawHeaders.length - 1] === "") {
      rawHeaders.pop();
    }

    if (rawHeaders.length === 0) {
      throw new Error(
        `Worksheet "${selectedSheet}" has an empty header row at row ${String(headerRowNumber)}.`,
      );
    }

    const headers = makeUniqueHeaders(rawHeaders);
    const rows: ParsedTabularRow[] = [];

    worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      // Everything above and including the header row is banner, not data.
      if (rowNumber <= headerRowNumber) return;
      if (rows.length >= MAX_UPLOAD_ROWS) {
        throw new Error(
          `Excel worksheet "${selectedSheet}" exceeds maximum allowed data rows (${String(MAX_UPLOAD_ROWS)}).`,
        );
      }
      const raw: Record<string, string> = {};
      let hasAnyValue = false;
      for (let c = 0; c < headers.length; c++) {
        const header = headers[c]!;
        const value = normalizeCellValue(row.getCell(c + 1).value);
        if (value !== "") hasAnyValue = true;
        raw[header] = value;
      }
      if (hasAnyValue) {
        rows.push({ rowNumber, raw });
      }
    });

    return {
      format: "xlsx",
      sheets,
      selectedSheet,
      headerRowNumber,
      sheetChoiceReason,
      headers,
      rows,
    };
  }

  throw new Error("Unsupported file format. Only .xlsx and .csv are allowed.");
}
