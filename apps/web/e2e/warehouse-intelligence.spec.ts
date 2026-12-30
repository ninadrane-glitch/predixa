import { expect, test } from "@playwright/test";

test.describe("Warehouse Intelligence (/app/warehouse-intelligence)", () => {
  test("redirects unauthenticated visitors from /app/warehouse-intelligence", async ({
    page,
  }) => {
    await page.goto("/app/warehouse-intelligence");
    await expect(page).toHaveURL(/\/login/);
  });

  test("displays warehouse KPIs, SKU comparison matrix, late-transfer feasibility warnings, and transfer lifecycle controls", async ({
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

    let draftCreated = false;
    let transferStatus: "DRAFT" | "IN_TRANSIT" | "RECEIVED" = "DRAFT";
    let effectiveQty = 140;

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
            { id: "wh-mum", code: "MUM-01", name: "Mumbai FC", isActive: true },
            { id: "wh-blr", code: "BLR-01", name: "Bengaluru FC", isActive: true },
          ],
          total: 2,
          page: 1,
          pageSize: 100,
          totalPages: 1,
        },
      }),
    );
    await page.route("**/api/v1/categories*", (route) =>
      route.fulfill({
        status: 200,
        json: [{ id: "cat-1", code: "CREAMS", name: "Creams" }],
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
            createdAt: "2026-12-17T10:00:00.000Z",
          },
        ],
      }),
    );

    await page.route("**/api/v1/warehouse-intelligence/dashboard", (route) =>
      route.fulfill({
        status: 200,
        json: {
          totalTransferOpportunities: 2,
          warehouses: [
            {
              warehouseId: "wh-mum",
              warehouseCode: "MUM-01",
              warehouseName: "Mumbai FC",
              city: "Mumbai",
              state: "MH",
              skuCount: 2,
              inventoryValueAmount: 30000,
              missingCostSkuCount: 1,
              availableUnits: 250,
              onHandUnits: 270,
              reservedUnits: 15,
              damagedUnits: 5,
              blockedUnits: 0,
              inTransitUnits: 0,
              totalDailyDemand: 10,
              unattributedDemandSkuCount: 0,
              stockCoverDays: 25,
              criticalSkuCount: 0,
              excessSkuCount: 1,
              inboundTransferOpportunityCount: 0,
              outboundSurplusOpportunityCount: 1,
              transferableSurplusUnits: 140,
            },
            {
              warehouseId: "wh-blr",
              warehouseCode: "BLR-01",
              warehouseName: "Bengaluru FC",
              city: "Bengaluru",
              state: "KA",
              skuCount: 1,
              inventoryValueAmount: 3000,
              missingCostSkuCount: 0,
              availableUnits: 20,
              onHandUnits: 25,
              reservedUnits: 5,
              damagedUnits: 0,
              blockedUnits: 0,
              inTransitUnits: 10,
              totalDailyDemand: 10,
              unattributedDemandSkuCount: 0,
              stockCoverDays: 2,
              criticalSkuCount: 1,
              excessSkuCount: 0,
              inboundTransferOpportunityCount: 1,
              outboundSurplusOpportunityCount: 0,
              transferableSurplusUnits: 0,
            },
          ],
        },
      }),
    );

    await page.route("**/api/v1/warehouse-intelligence/comparison*", (route) =>
      route.fulfill({
        status: 200,
        json: {
          items: [
            {
              skuId: "sku-1",
              skuCode: "CREAM-50G",
              skuName: "Barrier Cream 50g",
              categoryId: "cat-1",
              categoryName: "Creams",
              warehouseId: "wh-blr",
              warehouseCode: "BLR-01",
              warehouseName: "Bengaluru FC",
              onHandQty: 25,
              reservedQty: 5,
              damagedQty: 0,
              blockedQty: 0,
              availableQty: 20,
              inTransitQty: 10,
              forecastDailyDemand: 10,
              stockCoverDays: 2,
              safetyStockQty: 60,
              eligibleInboundQty: 10,
              targetStockQty: 190,
              projectedShortageQty: 160,
              transferableSurplusQty: 0,
              riskLabel: "CRITICAL",
              timePhasedStockoutDate: "2026-12-20",
              excessUnits: 0,
              unitCost: 150,
              inventoryValueAmount: 3000,
              isTransferOutAllowed: true,
              minTransferReserveUnits: 0,
              committedOutboundTransferQty: 0,
            },
          ],
          total: 1,
          page: 1,
          pageSize: 100,
          totalPages: 1,
        },
      }),
    );

    await page.route("**/api/v1/warehouse-intelligence/lanes", (route) =>
      route.fulfill({
        status: 200,
        json: [
          {
            id: "lane-1",
            sourceWarehouseId: "wh-mum",
            sourceWarehouseCode: "MUM-01",
            sourceWarehouseName: "Mumbai FC",
            destinationWarehouseId: "wh-blr",
            destinationWarehouseCode: "BLR-01",
            destinationWarehouseName: "Bengaluru FC",
            transitDays: 2,
            transferCostPerUnit: 12,
            fixedTransferCost: 300,
            packSize: 10,
            minTransferQty: 10,
            isActive: true,
            notes: null,
            updatedAt: "2026-12-17T10:00:00.000Z",
          },
        ],
      }),
    );

    await page.route(
      /\/api\/v1\/warehouse-intelligence\/recommendations/,
      (route) => {
        const url = route.request().url();
        if (url.endsWith("/edit")) {
          effectiveQty = 120;
          return route.fulfill({ status: 200, json: { id: "rec-1", effectiveQty: 120 } });
        }
        if (url.endsWith("/approve")) {
          return route.fulfill({ status: 201, json: { id: "rec-1", workflowStatus: "APPROVED" } });
        }
        if (url.endsWith("/create-draft")) {
          draftCreated = true;
          return route.fulfill({
            status: 201,
            json: { id: "tr-1", transferNumber: "TRF-20261217-ABC", status: "DRAFT" },
          });
        }
        return route.fulfill({
          status: 200,
          json: {
            items: [
              {
                id: "rec-1",
                skuId: "sku-1",
                skuCode: "CREAM-50G",
                skuName: "Barrier Cream 50g",
                sourceWarehouseId: "wh-mum",
                sourceWarehouseCode: "MUM-01",
                sourceWarehouseName: "Mumbai FC",
                destinationWarehouseId: "wh-blr",
                destinationWarehouseCode: "BLR-01",
                destinationWarehouseName: "Bengaluru FC",
                priorityScore: 95,
                priorityBand: "CRITICAL",
                confidenceStatus: "AVAILABLE",
                workflowStatus: draftCreated ? "DRAFT_CREATED" : "PROPOSED",
                feasibilityStatus: "FEASIBLE_TIMELY",
                isFeasibleForImmediateShortage: true,
                feasibilityExplanation:
                  "FEASIBLE: Expected arrival on 2026-12-19 (2d transit) precedes stockout (2026-12-20).",
                recommendedQty: 140,
                editedQty: effectiveQty === 140 ? null : effectiveQty,
                effectiveQty,
                maxSafeTransferQty: 140,
                sourceAvailableBefore: 200,
                sourceAvailableAfter: 200 - effectiveQty,
                sourceSafetyStockBefore: 60,
                sourceSafetyStockAfter: 60,
                sourceCoverBeforeDays: 20,
                sourceCoverAfterDays: (200 - effectiveQty) / 10,
                destinationShortageQty: 160,
                destinationAvailableQty: 20,
                destinationEligibleInboundQty: 10,
                destinationTargetStockQty: 190,
                destinationStockoutDate: "2026-12-20",
                destinationDaysUntilStockout: 3,
                transitDays: 2,
                expectedArrivalDate: "2026-12-19",
                transferCostPerUnit: 12,
                fixedTransferCost: 300,
                estimatedTransferCost: 300 + effectiveQty * 12,
                supplierComparison: {
                  supplierId: "sup-1",
                  supplierName: "Bharat Formulations",
                  supplierLeadTimeDays: 10,
                  supplierExpectedArrivalDate: "2026-12-27",
                  supplierUnitCost: 150,
                  supplierPurchaseCostEstimate: effectiveQty * 150,
                  supplierMoqUnits: 50,
                  transferTransitDays: 2,
                  transferCostEstimate: 300 + effectiveQty * 12,
                  fasterOption: "TRANSFER",
                  leadTimeAdvantageDays: 8,
                  comparisonNote: "Transfer saves 8 day(s) vs supplier lead time.",
                },
                warnings: [],
                provenance: {
                  inputs: { transferableSurplus: 140 },
                  formulaOrRule: "transferableSurplus = max(0, avail - ss)",
                  assumptions: ["Advisory workflow only."],
                  sourceRecords: {},
                  calculatedAt: "2026-12-17T10:00:00.000Z",
                },
                assignedToUserId: null,
                assignedToName: null,
                stockTransferId: draftCreated ? "tr-1" : null,
                stockTransferNumber: draftCreated ? "TRF-20261217-ABC" : null,
                actions: [],
                calculatedAt: "2026-12-17T10:00:00.000Z",
              },
              {
                id: "rec-late",
                skuId: "sku-1",
                skuCode: "CREAM-50G",
                skuName: "Barrier Cream 50g",
                sourceWarehouseId: "wh-del",
                sourceWarehouseCode: "DEL-01",
                sourceWarehouseName: "Delhi Remote FC",
                destinationWarehouseId: "wh-blr",
                destinationWarehouseCode: "BLR-01",
                destinationWarehouseName: "Bengaluru FC",
                priorityScore: 42,
                priorityBand: "MEDIUM",
                confidenceStatus: "AVAILABLE",
                workflowStatus: "PROPOSED",
                feasibilityStatus: "LATE_FOR_SHORTAGE",
                isFeasibleForImmediateShortage: false,
                feasibilityExplanation:
                  "INFEASIBLE FOR IMMEDIATE SHORTAGE: Expected transfer arrival on 2026-12-25 (8d transit) occurs AFTER projected destination stockout on 2026-12-20.",
                recommendedQty: 20,
                editedQty: null,
                effectiveQty: 20,
                maxSafeTransferQty: 20,
                sourceAvailableBefore: 100,
                sourceAvailableAfter: 80,
                sourceSafetyStockBefore: 80,
                sourceSafetyStockAfter: 80,
                sourceCoverBeforeDays: 10,
                sourceCoverAfterDays: 8,
                destinationShortageQty: 160,
                destinationAvailableQty: 20,
                destinationEligibleInboundQty: 10,
                destinationTargetStockQty: 190,
                destinationStockoutDate: "2026-12-20",
                destinationDaysUntilStockout: 3,
                transitDays: 8,
                expectedArrivalDate: "2026-12-25",
                transferCostPerUnit: null,
                fixedTransferCost: null,
                estimatedTransferCost: null,
                supplierComparison: null,
                warnings: [
                  {
                    code: "TRANSFER_ARRIVES_AFTER_STOCKOUT",
                    message: "Arrives after projected stockout on 2026-12-20.",
                  },
                ],
                provenance: {
                  inputs: {},
                  formulaOrRule: "transferableSurplus",
                  assumptions: [],
                  sourceRecords: {},
                  calculatedAt: "2026-12-17T10:00:00.000Z",
                },
                assignedToUserId: null,
                assignedToName: null,
                stockTransferId: null,
                stockTransferNumber: null,
                actions: [],
                calculatedAt: "2026-12-17T10:00:00.000Z",
              },
            ],
            total: 2,
            page: 1,
            pageSize: 100,
            totalPages: 1,
          },
        });
      },
    );

    await page.route(/\/api\/v1\/warehouse-intelligence\/transfers/, (route) => {
      const url = route.request().url();
      if (url.endsWith("/dispatch")) {
        transferStatus = "IN_TRANSIT";
        return route.fulfill({ status: 201, json: { id: "tr-1", status: "IN_TRANSIT" } });
      }
      if (url.endsWith("/receipt")) {
        transferStatus = "RECEIVED";
        return route.fulfill({ status: 201, json: { id: "tr-1", status: "RECEIVED" } });
      }
      return route.fulfill({
        status: 200,
        json: {
          items: draftCreated
            ? [
                {
                  id: "tr-1",
                  transferNumber: "TRF-20261217-ABC",
                  status: transferStatus,
                  isAdvisoryOnly: true,
                  advisoryNotice:
                    "Advisory tracking workflow only — physical warehouse transfers and carrier dispatches are never executed automatically.",
                  sourceRecommendationId: "rec-1",
                  sourceWarehouseId: "wh-mum",
                  sourceWarehouseCode: "MUM-01",
                  sourceWarehouseName: "Mumbai FC",
                  destinationWarehouseId: "wh-blr",
                  destinationWarehouseCode: "BLR-01",
                  destinationWarehouseName: "Bengaluru FC",
                  assignedToUserId: "u1",
                  assignedToName: "Aarav Shah",
                  estimatedTransitDays: 2,
                  estimatedTransferCost: 1740,
                  requestedAt: "2026-12-17T10:00:00.000Z",
                  expectedArrivalDate: "2026-12-19",
                  approvedAt: "2026-12-17T10:01:00.000Z",
                  dispatchedAt:
                    transferStatus !== "DRAFT" ? "2026-12-17T10:05:00.000Z" : null,
                  receivedAt:
                    transferStatus === "RECEIVED" ? "2026-12-19T10:00:00.000Z" : null,
                  notes: null,
                  discrepancyNotes: null,
                  items: [
                    {
                      id: "line-1",
                      skuId: "sku-1",
                      skuCode: "CREAM-50G",
                      skuName: "Barrier Cream 50g",
                      recommendedQty: 140,
                      requestedQty: effectiveQty,
                      shippedQty: transferStatus !== "DRAFT" ? effectiveQty : 0,
                      receivedQty: transferStatus === "RECEIVED" ? effectiveQty : 0,
                      damagedQty: 0,
                      discrepancyQty: 0,
                      discrepancyReason: null,
                    },
                  ],
                  createdAt: "2026-12-17T10:00:00.000Z",
                  updatedAt: "2026-12-17T10:00:00.000Z",
                },
              ]
            : [],
          total: draftCreated ? 1 : 0,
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

    await page.getByRole("link", { name: "Warehouse Intelligence" }).click();
    await expect(page).toHaveURL(/\/app\/warehouse-intelligence/);

    // Dashboard & Comparison Matrix
    await expect(page.getByText("MUM-01").first()).toBeVisible();
    await expect(page.getByText("1 missing cost")).toBeVisible();
    await expect(page.getByText("CREAM-50G").first()).toBeVisible();
    // The warehouse chart renders as small multiples (units and SKU counts are
    // separate measures on separate scales), so there is more than one plot.
    // Matches the convention already used in excess-inventory.spec.ts.
    await expect(
      page.locator(".recharts-responsive-container").first(),
    ).toBeVisible();

    // Transfer Recommendations tab: verify timely & late labels + edit + approve + draft
    await page.getByRole("button", { name: /Transfer Recommendations/i }).click();
    await expect(
      page.getByText("Late (Infeasible for Immediate Shortage)"),
    ).toBeVisible();
    await expect(page.getByText(/Safety Stock Before\/After/)).toBeVisible();

    await page.fill("#edit-rec-qty", "120");
    await page.click('button:has-text("Save Qty")');
    await page.click('button:has-text("Approve")');
    await page.click('button:has-text("Create Transfer Draft")');

    // Transfer Drafts tab: dispatch and receipt workflow
    await page.getByRole("button", { name: /Transfer Drafts & Tracking/i }).click();
    await expect(page.getByText("TRF-20261217-ABC").first()).toBeVisible();
    await page.click('button:has-text("Mark Dispatched")');
    await expect(
      page.getByText("Dispatched (In Transit)").first(),
    ).toBeVisible();
    await page.click('button:has-text("Record Receipt")');
    await expect(page.getByText("Received", { exact: true }).first()).toBeVisible();
  });
});
