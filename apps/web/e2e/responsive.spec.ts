import { expect, test } from "@playwright/test";

const VIEWPORTS = [
  { name: "360px", width: 360, height: 800 },
  { name: "390px", width: 390, height: 844 },
  { name: "768px", width: 768, height: 1024 },
  { name: "1024px", width: 1024, height: 768 },
  { name: "1440px", width: 1440, height: 900 },
  { name: "1920px", width: 1920, height: 1080 },
] as const;

const OWNER_USER = {
  id: "u1",
  email: "owner@brand.in",
  fullName: "Aarav Shah",
  activeOrganization: {
    organizationId: "org-1",
    organizationName: "Kaya Botanics D2C",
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
      organizationName: "Kaya Botanics D2C",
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

test.describe("Stage 18 Responsive Viewport Audit (360px to 1920px)", () => {
  for (const vp of VIEWPORTS) {
    test(`public marketing routes render without horizontal overflow at ${vp.name}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const route of ["/", "/platform", "/book-demo"]) {
        await page.goto(route);
        const overflow = await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        );
        expect(overflow, `Overflow at ${vp.name} on ${route}`).toBeLessThanOrEqual(
          1,
        );
      }
    });

    test(`authenticated workspace routes fit cleanly without overflow at ${vp.name}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      await page.route("**/api/v1/auth/csrf", (route) =>
        route.fulfill({ status: 200, json: { csrfToken: "csrf-123" } }),
      );
      await page.route("**/api/v1/auth/me", (route) =>
        route.fulfill({ status: 200, json: { user: OWNER_USER } }),
      );
      await page.route("**/api/v1/warehouses*", (route) =>
        route.fulfill({
          status: 200,
          json: { items: [], total: 0, page: 1, pageSize: 100, totalPages: 1 },
        }),
      );
      await page.route("**/api/v1/categories", (route) =>
        route.fulfill({ status: 200, json: [] }),
      );
      await page.route("**/api/v1/skus*", (route) =>
        route.fulfill({
          status: 200,
          json: { items: [], total: 0, page: 1, pageSize: 100, totalPages: 1 },
        }),
      );
      await page.route("**/api/v1/organizations/members", (route) =>
        route.fulfill({ status: 200, json: [] }),
      );
      await page.route("**/api/v1/dashboard/channels", (route) =>
        route.fulfill({ status: 200, json: { channels: [] } }),
      );
      await page.route("**/api/v1/dashboard?*", (route) =>
        route.fulfill({
          status: 200,
          json: {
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
              totalInventoryValue: "Rule",
              excessInventoryValue: "Rule",
              averageStockCover: "Rule",
            },
            kpis: {
              totalInventoryUnits: 0,
              availableInventoryUnits: 0,
              totalInventoryValue: null,
              valuedInventoryPositionsCount: 0,
              totalInventoryPositionsCount: 0,
              missingCostInventoryPositionsCount: 0,
              criticalStockoutSkusCount: 0,
              atRiskSkusCount: 0,
              excessInventoryValue: null,
              missingCostExcessCount: 0,
              averageStockCoverDays: null,
              averageStockCoverMethod: "DEMAND_WEIGHTED_COVER",
              stockCoverIncludedPositions: 0,
              stockCoverExcludedPositions: 0,
              openPurchaseOrdersCount: 0,
              openPurchaseOrderUnits: 0,
              pendingTransfersCount: 0,
              pendingTransferUnits: 0,
              pendingRecommendationsCount: 0,
            },
            inventoryHealthDistribution: [],
            warehouseComparison: [],
            criticalStockoutDecisions: {
              items: [],
              total: 0,
              page: 1,
              pageSize: 8,
            },
            purchaseRecommendations: { items: [], total: 0 },
            excessInventoryExposure: {
              totalExcessUnits: 0,
              totalExcessValue: null,
              missingCostCount: 0,
              topItems: [],
            },
            supplierAndInboundWarnings: [],
            recentRecommendationActions: [],
            dataFreshnessAndQuality: {
              latestInventorySnapshotAt: null,
              oldestInventorySnapshotAt: null,
              latestSalesDate: null,
              openReconciliationConflictsCount: 0,
              importJobsWithErrorsCount: 0,
              missingUnitCostSkusCount: 0,
              missingSalesHistoryPositionsCount: 0,
              lastCalculationRunAt: null,
              warnings: [],
            },
          },
        }),
      );
      await page.route("**/api/v1/reconciliation/positions?*", (route) =>
        route.fulfill({
          status: 200,
          json: { items: [], total: 0, page: 1, pageSize: 25, totalPages: 1 },
        }),
      );
      await page.route("**/api/v1/recommendations?*", (route) =>
        route.fulfill({
          status: 200,
          json: { items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 },
        }),
      );
      await page.route("**/api/v1/alerts/summary", (route) =>
        route.fulfill({
          status: 200,
          json: {
            totalOpen: 0,
            totalAcknowledged: 0,
            totalResolved: 0,
            totalDismissed: 0,
            criticalOpen: 0,
            highOpen: 0,
            externalNotificationsEnabled: false,
            externalNotificationsNotice: "In-app only",
          },
        }),
      );
      await page.route("**/api/v1/alerts?*", (route) =>
        route.fulfill({
          status: 200,
          json: { items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 },
        }),
      );

      for (const route of [
        "/app/dashboard",
        "/app/inventory",
        "/app/recommendations",
        "/app/alerts",
      ]) {
        await page.goto(route);
        const overflow = await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        );
        expect(overflow, `Overflow at ${vp.name} on ${route}`).toBeLessThanOrEqual(
          1,
        );
      }

      if (vp.width < 1024) {
        await expect(page.getByLabel("Open navigation")).toBeVisible();
      }
    });
  }
});
