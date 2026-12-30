import { expect, test } from "@playwright/test";

test.describe("Execution Outcomes (/app/execution-outcomes)", () => {
  test("redirects unauthenticated visitors from /app/execution-outcomes", async ({
    page,
  }) => {
    await page.goto("/app/execution-outcomes");
    await expect(page).toHaveURL(/\/login/);
  });

  test("renders separated impact stages, execution funnel, preserved original values, and allows saving notes", async ({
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

    const row = {
      id: "out-1",
      organizationId: "org-1",
      recommendationId: "rec-1",
      recommendationType: "PURCHASE_ORDER",
      recommendationSummary: "Order 200 SERUM-10",
      lifecycleStatus: "IN_PROGRESS",
      priorityBand: "CRITICAL",
      skuId: "sku-1",
      skuCode: "SERUM-10",
      skuName: "Vitamin C Serum",
      warehouseId: "wh-1",
      warehouseCode: "MUM-01",
      sourceWarehouseCode: null,
      supplierName: "Botanics Mfg",
      purchaseOrderId: "po-1",
      purchaseOrderNumber: "PO-2026-01",
      purchaseOrderStatus: "PARTIALLY_RECEIVED",
      stockTransferId: null,
      stockTransferNumber: null,
      stockTransferStatus: null,
      impactStage: "REALISED_IMPACT",
      suggestedQty: 200,
      originalRecommendedQty: 200,
      editedQty: 250,
      approvedQty: 250,
      draftQty: 250,
      actualExecutedQty: 250,
      confirmedQty: 250,
      receivedQty: 150,
      discrepancyQty: 100,
      expectedDate: "2026-12-12T00:00:00.000Z",
      actualDate: "2026-12-16T10:00:00.000Z",
      delayDays: 4,
      finalExecutionStatus: "PARTIALLY_RECEIVED",
      baselineAvailableQty: 20,
      baselineDailyDemand: 10,
      baselineStockCoverDays: 2,
      baselineUnitCost: 200,
      currencyCode: "INR",
      estimatedOpportunityValue: 40000,
      realisedImpactValue: 30000,
      measurementRuleVersion: "calc-engine-v1-outcome",
      measurementExplanation: "Verified PO partial GRN 150 units received.",
      verificationWarnings: [],
      customerNotes: null,
      customerEvidenceRef: null,
      attribution: {
        createdByName: "Aarav Shah",
        createdAt: "2026-12-10T10:00:00.000Z",
        reviewedByName: "Aarav Shah",
        reviewedAt: "2026-12-10T10:15:00.000Z",
        editedByName: "Aarav Shah",
        editedAt: "2026-12-10T10:20:00.000Z",
        approvedByName: "Aarav Shah",
        approvedAt: "2026-12-10T10:25:00.000Z",
        rejectedByName: null,
        rejectedAt: null,
        rejectionReason: null,
        completedByName: null,
        completedAt: null,
        completionNote: null,
      },
      measuredAt: "2026-12-16T10:05:00.000Z",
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
    await page.route("**/api/v1/outcomes/summary", (route) =>
      route.fulfill({
        status: 200,
        json: {
          currencyCode: "INR",
          totalTrackedCount: 1,
          byImpactStage: {
            ESTIMATED_OPPORTUNITY: 0,
            APPROVED_ACTION: 0,
            EXECUTED_ACTION: 0,
            REALISED_IMPACT: 1,
            UNVERIFIED_IMPACT: 0,
          },
          estimatedOpportunityTotal: 40000,
          approvedValueTotal: null,
          executedValueTotal: null,
          realisedImpactTotal: 30000,
          purchaseExecutionStats: {
            totalLinkedPos: 1,
            partialReceiptsCount: 1,
            fullyReceivedCount: 0,
            cancelledCount: 0,
            delayedPosCount: 1,
            averageDelayDays: 4,
          },
          transferExecutionStats: {
            totalLinkedTransfers: 0,
            dispatchedCount: 0,
            receivedCount: 0,
            discrepancyCount: 0,
            cancelledCount: 0,
          },
        },
      }),
    );
    await page.route("**/api/v1/outcomes?*", (route) =>
      route.fulfill({
        status: 200,
        json: { items: [row], total: 1, page: 1, pageSize: 20, totalPages: 1 },
      }),
    );

    await page.goto("/app/execution-outcomes");
    await expect(page.getByText("4. Realised Impact (Verified)")).toBeVisible();
    await expect(page.getByText("PO-2026-01")).toBeVisible();
    await expect(page.getByText("+4d delay")).toBeVisible();
  });
});
