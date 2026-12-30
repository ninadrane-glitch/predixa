import { expect, test } from "@playwright/test";

test.describe("Excess & Slow-Moving Inventory (/app/excess-inventory)", () => {
  test("redirects unauthenticated visitors from /app/excess-inventory", async ({
    page,
  }) => {
    await page.goto("/app/excess-inventory");
    await expect(page).toHaveURL(/\/login/);
  });

  test("renders verified excess value, separates missing history from non-moving stock, and records advisory actions", async ({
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
    await page.route("**/api/v1/warehouses*", (route) =>
      route.fulfill({
        status: 200,
        json: {
          items: [
            { id: "wh-1", code: "MUM-01", name: "Mumbai FC", isActive: true },
          ],
          total: 1,
          page: 1,
          pageSize: 100,
          totalPages: 1,
        },
      }),
    );
    await page.route("**/api/v1/categories*", (route) =>
      route.fulfill({
        status: 200,
        json: [{ id: "cat-1", code: "LOTIONS", name: "Lotions" }],
      }),
    );

    await page.route("**/api/v1/excess-inventory/dashboard*", (route) =>
      route.fulfill({
        status: 200,
        json: {
          quantityBasis: "AVAILABLE",
          costBasisPreference: "LATEST_SKU_COST",
          currencyCode: "INR",
          totalExcessUnits: 670,
          totalExcessValue: 54600,
          totalSelectedInventoryValue: 84600,
          missingCostPositionsCount: 1,
          excessSkuCount: 2,
          slowMovingSkuCount: 1,
          nonMovingSkuCount: 1,
          missingHistoryCount: 1,
          decliningDemandCount: 1,
          ageingBuckets: [
            { bucket: "0-30 days", positionCount: 1, units: 80, valueAmount: 8000 },
            { bucket: "31-60 days", positionCount: 1, units: 500, valueAmount: 75000 },
            { bucket: "61-90 days", positionCount: 0, units: 0, valueAmount: null },
            { bucket: "90+ days", positionCount: 1, units: 120, valueAmount: 9600 },
            { bucket: "UNKNOWN", positionCount: 1, units: 300, valueAmount: null },
          ],
          warehouseBreakdown: [
            {
              warehouseId: "wh-1",
              warehouseCode: "MUM-01",
              warehouseName: "Mumbai FC",
              excessUnits: 670,
              excessValueAmount: 54600,
              selectedInventoryValue: 84600,
              slowMovingCount: 1,
              nonMovingCount: 1,
              missingCostCount: 1,
            },
          ],
          highestValueExcessSkus: [],
        },
      }),
    );

    await page.route("**/api/v1/excess-inventory/items?*", (route) =>
      route.fulfill({
        status: 200,
        json: {
          items: [
            {
              id: "ex-1",
              skuId: "sku-1",
              skuCode: "SKU-EX-01",
              skuName: "Costed Excess Lotion",
              productName: "Body Lotion",
              categoryName: "Lotions",
              warehouseId: "wh-1",
              warehouseCode: "MUM-01",
              warehouseName: "Mumbai FC",
              classification: "SLOW_MOVING",
              isExcess: true,
              isSlowMoving: true,
              isNonMoving: false,
              isHighCover: true,
              isDecliningDemand: true,
              hasNoRecentSales: false,
              availableQty: 500,
              onHandQty: 540,
              targetStockQty: 200,
              excessUnits: 300,
              stockCoverDays: 125,
              unitCost: 150,
              costBasis: "LANDED",
              currencyCode: "INR",
              excessValueAmount: 45000,
              availableInventoryValue: 75000,
              onHandInventoryValue: 81000,
              recentDailyDemand: 2,
              priorDailyDemand: 6,
              demandTrendPct: -66.67,
              lastSaleDate: "2026-12-16",
              daysSinceLastSale: 1,
              lastReceiptDate: "2026-11-05",
              inventoryAgeDays: 42,
              ageBasis: "LAST_RECEIPT_AGE",
              ageBucket: "31-60 days",
              latestInventoryAt: "2026-12-17T10:00:00.000Z",
              latestSalesDate: "2026-12-16",
              suggestedActions: [
                {
                  actionType: "STOP_OR_REDUCE_PURCHASING",
                  title: "Stop or Defer Incoming Purchase Orders",
                  reason: "SKU holds 300 excess units while 100 PO units remain open.",
                  formulaOrRule: "isExcess && openPoQty > 0",
                  isAdvisoryOnly: true,
                },
              ],
              warnings: [],
              trace: { inputs: {}, formulaOrRule: "", assumptions: [], sourceRecords: {} },
              calculatedAt: "2026-12-17T10:00:00.000Z",
            },
            {
              id: "ex-2",
              skuId: "sku-2",
              skuCode: "SKU-MH-03",
              skuName: "New Missing History Balm",
              productName: "Lip Balm",
              categoryName: "Lotions",
              warehouseId: "wh-1",
              warehouseCode: "MUM-01",
              warehouseName: "Mumbai FC",
              classification: "MISSING_SALES_HISTORY",
              isExcess: false,
              isSlowMoving: false,
              isNonMoving: false,
              isHighCover: false,
              isDecliningDemand: false,
              hasNoRecentSales: false,
              availableQty: 80,
              onHandQty: 80,
              targetStockQty: null,
              excessUnits: null,
              stockCoverDays: null,
              unitCost: null,
              costBasis: null,
              currencyCode: "INR",
              excessValueAmount: null,
              availableInventoryValue: null,
              onHandInventoryValue: null,
              recentDailyDemand: null,
              priorDailyDemand: null,
              demandTrendPct: null,
              lastSaleDate: null,
              daysSinceLastSale: null,
              lastReceiptDate: null,
              inventoryAgeDays: null,
              ageBasis: null,
              ageBucket: "UNKNOWN",
              latestInventoryAt: "2026-12-17T10:00:00.000Z",
              latestSalesDate: null,
              suggestedActions: [],
              warnings: [
                {
                  code: "MISSING_UNIT_COST",
                  message: "Verified unit cost unavailable.",
                },
              ],
              trace: { inputs: {}, formulaOrRule: "", assumptions: [], sourceRecords: {} },
              calculatedAt: "2026-12-17T10:00:00.000Z",
            },
          ],
          total: 2,
          page: 1,
          pageSize: 100,
          totalPages: 1,
        },
      }),
    );

    let decisionRecorded = false;
    await page.route("**/api/v1/excess-inventory/items/ex-1/action", (route) => {
      decisionRecorded = true;
      return route.fulfill({
        status: 201,
        json: { recommendationId: "rec-1", decision: "ACCEPTED" },
      });
    });

    await page.goto("/login");
    await page.getByLabel(/Work Email/i).fill("owner@brand.in");
    await page.getByLabel(/Password/i).fill("OwnerPassword!2026");
    await page.getByRole("button", { name: "Sign in" }).click();

    await page.getByRole("link", { name: "Excess Inventory" }).click();
    await expect(page).toHaveURL(/\/app\/excess-inventory/);

    await expect(page.getByText("1 missing cost")).toBeVisible();
    await expect(page.getByText("SKU-EX-01")).toBeVisible();
    await expect(page.getByText("Missing History")).toBeVisible();
    await expect(page.getByText("MISSING_UNIT_COST")).toBeVisible();
    await expect(
      page.locator(".recharts-responsive-container").first(),
    ).toBeVisible();

    await page.click('button:has-text("Accept Plan")');
    await expect.poll(() => decisionRecorded).toBe(true);
    await expect(page.getByText(/Recorded advisory accepted decision/)).toBeVisible();
  });
});
