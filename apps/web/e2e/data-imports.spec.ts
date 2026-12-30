import { expect, test } from "@playwright/test";

test.describe("Data Imports workflow (/app/data-imports)", () => {
  test("redirects unauthenticated visitors from /app/data-imports and /app/imports to /login", async ({
    page,
  }) => {
    for (const target of ["/app/data-imports", "/app/imports"]) {
      await page.goto(target);
      await expect(page).toHaveURL(/\/login/);
    }
  });

  test("executes upload, worksheet selection, ambiguous mapping lock, validation, polling, and failed-row CSV download", async ({
    page,
  }) => {
    const ownerUser = {
      id: "u1",
      email: "owner@brand.in",
      fullName: "Aarav Shah",
      activeOrganization: {
        organizationId: "org-1",
        organizationName: "Kaya Botanics",
        organizationSlug: "kaya-botanics",
        currencyCode: "INR",
        timezone: "Asia/Kolkata",
        role: "OWNER",
        isDefault: true,
        isDemoOrg: false,
        onboardingStep: 6,
        onboardingCompletedAt: "2026-12-17T10:00:00.000Z",
      },
      memberships: [
        {
          organizationId: "org-1",
          organizationName: "Kaya Botanics",
          organizationSlug: "kaya-botanics",
          currencyCode: "INR",
          timezone: "Asia/Kolkata",
          role: "OWNER",
          isDefault: true,
          isDemoOrg: false,
          onboardingStep: 6,
          onboardingCompletedAt: "2026-12-17T10:00:00.000Z",
        },
      ],
    };

    const jobId = "11111111-1111-4111-8111-111111111111";
    let statusChecks = 0;
    let jobConfirmed = false;

    const baseJob = (
      status:
        | "PENDING_CONFIRMATION"
        | "QUEUED"
        | "COMPLETED_WITH_ERRORS",
    ) => ({
      id: jobId,
      datasetType: "INVENTORY_SNAPSHOT",
      fileName: "amazon-fba-oct.csv",
      fileSizeBytes: 512,
      fileHash: "sha256-test",
      sheetName: status === "PENDING_CONFIRMATION" ? "Summary" : "StockSheet",
      sourceSystemName: "Amazon FBA India",
      snapshotAt: "2026-12-17T06:00:00.000Z",
      status,
      totalRows: 3,
      validRows: status === "COMPLETED_WITH_ERRORS" ? 2 : 0,
      errorRows: status === "COMPLETED_WITH_ERRORS" ? 1 : 0,
      warningRows: status === "COMPLETED_WITH_ERRORS" ? 1 : 0,
      duplicateRows: 0,
      unmappedSkuRows: status === "COMPLETED_WITH_ERRORS" ? 1 : 0,
      unmappedWarehouseRows: 0,
      createdSnapshotsCount: status === "COMPLETED_WITH_ERRORS" ? 1 : 0,
      errorMessage: null,
      startedAt: null,
      completedAt:
        status === "COMPLETED_WITH_ERRORS" ? "2026-12-17T10:01:00.000Z" : null,
      createdAt: "2026-12-17T10:00:00.000Z",
    });

    await page.route("**/api/v1/auth/csrf", (route) =>
      route.fulfill({ status: 200, json: { csrfToken: "csrf-123" } }),
    );
    await page.route("**/api/v1/auth/login", (route) =>
      route.fulfill({
        status: 200,
        json: { user: ownerUser, csrfToken: "csrf-123" },
      }),
    );
    await page.route("**/api/v1/auth/me", (route) =>
      route.fulfill({ status: 200, json: { user: ownerUser } }),
    );

    await page.route("**/api/v1/imports/mappings*", (route) =>
      route.fulfill({ status: 200, json: [] }),
    );
    await page.route("**/api/v1/imports/upload", (route) =>
      route.fulfill({
        status: 201,
        json: {
          importJob: baseJob("PENDING_CONFIRMATION"),
          sheets: ["Summary", "StockSheet"],
          selectedSheet: "Summary",
          headers: ["Item SKU", "WH Code", "Qty", "Unit Cost"],
          previewRows: [
            {
              "Item SKU": "SERUM-30",
              "WH Code": "BLR-01",
              Qty: "80",
              "Unit Cost": "",
            },
          ],
          suggestions: [
            {
              sourceHeader: "Item SKU",
              targetField: "skuCode",
              confidence: "HIGH",
              candidateTargets: ["skuCode"],
              sampleValues: ["SERUM-30"],
            },
            {
              sourceHeader: "WH Code",
              targetField: "warehouseCode",
              confidence: "HIGH",
              candidateTargets: ["warehouseCode"],
              sampleValues: ["BLR-01"],
            },
            {
              sourceHeader: "Qty",
              targetField: "onHandQty",
              confidence: "AMBIGUOUS",
              candidateTargets: ["onHandQty", "availableQty"],
              sampleValues: ["80"],
            },
            {
              sourceHeader: "Unit Cost",
              targetField: "unitCost",
              confidence: "HIGH",
              candidateTargets: ["unitCost"],
              sampleValues: [],
            },
          ],
          requiresAmbiguousConfirmation: true,
          duplicateFileWarning: null,
        },
      }),
    );

    await page.route(`**/api/v1/imports/${jobId}/analyze`, (route) =>
      route.fulfill({
        status: 201,
        json: {
          importJob: {
            ...baseJob("PENDING_CONFIRMATION"),
            sheetName: "StockSheet",
          },
          sheets: ["Summary", "StockSheet"],
          selectedSheet: "StockSheet",
          headers: ["Item SKU", "WH Code", "Qty", "Unit Cost"],
          previewRows: [
            {
              "Item SKU": "SERUM-30",
              "WH Code": "BLR-01",
              Qty: "80",
              "Unit Cost": "",
            },
          ],
          suggestions: [
            {
              sourceHeader: "Item SKU",
              targetField: "skuCode",
              confidence: "HIGH",
              candidateTargets: ["skuCode"],
              sampleValues: ["SERUM-30"],
            },
            {
              sourceHeader: "WH Code",
              targetField: "warehouseCode",
              confidence: "HIGH",
              candidateTargets: ["warehouseCode"],
              sampleValues: ["BLR-01"],
            },
            {
              sourceHeader: "Qty",
              targetField: "onHandQty",
              confidence: "AMBIGUOUS",
              candidateTargets: ["onHandQty", "availableQty"],
              sampleValues: ["80"],
            },
            {
              sourceHeader: "Unit Cost",
              targetField: "unitCost",
              confidence: "HIGH",
              candidateTargets: ["unitCost"],
              sampleValues: [],
            },
          ],
          requiresAmbiguousConfirmation: true,
          duplicateFileWarning: null,
        },
      }),
    );

    await page.route(`**/api/v1/imports/${jobId}/validate`, (route) =>
      route.fulfill({
        status: 201,
        json: {
          importJobId: jobId,
          totalRows: 3,
          validRows: 2,
          errorRows: 1,
          warningRows: 1,
          duplicateRows: 0,
          unmappedSkuRows: 1,
          unmappedWarehouseRows: 0,
          missingRequiredMappings: [],
          duplicateSnapshotWarning: null,
          sampleIssues: [
            {
              rowNumber: 3,
              field: "skuCode",
              severity: "ERROR",
              errorCode: "UNKNOWN_SKU",
              message: 'SKU "BAD-SKU" does not exist in SKU master or aliases.',
              rawPayloadJson: { "Item SKU": "BAD-SKU" },
            },
          ],
          canConfirm: true,
        },
      }),
    );

    await page.route(`**/api/v1/imports/${jobId}/confirm`, (route) => {
      jobConfirmed = true;
      return route.fulfill({
        status: 201,
        json: baseJob("QUEUED"),
      });
    });

    await page.route(`**/api/v1/imports/${jobId}/issues*`, (route) =>
      route.fulfill({
        status: 200,
        json: {
          items: [
            {
              id: "issue-1",
              rowNumber: 3,
              field: "skuCode",
              severity: "ERROR",
              errorCode: "UNKNOWN_SKU",
              message: 'SKU "BAD-SKU" does not exist in SKU master or aliases.',
              rawPayloadJson: { "Item SKU": "BAD-SKU" },
            },
          ],
          total: 1,
          page: 1,
          pageSize: 20,
          totalPages: 1,
        },
      }),
    );

    await page.route(`**/api/v1/imports/${jobId}/failed-rows.csv*`, (route) =>
      route.fulfill({
        status: 200,
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": 'attachment; filename="amazon-fba-oct-failed-rows.csv"',
          "access-control-expose-headers": "Content-Disposition",
        },
        body: 'rowNumber,severity,errorCodes,errorMessages,Item SKU\r\n3,ERROR,UNKNOWN_SKU,SKU "BAD-SKU" missing,BAD-SKU\r\n',
      }),
    );

    await page.route(`**/api/v1/imports/${jobId}`, (route) => {
      statusChecks++;
      const status =
        statusChecks >= 1 ? "COMPLETED_WITH_ERRORS" : "QUEUED";
      return route.fulfill({
        status: 200,
        json: baseJob(status),
      });
    });

    await page.route(/\/api\/v1\/imports(\?.*)?$/, (route) =>
      route.fulfill({
        status: 200,
        json: {
          items: jobConfirmed ? [baseJob("COMPLETED_WITH_ERRORS")] : [],
          total: jobConfirmed ? 1 : 0,
          page: 1,
          pageSize: 10,
          totalPages: 1,
        },
      }),
    );

    // Log in and navigate to /app/data-imports
    await page.goto("/login");
    await page.getByLabel(/Work Email/i).fill("owner@brand.in");
    await page.getByLabel(/Password/i).fill("Password!2026");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/app\/dashboard/);

    await page.getByRole("link", { name: "Data Imports" }).click();
    await expect(page).toHaveURL(/\/app\/data-imports/);
    await expect(
      page.getByRole("heading", { name: "Data Imports" }),
    ).toBeVisible();

    // Verify all 9 supported reports appear in report type dropdown
    const reportOptions = await page
      .locator("#import-report-type option")
      .allTextContents();
    expect(reportOptions).toHaveLength(9);

    // Upload CSV fixture via file picker
    await page.getByLabel("Upload spreadsheet file").setInputFiles({
      name: "amazon-fba-oct.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "Item SKU,WH Code,Qty,Unit Cost\nSERUM-30,BLR-01,80,\n",
        "utf8",
      ),
    });

    await expect(page.getByText(/Ambiguous — confirm/i)).toBeVisible();

    // Switch Excel worksheet
    await page.locator("#active-xlsx-sheet").selectOption("StockSheet");
    await expect(page.locator("#active-xlsx-sheet")).toHaveValue("StockSheet");

    // Confirm button remains locked while ambiguous confirmation checkbox is unchecked
    const confirmBtn = page.getByRole("button", {
      name: "Confirm & Start Import",
    });
    await expect(confirmBtn).toBeDisabled();

    // Dry-run validation
    await page
      .getByRole("button", { name: "Validate & Review Warnings" })
      .click();
    await expect(
      page.getByText(/Pre-Import Validation & Warning Summary/i),
    ).toBeVisible();
    await expect(page.getByText(/UNKNOWN_SKU/)).toBeVisible();

    // Unlock ambiguous mapping gate and confirm import
    await page
      .getByLabel(/I have verified that each ambiguous column/i)
      .check();
    await expect(confirmBtn).toBeEnabled();
    await confirmBtn.click();

    // Wait for status polling to move from QUEUED -> COMPLETED_WITH_ERRORS
    await expect(page.getByText("Completed With Errors").first()).toBeVisible({
      timeout: 6000,
    });
    await expect(
      page.getByRole("button", { name: /Download Failed Rows CSV/i }),
    ).toBeVisible();

    // Verify failed-row download triggers cleanly
    const downloadPromise = page.waitForEvent("download");
    await page
      .getByRole("button", { name: /Download Failed Rows CSV/i })
      .click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("amazon-fba-oct-failed-rows.csv");
  });
});
