import { expect, test } from "@playwright/test";

test.describe("Main Decision Dashboard (/app/dashboard)", () => {
  test("redirects unauthenticated visitors from /app/dashboard", async ({
    page,
  }) => {
    await page.goto("/app/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });

  test("renders backend KPI cards, handles missing-cost warnings, and re-queries backend when filters change", async ({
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
        onboardingCompletedAt: "2026-12-18T10:00:00.000Z",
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
          onboardingCompletedAt: "2026-12-18T10:00:00.000Z",
        },
      ],
    };

    const fullDashboard = {
      currencyCode: "INR",
      filtersApplied: {
        startDate: null,
        endDate: null,
        warehouseId: null,
        categoryId: null,
        skuId: null,
        channel: null,
        recommendationStatus: null,
      },
      aggregationMethodology: {
        totalInventoryValue: "Sum of onHand * verified cost (>=50% coverage).",
        excessInventoryValue: "Sum of excessUnits * verified cost.",
        averageStockCover: "Demand-weighted stock cover.",
      },
      kpis: {
        totalInventoryUnits: 850,
        availableInventoryUnits: 800,
        totalInventoryValue: 170000,
        valuedInventoryPositionsCount: 2,
        totalInventoryPositionsCount: 2,
        missingCostInventoryPositionsCount: 0,
        criticalStockoutSkusCount: 1,
        atRiskSkusCount: 2,
        excessInventoryValue: null,
        missingCostExcessCount: 1,
        averageStockCoverDays: 24.5,
        averageStockCoverMethod: "DEMAND_WEIGHTED_COVER",
        stockCoverIncludedPositions: 2,
        stockCoverExcludedPositions: 1,
        openPurchaseOrdersCount: 2,
        openPurchaseOrderUnits: 300,
        pendingTransfersCount: 1,
        pendingTransferUnits: 45,
        pendingRecommendationsCount: 4,
      },
      inventoryHealthDistribution: [
        { status: "CRITICAL", count: 1, units: 50 },
        { status: "HIGH", count: 1, units: 120 },
        { status: "MEDIUM", count: 0, units: 0 },
        { status: "HEALTHY", count: 1, units: 630 },
        { status: "UNAVAILABLE", count: 0, units: 0 },
      ],
      warehouseComparison: [
        {
          warehouseId: "wh-1",
          warehouseCode: "MUM-01",
          warehouseName: "Mumbai FC",
          onHandUnits: 250,
          availableUnits: 200,
          inventoryValue: 50000,
          criticalSkuCount: 1,
          atRiskSkuCount: 2,
          excessValue: null,
          stockCoverDays: 12.0,
        },
      ],
      criticalStockoutDecisions: {
        items: [
          {
            id: "sr-1",
            skuId: "sku-1",
            skuCode: "SERUM-10",
            skuName: "Vitamin C Serum",
            categoryId: null,
            categoryName: null,
            warehouseId: "wh-1",
            warehouseCode: "MUM-01",
            warehouseName: "Mumbai FC",
            riskLabel: "CRITICAL",
            availableQty: 50,
            eligibleInboundQty: 0,
            forecastMethod: "MA_30",
            forecastDailyDemand: 10,
            simpleStockCoverDays: 5,
            timePhasedStockoutDate: "2026-12-23",
            daysUntilStockout: 5,
            firstShortageBeforeInbound: true,
            supplierLeadTimeDays: 10,
            feasibleReplenishmentDate: "2026-12-28",
            reorderPointQty: 150,
            highRiskThresholdQty: 180,
            planningHorizonDays: 30,
            latestInventoryAt: "2026-12-18T08:00:00.000Z",
            latestSalesDate: "2026-12-17",
            projectedCurve: [],
            thresholdExplanation: "5d cover < 10d lead time",
            warnings: [],
            calculatedAt: "2026-12-18T10:00:00.000Z",
          },
        ],
        total: 1,
        page: 1,
        pageSize: 8,
      },
      purchaseRecommendations: { items: [], total: 0 },
      excessInventoryExposure: {
        totalExcessUnits: 120,
        totalExcessValue: null,
        missingCostCount: 1,
        topItems: [],
      },
      supplierAndInboundWarnings: [
        {
          id: "warn-1",
          kind: "OVERDUE_PO",
          severity: "CRITICAL",
          referenceNumber: "PO-2099",
          message: "Overdue PO expected 2026-12-15",
          warehouseCode: "MUM-01",
          skuCode: "SERUM-10",
        },
      ],
      recentRecommendationActions: [],
      dataFreshnessAndQuality: {
        latestInventorySnapshotAt: "2026-12-18T08:00:00.000Z",
        oldestInventorySnapshotAt: "2026-12-01T08:00:00.000Z",
        latestSalesDate: "2026-12-17",
        openReconciliationConflictsCount: 1,
        importJobsWithErrorsCount: 0,
        missingUnitCostSkusCount: 1,
        missingSalesHistoryPositionsCount: 0,
        lastCalculationRunAt: "2026-12-18T09:30:00.000Z",
        warnings: [
          {
            code: "OPEN_RECONCILIATION_CONFLICTS",
            message: "1 unresolved source stock conflict(s) require confirmation.",
            href: "/app/reconciliation",
          },
        ],
      },
    };

    const requestedUrls: string[] = [];

    await page.route("**/api/v1/auth/csrf", (route) =>
      route.fulfill({ status: 200, json: { csrfToken: "csrf-123" } }),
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
    await page.route("**/api/v1/categories", (route) =>
      route.fulfill({
        status: 200,
        json: [{ id: "cat-1", code: "SERUMS", name: "Face Serums" }],
      }),
    );
    await page.route("**/api/v1/skus*", (route) =>
      route.fulfill({
        status: 200,
        json: { items: [], total: 0, page: 1, pageSize: 100, totalPages: 1 },
      }),
    );
    await page.route("**/api/v1/dashboard/channels", (route) =>
      route.fulfill({ status: 200, json: { channels: ["AMAZON", "SHOPIFY"] } }),
    );
    await page.route("**/api/v1/dashboard?*", (route) => {
      requestedUrls.push(route.request().url());
      return route.fulfill({ status: 200, json: fullDashboard });
    });

    await page.goto("/app/dashboard");

    await expect(page.getByText("850").first()).toBeVisible();
    await expect(page.getByText("24.5 d")).toBeVisible();
    await expect(page.getByText("SERUM-10").first()).toBeVisible();
    await expect(page.getByText("PO-2099")).toBeVisible();

    // Selecting warehouse triggers filtered backend fetch
    await page.getByLabel("Warehouse", { exact: true }).selectOption("wh-1");
    await expect
      .poll(() => requestedUrls.some((u) => u.includes("warehouseId=wh-1")))
      .toBe(true);
  });
});
