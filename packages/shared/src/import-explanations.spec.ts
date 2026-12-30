import { describe, expect, it } from "vitest";
import {
  explainImportIssue,
  explainImportOutcome,
  type ImportOutcomeCounts,
} from "./import-explanations.js";

function counts(over: Partial<ImportOutcomeCounts>): ImportOutcomeCounts {
  return {
    status: "COMPLETED",
    totalRows: 0,
    validRows: 0,
    errorRows: 0,
    warningRows: 0,
    duplicateRows: 0,
    unmappedSkuRows: 0,
    unmappedWarehouseRows: 0,
    ...over,
  };
}

describe("explainImportOutcome", () => {
  it("reads a clean import as good", () => {
    const v = explainImportOutcome(
      counts({ totalRows: 400, validRows: 400 }),
    );
    expect(v.tone).toBe("GOOD");
    expect(v.headline).toContain("400");
    expect(v.nextStep).toBeNull();
  });

  it("recognises a file that was already imported rather than calling it a failure", () => {
    // This is the case the user hit: 14,817 rows, all duplicates, 0 accepted.
    const v = explainImportOutcome(
      counts({
        status: "COMPLETED_WITH_ERRORS",
        totalRows: 14817,
        validRows: 0,
        errorRows: 14817,
        duplicateRows: 14817,
      }),
    );
    expect(v.tone).toBe("GOOD");
    expect(v.headline).toBe("This file was already imported.");
    expect(v.detail).toContain("nothing was counted twice");
  });

  it("calls a genuine total rejection bad", () => {
    const v = explainImportOutcome(
      counts({
        status: "COMPLETED_WITH_ERRORS",
        totalRows: 500,
        validRows: 0,
        errorRows: 500,
      }),
    );
    expect(v.tone).toBe("BAD");
    expect(v.headline).toBe("No rows were accepted from this file.");
    expect(v.nextStep).not.toBeNull();
  });

  it("reports a partial import with both counts", () => {
    const v = explainImportOutcome(
      counts({
        status: "COMPLETED_WITH_ERRORS",
        totalRows: 1000,
        validRows: 940,
        errorRows: 60,
        unmappedSkuRows: 60,
      }),
    );
    expect(v.tone).toBe("MIXED");
    expect(v.headline).toContain("940");
    expect(v.headline).toContain("60");
    expect(v.detail).toContain("not in your catalogue yet");
  });

  it("explains replaced rows as a replacement, not an error", () => {
    const v = explainImportOutcome(
      counts({ totalRows: 400, validRows: 400, warningRows: 400, replacedRows: 400 }),
    );
    expect(v.tone).toBe("GOOD");
    expect(v.detail).toContain("newer file wins");
    expect(v.detail).toContain("nothing is double-counted");
  });

  it("says a running import is running", () => {
    const v = explainImportOutcome(
      counts({ status: "PROCESSING", totalRows: 120 }),
    );
    expect(v.tone).toBe("RUNNING");
  });

  it("passes a failure's own message through", () => {
    const v = explainImportOutcome(
      counts({ status: "FAILED", errorMessage: "Transaction timed out." }),
    );
    expect(v.tone).toBe("BAD");
    expect(v.detail).toBe("Transaction timed out.");
  });

  it("flags an empty sheet rather than claiming a rejection", () => {
    const v = explainImportOutcome(counts({ totalRows: 0 }));
    expect(v.headline).toBe("This file had no data rows.");
  });
});

describe("explainImportIssue", () => {
  it("explains a known code with a fix", () => {
    const e = explainImportIssue("UNKNOWN_SKU");
    expect(e.title).toBe("SKU not in your catalogue");
    expect(e.fix).toContain("SKU master");
  });

  it("never leaves an unknown code unexplained", () => {
    const e = explainImportIssue("SOME_CODE_WE_ADDED_LATER");
    expect(e.title.length).toBeGreaterThan(0);
    expect(e.fix.length).toBeGreaterThan(0);
  });
});
