import { expect, test } from "@playwright/test";

test.describe("Central Recommendation Engine (/app/recommendations)", () => {
  test("redirects unauthenticated visitors from /app/recommendations", async ({
    page,
  }) => {
    await page.goto("/app/recommendations");
    await expect(page).toHaveURL(/\/login/);
  });

  test("renders prioritized recommendations, shows deterministic evidence, and supports lifecycle actions", async ({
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

    const baseRec = {
      id: "rec-1",
      organizationId: "org-1",
      type: "PURCHASE_ORDER",
      issueKey: "PURCHASE:sku-1:wh-1",
      version: 1,
      priorityScore: 90,
      priorityBand: "CRITICAL",
      priorityReason:
        "Urgency 35/40 (Stockout in 4d <= 10d lead time) + Feasibility 20/20 + Exposure 20/25 (INR 40000) + 15/15 = 90/100 [CRITICAL].",
      confidenceStatus: "AVAILABLE",
      lifecycleStatus: "NEW",
      workflowStatus: "PROPOSED",
      skuId: "sku-1",
      skuCode: "SERUM-10",
      skuName: "Vitamin C Serum",
      productName: "Vitamin C Serum",
      warehouseId: "wh-1",
      warehouseCode: "MUM-01",
      warehouseName: "Mumbai FC",
      sourceWarehouseId: null,
      sourceWarehouseCode: null,
      supplierId: "sup-1",
      supplierName: "Botanics Mfg",
      assignedToUserId: null,
      assignedToName: null,
      currentCondition: "Available 40 units; 4d stock cover before inbound PO.",
      recommendedAction: "Raise advisory PO draft for 200 units (MOQ 50).",
      recommendedQty: 200,
      editedQty: null,
      effectiveQty: 200,
      financialImpactAmount: 40000,
      currencyCode: "INR",
      summary: "Purchase 200 units of SERUM-10 for MUM-01",
      ruleVersion: "calc-engine-v1",
      dataFreshness: {
        latestInventoryAt: "2026-12-18T09:00:00.000Z",
        latestSalesDate: "2026-12-17",
        evaluatedAt: "2026-12-18T10:00:00.000Z",
      },
      warnings: [],
      latestEvidence: {
        inputs: { availableQty: 40, targetStockQty: 240, moqUnits: 50 },
        formulaOrRule: "netRequirement = max(0, targetStock - available - inbound)",
        assumptions: ["Lead time 10 days from primary supplier"],
        sourceRecords: { supplierSku: ["ss-1"] },
        calculatedAt: "2026-12-18T10:00:00.000Z",
      },
      evidenceHistory: [
        {
          id: "ev-1",
          version: 1,
          formulaOrRule: "netRequirement = max(0, targetStock - available - inbound)",
          inputsJson: { availableQty: 40, targetStockQty: 240 },
          assumptionsJson: ["Lead time 10 days from primary supplier"],
          sourceRecordsJson: { supplierSku: ["ss-1"] },
          calculatedAt: "2026-12-18T10:00:00.000Z",
        },
      ],
      actions: [
        {
          id: "act-1",
          status: "PROPOSED",
          actorName: "Aarav Shah",
          note: "Generated from central decision engine",
          actedAt: "2026-12-18T10:00:00.000Z",
        },
      ],
      calculatedAt: "2026-12-18T10:00:00.000Z",
      createdAt: "2026-12-18T10:00:00.000Z",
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
    await page.route("**/api/v1/organizations/members", (route) =>
      route.fulfill({
        status: 200,
        json: [
          {
            id: "mem-1",
            userId: "u1",
            email: "owner@brand.in",
            fullName: "Aarav Shah",
            role: "OWNER",
            isActive: true,
            createdAt: "2026-12-18T09:00:00.000Z",
          },
        ],
      }),
    );
    await page.route("**/api/v1/recommendations?*", (route) =>
      route.fulfill({
        status: 200,
        json: {
          items: [baseRec],
          total: 1,
          page: 1,
          pageSize: 20,
          totalPages: 1,
        },
      }),
    );
    await page.route("**/api/v1/recommendations/rec-1/approve", (route) =>
      route.fulfill({
        status: 201,
        json: {
          ...baseRec,
          lifecycleStatus: "APPROVED",
          workflowStatus: "APPROVED",
        },
      }),
    );

    await page.goto("/app/recommendations");

    await expect(
      page.getByText("Purchase 200 units of SERUM-10 for MUM-01").first(),
    ).toBeVisible();
    await expect(
      page.getByText(/Urgency 35\/40.*CRITICAL/),
    ).toBeVisible();
    await expect(
      page.getByText("Decision Support Only:"),
    ).toBeVisible();

    await page.getByRole("button", { name: "Approve" }).click();
    await expect(page.getByText("Approved recommendation.")).toBeVisible();
  });
});
