import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { parseTabularBuffer } from "./tabular-parser.js";

describe("parseTabularBuffer", () => {
  it("parses UTF-8 CSV with BOM and preserves blank cells separately from zeros", async () => {
    const csv =
      "\uFEFFItem SKU,WH Code,On Hand Qty,In Transit Qty,Unit Cost\r\n" +
      "SERUM-30ML,BLR-01,100,,185.50\r\n" +
      "CREAM-50ML,MUM-01,0,25,\r\n";

    const parsed = await parseTabularBuffer(
      Buffer.from(csv, "utf8"),
      "stock.csv",
    );

    expect(parsed.format).toBe("csv");
    expect(parsed.headers).toEqual([
      "Item SKU",
      "WH Code",
      "On Hand Qty",
      "In Transit Qty",
      "Unit Cost",
    ]);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]?.rowNumber).toBe(2);
    expect(parsed.rows[0]?.raw["On Hand Qty"]).toBe("100");
    expect(parsed.rows[0]?.raw["In Transit Qty"]).toBe("");
    expect(parsed.rows[1]?.raw["On Hand Qty"]).toBe("0");
    expect(parsed.rows[1]?.raw["Unit Cost"]).toBe("");
  });

  it("parses multi-sheet XLSX workbooks and normalizes formula results", async () => {
    const workbook = new ExcelJS.Workbook();
    const summarySheet = workbook.addWorksheet("Summary");
    summarySheet.addRow(["Report", "Notes"]);
    summarySheet.addRow(["Overview", "Do not import"]);

    const dataSheet = workbook.addWorksheet("Inventory Data");
    dataSheet.addRow([
      "SKU Code",
      "Warehouse Code",
      "On Hand Qty",
      "Snapshot Date",
    ]);
    dataSheet.addRow([
      "SERUM-30ML",
      "BLR-01",
      { formula: "40+60", result: 100 },
      new Date(Date.UTC(2026, 11, 17)),
    ]);

    const rawBuf = Buffer.from(await workbook.xlsx.writeBuffer());
    const defaultParsed = await parseTabularBuffer(rawBuf, "inventory.xlsx");
    expect(defaultParsed.sheets).toEqual(["Summary", "Inventory Data"]);
    expect(defaultParsed.selectedSheet).toBe("Summary");

    const sheetParsed = await parseTabularBuffer(
      rawBuf,
      "inventory.xlsx",
      "Inventory Data",
    );
    expect(sheetParsed.selectedSheet).toBe("Inventory Data");
    expect(sheetParsed.rows).toHaveLength(1);
    expect(sheetParsed.rows[0]?.raw).toEqual({
      "SKU Code": "SERUM-30ML",
      "Warehouse Code": "BLR-01",
      "On Hand Qty": "100",
      "Snapshot Date": "2026-12-17",
    });
  });

  it("rejects unsupported file extensions and unknown worksheet names", async () => {
    await expect(
      parseTabularBuffer(Buffer.from("hello"), "report.pdf"),
    ).rejects.toThrow();

    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("Sheet1").addRow(["SKU Code"]);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    await expect(
      parseTabularBuffer(buf, "book.xlsx", "Missing Sheet"),
    ).rejects.toThrow(/Missing Sheet/);
  });
});
