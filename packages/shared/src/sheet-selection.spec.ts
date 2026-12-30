import { describe, expect, it } from "vitest";
import {
  pickDataSheet,
  scoreHeaderRow,
  type SheetCandidate,
} from "./sheet-selection.js";

/** The real sheet shape of the user's "Amazon Sales Report" workbook. */
const AMAZON_DATA_HEADERS = [
  "Order Code",
  "Order Date",
  "Last Updated Date",
  "Order Status",
  "Marketplace",
  "Vendor Name",
  "Category",
  "Product Type",
  "Parent SKU",
  "Child SKU",
  "Product (Parent Shortname)",
  "Shipping City",
  "Shipping State",
  "Pincode",
  "Qty",
  "MRP Value",
  "Net Sales",
  "Month Key",
  "Month",
  "Week",
];

const AMAZON_DATA_ROW = [
  "406-8198935-6737940",
  "2026-07-01",
  "17-08-2026 17:51",
  "Shipped",
  "AMAZON",
  "Neha Enterprise",
  "DIAPER",
  "Product",
  "HPCA38042",
  "HPCA44892",
  "Medisuperdry Small Pack of 1",
  "Vijayawada",
  "TELANGANA",
  "507002",
  "1",
  "600",
  "485",
  "2026-07",
  "Jul 2026",
  "Outside listed weeks",
];

function amazonWorkbook(): SheetCandidate[] {
  return [
    {
      name: "Monthly Report",
      grid: [
        ["AMAZON SALES REPORT MONTH WISE"],
        [""],
        ["1.  MONTHLY PERFORMANCE SUMMARY"],
        ["Month"],
        ["Jul 2026"],
      ],
      totalRows: 27,
    },
    {
      name: "Weekly Report",
      grid: [
        ["AMAZON SALES REPORT  WEEK WISE"],
        [""],
        ["1.  WEEKLY PERFORMANCE SUMMARY"],
        ["Week"],
      ],
      totalRows: 15,
    },
    {
      name: "Data",
      grid: [AMAZON_DATA_HEADERS, AMAZON_DATA_ROW],
      totalRows: 13712,
    },
  ];
}

describe("scoreHeaderRow", () => {
  it("rejects a one-cell title banner", () => {
    expect(
      scoreHeaderRow(["AMAZON SALES REPORT MONTH WISE"], [""], "SALES_HISTORY"),
    ).toBeNull();
  });

  it("rejects a row of long prose", () => {
    const prose =
      "This report summarises every order placed through the marketplace during the period.";
    expect(scoreHeaderRow([prose, "x"], ["a", "b"], "SALES_HISTORY")).toBeNull();
  });

  it("rejects a row whose cells are all the same", () => {
    expect(scoreHeaderRow(["Total", "Total"], ["1", "2"], "SALES_HISTORY")).toBeNull();
  });

  it("scores a real sales header row and counts its recognised columns", () => {
    const scored = scoreHeaderRow(AMAZON_DATA_HEADERS, AMAZON_DATA_ROW, "SALES_HISTORY");
    expect(scored).not.toBeNull();
    expect(scored!.mappedTotal).toBeGreaterThan(3);
    expect(scored!.score).toBeGreaterThan(0);
  });

  it("scores a header row higher than an unrelated two-column row", () => {
    const real = scoreHeaderRow(AMAZON_DATA_HEADERS, AMAZON_DATA_ROW, "SALES_HISTORY");
    const noise = scoreHeaderRow(["Week", "Value"], ["W1", "12"], "SALES_HISTORY");
    expect(real!.score).toBeGreaterThan(noise?.score ?? 0);
  });
});

describe("pickDataSheet", () => {
  it("picks the Data sheet over the two summary sheets that come before it", () => {
    const choice = pickDataSheet(amazonWorkbook(), "SALES_HISTORY");
    expect(choice).not.toBeNull();
    expect(choice!.sheetName).toBe("Data");
    expect(choice!.headerRowNumber).toBe(1);
    expect(choice!.headers).toEqual(AMAZON_DATA_HEADERS);
  });

  it("explains the choice in plain language", () => {
    const choice = pickDataSheet(amazonWorkbook(), "SALES_HISTORY");
    expect(choice!.reason).toContain('"Data"');
    expect(choice!.reason).toMatch(/recognised column/);
  });

  it("finds a header row that sits below a title banner", () => {
    const candidates: SheetCandidate[] = [
      {
        name: "Sheet1",
        grid: [
          ["MONTHLY SALES EXPORT"],
          [""],
          ["Generated 2026-07-01"],
          ["Order Code", "Order Date", "Child SKU", "Qty", "Net Sales"],
          ["A-1", "2026-07-01", "SKU-1", "2", "400"],
        ],
        totalRows: 500,
      },
    ];
    const choice = pickDataSheet(candidates, "SALES_HISTORY");
    expect(choice!.sheetName).toBe("Sheet1");
    expect(choice!.headerRowNumber).toBe(4);
    expect(choice!.headers).toEqual([
      "Order Code",
      "Order Date",
      "Child SKU",
      "Qty",
      "Net Sales",
    ]);
    expect(choice!.reason).toContain("row 4");
  });

  it("prefers the sheet matching the dataset being imported", () => {
    const candidates: SheetCandidate[] = [
      {
        name: "Stock",
        grid: [
          ["Product Code", "Warehouse Code", "Closing Stock"],
          ["SKU-1", "BLR-01", "12"],
        ],
        totalRows: 300,
      },
      {
        name: "Orders",
        grid: [
          ["Order Code", "Order Date", "Child SKU", "Qty", "Net Sales"],
          ["A-1", "2026-07-01", "SKU-1", "2", "400"],
        ],
        totalRows: 300,
      },
    ];
    expect(pickDataSheet(candidates, "SALES_HISTORY")!.sheetName).toBe("Orders");
    expect(pickDataSheet(candidates, "INVENTORY_SNAPSHOT")!.sheetName).toBe("Stock");
  });

  it("prefers the larger sheet when two sheets match equally well", () => {
    const headers = ["Order Code", "Order Date", "Child SKU", "Qty", "Net Sales"];
    const row = ["A-1", "2026-07-01", "SKU-1", "2", "400"];
    const candidates: SheetCandidate[] = [
      { name: "Sample", grid: [headers, row], totalRows: 6 },
      { name: "Full", grid: [headers, row], totalRows: 20000 },
    ];
    expect(pickDataSheet(candidates, "SALES_HISTORY")!.sheetName).toBe("Full");
  });

  it("returns null when no sheet holds anything resembling a table", () => {
    const candidates: SheetCandidate[] = [
      { name: "Cover", grid: [["ANNUAL REPORT"], [""], ["Prepared by Finance"]], totalRows: 3 },
    ];
    expect(pickDataSheet(candidates, "SALES_HISTORY")).toBeNull();
  });

  it("reads only the sheet it is given when the caller already chose one", () => {
    const only = amazonWorkbook().filter((s) => s.name === "Monthly Report");
    expect(pickDataSheet(only, "SALES_HISTORY")).toBeNull();
  });
});
