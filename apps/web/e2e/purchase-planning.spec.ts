import { expect, test } from "@playwright/test";

test.describe("Purchase Planning (/app/purchase-planning)", () => {
  test("redirects unauthenticated visitors from /app/purchase-planning", async ({
    page,
  }) => {
    await page.goto("/app/purchase-planning");
    await expect(page).toHaveURL(/\/login/);
  });

  test("renders MOQ/MOV adjustments, supplier comparison, PO draft creation, confirmation, dispatch, and receipt recording", async ({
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

    let selectedSupplier = "sup-a";
    let poCreated = false;
    let poStatus: "UNCONFIRMED" | "CONFIRMED" | "FULLY_RECEIVED" = "UNCONFIRMED";
    let poStage: "DRAFT" | "RAISED" | "SUPPLIER_CONFIRMED" | "DISPATCHED" | "FULLY_RECEIVED" = "DRAFT";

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
            { id: "wh-1", code: "BLR-01", name: "Bengaluru FC", isActive: true },
          ],
          total: 1,
          page: 1,
          pageSize: 100,
          totalPages: 1,
        },
      }),
    );

    await page.route(/\/api\/v1\/purchase-planning\/recommendations/, (route) => {
      const url = route.request().url();
      if (url.endsWith("/change-supplier")) {
        selectedSupplier = "sup-b";
        return route.fulfill({
          status: 201,
          json: { id: "rec-1", supplierCode: "SUP-BETA" },
        });
      }
      if (url.endsWith("/approve")) {
        return route.fulfill({
          status: 201,
          json: { id: "rec-1", workflowStatus: "APPROVED" },
        });
      }
      if (url.endsWith("/create-po-draft")) {
        poCreated = true;
        return route.fulfill({
          status: 201,
          json: { id: "po-1", poNumber: "PO-20261217-XYZ", status: "UNCONFIRMED" },
        });
      }

      const activeIsBeta = selectedSupplier === "sup-b";
      return route.fulfill({
        status: 200,
        json: {
          items: [
            {
              id: "rec-1",
              skuId: "sku-1",
              skuCode: "SERUM-30ML",
              skuName: "Vitamin C Serum 30ml",
              productName: "Vitamin C Serum",
              warehouseId: "wh-1",
              warehouseCode: "BLR-01",
              warehouseName: "Bengaluru FC",
              supplierId: activeIsBeta ? "sup-b" : "sup-a",
              supplierCode: activeIsBeta ? "SUP-BETA" : "SUP-ALPHA",
              supplierName: activeIsBeta ? "Beta Formulators" : "Alpha Labs",
              priorityScore: 85,
              priorityBand: "CRITICAL",
              confidenceStatus: "AVAILABLE",
              workflowStatus: poCreated ? "DRAFT_CREATED" : "PROPOSED",
              availableQty: 30,
              forecastDailyDemand: 10,
              stockCoverDays: 3,
              leadTimeDays: activeIsBeta ? 5 : 10,
              actualAvgLeadTimeDays: activeIsBeta ? null : 9,
              delayedOpenPoCount: activeIsBeta ? 0 : 1,
              safetyStockQty: 50,
              reorderPointQty: 150,
              targetStockQty: activeIsBeta ? 120 : 170,
              eligibleInboundPoQty: 50,
              eligibleInboundTransferQty: 20,
              totalEligibleInboundQty: 70,
              baseNetRequirementQty: activeIsBeta ? 20 : 70,
              moqUnits: activeIsBeta ? 20 : 50,
              orderMultiple: activeIsBeta ? 10 : 25,
              minOrderValue: activeIsBeta ? null : 8000,
              recommendedQty: activeIsBeta ? 20 : 100,
              editedQty: null,
              effectiveQty: activeIsBeta ? 20 : 100,
              unitCost: activeIsBeta ? 120 : 100,
              currencyCode: "INR",
              estimatedPurchaseValue: activeIsBeta ? 2400 : 10000,
              expectedArrivalDate: activeIsBeta ? "2026-12-22" : "2026-12-27",
              recommendedOrderByDate: "2026-12-17",
              adjustmentSteps: activeIsBeta
                ? ["Base net requirement: 20 units."]
                : [
                    "Base net requirement: 70 units.",
                    "Applied supplier order multiple (25): rounded up from 70 to 75.",
                    "Applied Minimum Order Value (8000 INR at 100/unit): bumped from 75 to 100 units.",
                  ],
              supplierCandidates: [
                {
                  supplierId: "sup-a",
                  supplierCode: "SUP-ALPHA",
                  supplierName: "Alpha Labs",
                  supplierSkuId: "ss-a",
                  isPrimary: true,
                  leadTimeDays: 10,
                  actualAvgLeadTimeDays: 9,
                  actualReceiptSamplesCount: 3,
                  delayedOpenPoCount: 1,
                  unitCost: 100,
                  currencyCode: "INR",
                  moqUnits: 50,
                  orderMultiple: 25,
                  minOrderValue: 8000,
                  targetStockQty: 170,
                  reorderPointQty: 150,
                  baseNetRequirementQty: 70,
                  suggestedQty: 100,
                  adjustmentSteps: [],
                  expectedArrivalDate: "2026-12-27",
                  recommendedOrderByDate: "2026-12-17",
                  arrivesBeforeStockout: false,
                  estimatedPurchaseValue: 10000,
                  warnings: [],
                },
                {
                  supplierId: "sup-b",
                  supplierCode: "SUP-BETA",
                  supplierName: "Beta Formulators",
                  supplierSkuId: "ss-b",
                  isPrimary: false,
                  leadTimeDays: 5,
                  actualAvgLeadTimeDays: null,
                  actualReceiptSamplesCount: 0,
                  delayedOpenPoCount: 0,
                  unitCost: 120,
                  currencyCode: "INR",
                  moqUnits: 20,
                  orderMultiple: 10,
                  minOrderValue: null,
                  targetStockQty: 120,
                  reorderPointQty: 100,
                  baseNetRequirementQty: 20,
                  suggestedQty: 20,
                  adjustmentSteps: [],
                  expectedArrivalDate: "2026-12-22",
                  recommendedOrderByDate: "2026-12-17",
                  arrivesBeforeStockout: true,
                  estimatedPurchaseValue: 2400,
                  warnings: [],
                },
              ],
              warnings: [],
              provenance: {
                inputs: {},
                formulaOrRule: "net = max(0, target - avail - inbound)",
                assumptions: [],
                sourceRecords: {},
                calculatedAt: "2026-12-17T10:00:00.000Z",
              },
              purchaseOrderId: poCreated ? "po-1" : null,
              purchaseOrderNumber: poCreated ? "PO-20261217-XYZ" : null,
              actions: [],
              calculatedAt: "2026-12-17T10:00:00.000Z",
            },
          ],
          total: 1,
          page: 1,
          pageSize: 100,
          totalPages: 1,
        },
      });
    });

    await page.route(/\/api\/v1\/purchase-planning\/purchase-orders/, (route) => {
      const url = route.request().url();
      if (url.endsWith("/mark-raised")) {
        poStage = "RAISED";
        return route.fulfill({ status: 201, json: { id: "po-1" } });
      }
      if (url.endsWith("/confirm")) {
        poStatus = "CONFIRMED";
        poStage = "SUPPLIER_CONFIRMED";
        return route.fulfill({ status: 201, json: { id: "po-1" } });
      }
      if (url.endsWith("/dispatch")) {
        poStage = "DISPATCHED";
        return route.fulfill({ status: 201, json: { id: "po-1" } });
      }
      if (url.endsWith("/receipt")) {
        poStatus = "FULLY_RECEIVED";
        poStage = "FULLY_RECEIVED";
        return route.fulfill({ status: 201, json: { id: "po-1" } });
      }
      return route.fulfill({
        status: 200,
        json: {
          items: poCreated
            ? [
                {
                  id: "po-1",
                  poNumber: "PO-20261217-XYZ",
                  status: poStatus,
                  workflowStage: poStage,
                  isAdvisoryOnly: true,
                  advisoryNotice:
                    "Advisory internal PO tracking only — orders are never transmitted automatically and only recorded receipts update on-hand stock.",
                  isOverdue: false,
                  supplierId: "sup-b",
                  supplierCode: "SUP-BETA",
                  supplierName: "Beta Formulators",
                  destinationWarehouseId: "wh-1",
                  destinationWarehouseCode: "BLR-01",
                  destinationWarehouseName: "Bengaluru FC",
                  orderDate: "2026-12-17",
                  expectedDeliveryDate: "2026-12-22",
                  markedRaisedAt:
                    poStage !== "DRAFT" ? "2026-12-17T10:02:00.000Z" : null,
                  confirmedAt:
                    poStatus !== "UNCONFIRMED"
                      ? "2026-12-17T10:05:00.000Z"
                      : null,
                  dispatchedAt:
                    poStage === "DISPATCHED" || poStage === "FULLY_RECEIVED"
                      ? "2026-12-17T10:10:00.000Z"
                      : null,
                  notes: null,
                  totalOrderedQty: 20,
                  totalReceivedQty: poStatus === "FULLY_RECEIVED" ? 20 : 0,
                  totalOpenQty: poStatus === "FULLY_RECEIVED" ? 0 : 20,
                  estimatedTotalValue: 2400,
                  currencyCode: "INR",
                  items: [
                    {
                      id: "poi-1",
                      skuId: "sku-1",
                      skuCode: "SERUM-30ML",
                      skuName: "Vitamin C Serum 30ml",
                      recommendedQty: 20,
                      orderedQty: 20,
                      receivedQty: poStatus === "FULLY_RECEIVED" ? 20 : 0,
                      cancelledQty: 0,
                      openQty: poStatus === "FULLY_RECEIVED" ? 0 : 20,
                      unitCost: 120,
                      adjustmentNotes: null,
                    },
                  ],
                  receipts: [],
                },
              ]
            : [],
          total: poCreated ? 1 : 0,
          page: 1,
          pageSize: 100,
          totalPages: 1,
        },
      });
    });

    await page.goto("/login");
    await page.getByLabel(/Work Email/i).fill("owner@brand.in");
    await page.getByLabel(/Password/i).fill("OwnerPassword!2026");
    await page.getByRole("button", { name: "Sign in" }).click();

    await page.getByRole("link", { name: "Purchase Planning" }).click();
    await expect(page).toHaveURL(/\/app\/purchase-planning/);

    await expect(page.getByText("SERUM-30ML").first()).toBeVisible();
    await expect(page.getByText(/Minimum Order Value/).first()).toBeVisible();

    // Switch to Beta Formulators, Approve, and Create PO Draft
    await page.click('button:has-text("Use Supplier")');
    await expect(page.getByText("Beta Formulators").first()).toBeVisible();
    await page.click('button:has-text("Approve")');
    await page.click('button:has-text("Create PO Draft")');

    // PO Lifecycle workflow
    await expect(page.getByText("PO-20261217-XYZ").first()).toBeVisible();
    await page.click('button:has-text("Mark Raised")');
    await page.click('button:has-text("Record Supplier Confirmation")');
    await page.click('button:has-text("Mark Dispatched")');
    await page.click('button:has-text("Record Receipt")');
    await expect(page.getByText("Fully Received").first()).toBeVisible();
  });
});
