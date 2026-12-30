import { expect, test } from "@playwright/test";

test.describe("Forecasting & Stockout Intelligence (/app/forecasting, /app/stockout-intelligence)", () => {
  test("redirects unauthenticated visitors from forecasting and stockout intelligence routes", async ({
    page,
  }) => {
    await page.goto("/app/forecasting");
    await expect(page).toHaveURL(/\/login/);

    await page.goto("/app/stockout-intelligence");
    await expect(page).toHaveURL(/\/login/);
  });

  test("renders forecasts, WAPE explanations, risk thresholds, projection charts, and hypothetical simulator", async ({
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

    const sampleCurve = [
      {
        dayOffset: 0,
        date: "2026-12-17",
        projectedAvailableQty: 30,
        inboundDeliveredQty: 0,
        demandUsed: 0,
        reorderPointQty: 120,
        safetyStockQty: 50,
      },
      {
        dayOffset: 3,
        date: "2026-12-20",
        projectedAvailableQty: 0,
        inboundDeliveredQty: 0,
        demandUsed: 10,
        reorderPointQty: 120,
        safetyStockQty: 50,
      },
    ];

    const simulatedCurve = [
      {
        dayOffset: 0,
        date: "2026-12-17",
        projectedAvailableQty: 30,
        inboundDeliveredQty: 0,
        demandUsed: 0,
        reorderPointQty: 120,
        safetyStockQty: 50,
      },
      {
        dayOffset: 3,
        date: "2026-12-20",
        projectedAvailableQty: 190,
        inboundDeliveredQty: 200,
        demandUsed: 15,
        reorderPointQty: 120,
        safetyStockQty: 50,
      },
    ];

    const stockoutItem = {
      id: "risk-1",
      skuId: "sku-1",
      skuCode: "SERUM-30ML",
      skuName: "Vitamin C Serum 30ml",
      categoryId: "cat-1",
      categoryName: "Serums",
      warehouseId: "wh-1",
      warehouseCode: "BLR-01",
      warehouseName: "Bengaluru FC",
      riskLabel: "CRITICAL",
      availableQty: 30,
      eligibleInboundQty: 100,
      forecastMethod: "MA_30",
      forecastDailyDemand: 10,
      simpleStockCoverDays: 3,
      timePhasedStockoutDate: "2026-12-20",
      daysUntilStockout: 3,
      firstShortageBeforeInbound: true,
      supplierLeadTimeDays: 10,
      feasibleReplenishmentDate: "2026-12-27",
      reorderPointQty: 150,
      highRiskThresholdQty: 180,
      planningHorizonDays: 30,
      latestInventoryAt: "2026-12-17T10:00:00.000Z",
      latestSalesDate: "2026-12-17",
      projectedCurve: sampleCurve,
      thresholdExplanation:
        "CRITICAL: Projected shortage on 2026-12-20 occurs before earliest feasible replenishment arrival (2026-12-27 at 10d lead time).",
      warnings: [],
      calculatedAt: "2026-12-17T10:00:00.000Z",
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
    await page.route("**/api/v1/organizations/current", (route) =>
      route.fulfill({
        status: 200,
        json: {
          id: "org-1",
          name: "Kaya Botanics",
          slug: "kaya-botanics",
          currencyCode: "INR",
          timezone: "Asia/Kolkata",
          salesChannels: ["SHOPIFY"],
          minHistoryDaysForForecast: 14,
          defaultSafetyStockDays: 5,
          defaultReviewPeriodDays: 7,
          targetStockCoverageDays: 30,
          safetyStockMethod: "DAYS_OF_COVER",
          excessCoverDaysThreshold: 90,
          slowMovingWindowDays: 60,
          defaultForecastMethod: "MA_30",
          stockoutHorizonDays: 30,
          stockoutHighRiskBufferPct: 20,
          weightedForecastConfig: null,
          onboardingCompletedAt: "2026-12-17T10:00:00.000Z",
        },
      }),
    );
    await page.route("**/api/v1/warehouses*", (route) =>
      route.fulfill({
        status: 200,
        json: {
          items: [
            {
              id: "wh-1",
              code: "BLR-01",
              name: "Bengaluru FC",
              isActive: true,
            },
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
        json: [{ id: "cat-1", code: "SERUMS", name: "Serums" }],
      }),
    );

    await page.route("**/api/v1/forecasting?*", (route) =>
      route.fulfill({
        status: 200,
        json: {
          items: [
            {
              id: "fc-1",
              skuId: "sku-1",
              skuCode: "SERUM-30ML",
              skuName: "Vitamin C Serum 30ml",
              categoryId: "cat-1",
              categoryName: "Serums",
              warehouseId: null,
              warehouseCode: null,
              warehouseName: null,
              scopeKey: "SKU_TOTAL",
              methodCode: "MA_30",
              expectedDailyQty: 10,
              proj7d: 70,
              proj15d: 150,
              proj30d: 300,
              proj60d: 600,
              proj90d: 900,
              windowStartDate: "2026-11-18",
              windowEndDate: "2026-12-17",
              historyDaysUsed: 30,
              grossUnitsSold: 305,
              returnedUnits: 5,
              stockoutSuppressedDays: 0,
              confidenceStatus: "AVAILABLE",
              warnings: [],
              calculatedAt: "2026-12-17T10:00:00.000Z",
            },
          ],
          total: 1,
          page: 1,
          pageSize: 100,
          totalPages: 1,
        },
      }),
    );
    await page.route("**/api/v1/forecasting/accuracy*", (route) =>
      route.fulfill({
        status: 200,
        json: {
          items: [
            {
              id: "acc-1",
              skuId: "sku-1",
              skuCode: "SERUM-30ML",
              skuName: "Vitamin C Serum 30ml",
              scopeKey: "SKU_TOTAL",
              methodCode: "MA_30",
              periodStart: "2026-12-11",
              periodEnd: "2026-12-17",
              forecastedQty: 70,
              actualQty: 75,
              wape: 6.67,
              bias: -5,
              status: "COMPUTED",
              explanation: "WAPE = 5 / 75 = 6.67% across 7 period(s).",
              calculatedAt: "2026-12-17T10:00:00.000Z",
            },
            {
              id: "acc-2",
              skuId: "sku-2",
              skuCode: "ZERO-SKU",
              skuName: "Idle SKU",
              scopeKey: "SKU_TOTAL",
              methodCode: "MA_30",
              periodStart: "2026-12-11",
              periodEnd: "2026-12-17",
              forecastedQty: 14,
              actualQty: 0,
              wape: null,
              bias: 14,
              status: "EXCLUDED_ZERO_DENOMINATOR",
              explanation:
                "Excluded from WAPE: sum of actual units sold during the evaluation window is 0.",
              calculatedAt: "2026-12-17T10:00:00.000Z",
            },
          ],
          total: 2,
          page: 1,
          pageSize: 50,
          totalPages: 1,
        },
      }),
    );
    await page.route("**/api/v1/forecasting/run", (route) =>
      route.fulfill({
        status: 201,
        json: {
          method: "WEIGHTED_MA",
          horizonDays: 30,
          highRiskBufferPct: 20,
          forecastsCount: 1,
          accuracyCount: 1,
          stockoutCount: 1,
          calculatedAt: "2026-12-17T10:05:00.000Z",
        },
      }),
    );

    await page.route("**/api/v1/stockout-intelligence?*", (route) =>
      route.fulfill({
        status: 200,
        json: {
          items: [stockoutItem],
          total: 1,
          page: 1,
          pageSize: 100,
          totalPages: 1,
        },
      }),
    );

    await page.route("**/api/v1/stockout-intelligence/sku/sku-1", (route) =>
      route.fulfill({
        status: 200,
        json: {
          sku: {
            id: "sku-1",
            skuCode: "SERUM-30ML",
            name: "Vitamin C Serum 30ml",
          },
          positions: [stockoutItem],
          inboundOrders: [
            {
              type: "PO",
              number: "PO-2026-099",
              warehouseCode: "BLR-01",
              status: "CONFIRMED",
              openQty: 100,
              expectedDate: "2026-12-25",
            },
          ],
        },
      }),
    );

    let simulateCalls = 0;
    await page.route("**/api/v1/stockout-intelligence/simulate", (route) => {
      simulateCalls++;
      return route.fulfill({
        status: 201,
        json: {
          isHypothetical: true,
          persistenceNotice:
            "Hypothetical scenario simulation only — no forecasts, stock levels, or purchase orders were saved.",
          baseline: {
            riskLabel: "CRITICAL",
            forecastDailyDemand: 10,
            simpleStockCoverDays: 3,
            timePhasedStockoutDate: "2026-12-20",
            daysUntilStockout: 3,
            curve: sampleCurve,
          },
          simulated: {
            riskLabel: "HIGH",
            forecastDailyDemand: 15,
            simpleStockCoverDays: 2,
            timePhasedStockoutDate: null,
            daysUntilStockout: null,
            reorderPointQty: 225,
            highRiskThresholdQty: 270,
            thresholdExplanation:
              "HIGH: Current available (30) is below high-risk reorder band.",
            curve: simulatedCurve,
          },
        },
      });
    });

    // Sign in
    await page.goto("/login");
    await page.getByLabel(/Work Email/i).fill("owner@brand.in");
    await page.getByLabel(/Password/i).fill("OwnerPassword!2026");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/app\/dashboard/);

    // 1. /app/forecasting via sidebar
    await page.getByRole("link", { name: "Demand Forecasting" }).click();
    await expect(page).toHaveURL(/\/app\/forecasting/);
    await expect(page.getByText("SERUM-30ML").first()).toBeVisible();
    await expect(page.getByText("6.67%").first()).toBeVisible();
    await expect(page.getByText("Excluded (0 Actual)")).toBeVisible();

    await page.selectOption("#forecast-method-select", "WEIGHTED_MA");
    await page.click('button:has-text("Generate Forecasts & WAPE")');
    await expect(page.getByText(/Generated 1 forecasts/)).toBeVisible();

    // 2. /app/stockout-intelligence via sidebar
    await page.getByRole("link", { name: "Stockout Intelligence" }).click();
    await expect(page).toHaveURL(/\/app\/stockout-intelligence/);
    await expect(
      page.getByText("Documented Risk Classification Rules"),
    ).toBeVisible();
    await expect(page.getByText("Simple Cover:")).toBeVisible();
    await expect(page.getByText("2026-12-20 (3d)")).toBeVisible();
    await expect(page.locator(".recharts-responsive-container")).toBeVisible();

    // 3. /app/stockout-intelligence/[skuId] & Hypothetical Scenario Simulator
    await page.getByRole("link", { name: "Simulate" }).first().click();
    await expect(page).toHaveURL(/\/app\/stockout-intelligence\/sku-1/);
    await expect(page.getByTestId("hypothetical-badge")).toHaveText(
      /Hypothetical Scenario — Not Saved to Actuals/,
    );
    await expect(page.getByText("PO-2026-099")).toBeVisible();

    await page.fill("#sim-growth-pct", "50");
    await page.fill("#sim-inbound-qty", "200");
    await page.fill("#sim-inbound-date", "2026-12-18");
    await page.click('button:has-text("Run Hypothetical Simulation")');

    await expect.poll(() => simulateCalls).toBe(1);
    await expect(page.getByText("Hypothetical Simulated Result")).toBeVisible();
    await expect(
      page.getByText(/no forecasts, stock levels, or purchase orders were saved/),
    ).toBeVisible();
  });
});
