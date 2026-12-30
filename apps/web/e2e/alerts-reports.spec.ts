import { expect, test } from "@playwright/test";

test.describe("Alerts & Operational Reports (/app/alerts and /app/reports)", () => {
  test("redirects unauthenticated visitors from /app/alerts and /app/reports", async ({
    page,
  }) => {
    await page.goto("/app/alerts");
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/app/reports");
    await expect(page).toHaveURL(/\/login/);
  });

  test("renders alerts center with in-app notice and renders reports + monitoring", async ({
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

    await page.route("**/api/v1/auth/csrf", (route) =>
      route.fulfill({ status: 200, json: { csrfToken: "csrf-123" } }),
    );
    await page.route("**/api/v1/auth/me", (route) =>
      route.fulfill({ status: 200, json: { user: ownerUser } }),
    );
    await page.route("**/api/v1/warehouses*", (route) =>
      route.fulfill({
        status: 200,
        json: { items: [], total: 0, page: 1, pageSize: 100, totalPages: 1 },
      }),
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
    await page.route("**/api/v1/alerts/summary", (route) =>
      route.fulfill({
        status: 200,
        json: {
          totalOpen: 1,
          totalAcknowledged: 0,
          totalResolved: 0,
          totalDismissed: 0,
          criticalOpen: 1,
          highOpen: 0,
          externalNotificationsEnabled: false,
          externalNotificationsNotice:
            "In-app alerts only. External email, SMS, and WhatsApp channels remain disabled.",
        },
      }),
    );
    await page.route("**/api/v1/alerts?*", (route) =>
      route.fulfill({
        status: 200,
        json: {
          items: [
            {
              id: "al-1",
              organizationId: "org-1",
              issueKey: "ALERT:CRITICAL_STOCKOUT:sku-1:wh-1",
              alertType: "CRITICAL_STOCKOUT",
              severity: "CRITICAL",
              status: "OPEN",
              skuId: "sku-1",
              skuCode: "SERUM-10",
              skuName: "Serum",
              warehouseId: "wh-1",
              warehouseCode: "MUM-01",
              warehouseName: "Mumbai FC",
              supplierId: null,
              supplierName: null,
              purchaseOrderId: null,
              purchaseOrderNumber: null,
              assignedToUserId: null,
              assignedToName: null,
              acknowledgedByName: null,
              acknowledgedAt: null,
              resolvedByName: null,
              resolvedAt: null,
              dismissedReason: null,
              reopenedCount: 0,
              message: "Critical stockout risk for SERUM-10 at MUM-01",
              recommendedAction: "Expedite PO.",
              evidence: { daysUntilStockout: 2 },
              sourceData: {},
              relatedPath: "/app/stockout-intelligence/sku-1",
              actions: [],
              lastEvaluatedAt: "2026-12-18T10:00:00.000Z",
              createdAt: "2026-12-18T10:00:00.000Z",
              updatedAt: "2026-12-18T10:00:00.000Z",
            },
          ],
          total: 1,
          page: 1,
          pageSize: 20,
          totalPages: 1,
        },
      }),
    );

    await page.goto("/app/alerts");
    await expect(
      page.getByText(/In-app alerts only/),
    ).toBeVisible();
    await expect(
      page.getByText("Critical stockout risk for SERUM-10 at MUM-01").first(),
    ).toBeVisible();

    await page.route("**/api/v1/reports/definitions", (route) =>
      route.fulfill({
        status: 200,
        json: [
          {
            reportType: "INVENTORY_HEALTH",
            title: "Inventory Health",
            description: "Stock position & cover",
            primaryRoute: "/app/dashboard",
            columns: [{ key: "skuCode", label: "SKU Code" }],
          },
        ],
      }),
    );
    await page.route("**/api/v1/reports/monitoring", (route) =>
      route.fulfill({
        status: 200,
        json: {
          generatedAt: "2026-12-18T10:00:00.000Z",
          lastSuccessfulInventoryImportAt: "2026-12-18T08:00:00.000Z",
          lastSuccessfulInventoryImportFile: "stock.csv",
          lastSalesDate: "2026-12-17",
          lastInventorySnapshotAt: "2026-12-18T08:00:00.000Z",
          failedImportsCount: 0,
          recentFailedImports: [],
          staleDatasets: [],
          unresolvedMappingIssues: {
            unmappedSkuAliases: 1,
            unmappedWarehouseAliases: 0,
            openReconciliationConflicts: 2,
          },
          backgroundQueueHealth: {
            status: "UNAVAILABLE",
            queues: [],
            note: "Synchronous API mode",
          },
        },
      }),
    );
    await page.route("**/api/v1/reports/INVENTORY_HEALTH/preview?*", (route) =>
      route.fulfill({
        status: 200,
        json: {
          reportType: "INVENTORY_HEALTH",
          title: "Inventory Health",
          description: "Stock position & cover",
          generatedAt: "2026-12-18T10:00:00.000Z",
          organizationName: "Kaya Botanics",
          currencyCode: "INR",
          timezone: "Asia/Kolkata",
          dataDates: {
            latestInventorySnapshotAt: "2026-12-18T08:00:00.000Z",
            latestSalesDate: "2026-12-17",
            lastCalculationRunAt: "2026-12-18T09:00:00.000Z",
          },
          filtersApplied: {},
          columns: [{ key: "skuCode", label: "SKU Code" }],
          rows: [{ skuCode: "SERUM-10" }],
          totalRows: 1,
          page: 1,
          pageSize: 25,
          totalPages: 1,
        },
      }),
    );

    await page.goto("/app/reports");
    await expect(page.getByText("Pipeline & Dataset Monitoring")).toBeVisible();
    await expect(page.getByText("SERUM-10")).toBeVisible();
  });
});
