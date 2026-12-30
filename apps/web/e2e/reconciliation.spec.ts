import { expect, test } from "@playwright/test";

test.describe("Reconciliation Workbench (/app/reconciliation)", () => {
  test("redirects unauthenticated visitors from /app/reconciliation to /login", async ({
    page,
  }) => {
    await page.goto("/app/reconciliation");
    await expect(page).toHaveURL(/\/login/);
  });

  test("reviews pending SKU/warehouse aliases, configures source rules, and resolves conflicting snapshots with provenance", async ({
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

    let skuConfirmed = false;
    let conflictResolved = false;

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

    await page.route("**/api/v1/skus*", (route) =>
      route.fulfill({
        status: 200,
        json: {
          items: [
            {
              id: "sku-1",
              skuCode: "SERUM-30ML",
              name: "Vitamin C Serum 30ml",
              uom: "UNIT",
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

    await page.route("**/api/v1/warehouses*", (route) =>
      route.fulfill({
        status: 200,
        json: {
          items: [
            {
              id: "wh-1",
              code: "BLR-01",
              name: "Bengaluru Hub",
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

    await page.route("**/api/v1/imports*", (route) =>
      route.fulfill({
        status: 200,
        json: { items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 },
      }),
    );

    await page.route("**/api/v1/reconciliation/sources", (route) =>
      route.fulfill({
        status: 200,
        json: [
          {
            id: "src-u",
            code: "UNICOMMERCE",
            name: "Unicommerce WMS",
            type: "UNICOMMERCE",
            isActive: true,
          },
          {
            id: "src-a",
            code: "AMAZON_IN",
            name: "Amazon India",
            type: "AMAZON_IN",
            isActive: true,
          },
        ],
      }),
    );

    await page.route("**/api/v1/reconciliation/sku-aliases*", (route) =>
      route.fulfill({
        status: 200,
        json: {
          items: [
            {
              id: "alias-1",
              skuId: "sku-1",
              internalSkuCode: "SERUM-30ML",
              internalSkuName: "Vitamin C Serum 30ml",
              externalCode: "AMZ-GLOW-30",
              externalName: "Vitamin C Serum 30ml Glow",
              sourceSystemId: "src-a",
              sourceSystemCode: "AMAZON_IN",
              sourceSystemName: "Amazon India",
              sourceSystemType: "AMAZON_IN",
              channel: "AMAZON",
              status: skuConfirmed ? "CONFIRMED" : "PENDING_CONFIRMATION",
              mappingMethod: "NAME_CANDIDATE",
              confidence: skuConfirmed ? "HIGH" : "MEDIUM",
              confidenceScore: skuConfirmed ? 1 : 0.85,
              notes: null,
              confirmedAt: skuConfirmed ? "2026-12-17T10:02:00.000Z" : null,
              updatedAt: "2026-12-17T10:02:00.000Z",
              createdAt: "2026-12-17T10:00:00.000Z",
            },
          ],
          total: 1,
          page: 1,
          pageSize: 50,
          totalPages: 1,
        },
      }),
    );

    await page.route("**/api/v1/reconciliation/sku-aliases/alias-1", (route) => {
      skuConfirmed = true;
      return route.fulfill({
        status: 200,
        json: {
          id: "alias-1",
          status: "CONFIRMED",
        },
      });
    });

    await page.route("**/api/v1/reconciliation/warehouse-aliases*", (route) =>
      route.fulfill({
        status: 200,
        json: {
          items: [
            {
              id: "wh-al-1",
              warehouseId: "wh-1",
              internalWarehouseCode: "BLR-01",
              internalWarehouseName: "Bengaluru Hub",
              externalCode: "BOM5-FBA",
              externalName: "Amazon Bengaluru FC North",
              sourceSystemId: "src-a",
              sourceSystemCode: "AMAZON_IN",
              sourceSystemName: "Amazon India",
              sourceSystemType: "AMAZON_IN",
              status: "CONFIRMED",
              mappingMethod: "MANUAL",
              confidence: "HIGH",
              confidenceScore: 1,
              notes: null,
              confirmedAt: "2026-12-17T10:00:00.000Z",
              updatedAt: "2026-12-17T10:00:00.000Z",
              createdAt: "2026-12-17T10:00:00.000Z",
            },
          ],
          total: 1,
          page: 1,
          pageSize: 50,
          totalPages: 1,
        },
      }),
    );

    await page.route("**/api/v1/reconciliation/source-rules", (route) =>
      route.fulfill({ status: 200, json: [] }),
    );

    await page.route("**/api/v1/reconciliation/conflicts*", (route) =>
      route.fulfill({
        status: 200,
        json: {
          items: [
            {
              id: "conf-1",
              skuId: "sku-1",
              skuCode: "SERUM-30ML",
              skuName: "Vitamin C Serum 30ml",
              warehouseId: "wh-1",
              warehouseCode: "BLR-01",
              warehouseName: "Bengaluru Hub",
              status: conflictResolved ? "RESOLVED_MANUALLY" : "OPEN",
              conflictHash: "hash-1",
              candidates: [
                {
                  snapshotId: "snap-u",
                  sourceSystemId: "src-u",
                  sourceSystemCode: "UNICOMMERCE",
                  sourceSystemName: "Unicommerce WMS",
                  sourceSystemType: "UNICOMMERCE",
                  snapshotAt: "2026-12-17T08:00:00.000Z",
                  effectiveSnapshotAt: "2026-12-17T08:00:00.000Z",
                  snapshotTimezone: "Asia/Kolkata",
                  importJobId: null,
                  ruleId: null,
                  rulePriority: 100,
                  isPrimaryRule: false,
                  poolRelationship: "OVERLAPPING_POOL",
                  onHandQty: 100,
                  reservedQty: 10,
                  damagedQty: 0,
                  blockedQty: 0,
                  availableQty: 90,
                  inTransitQty: 12,
                  interpretedAvailableQty: 90,
                  warnings: [],
                },
                {
                  snapshotId: "snap-a",
                  sourceSystemId: "src-a",
                  sourceSystemCode: "AMAZON_IN",
                  sourceSystemName: "Amazon India",
                  sourceSystemType: "AMAZON_IN",
                  snapshotAt: "2026-12-17T07:30:00.000Z",
                  effectiveSnapshotAt: "2026-12-17T07:30:00.000Z",
                  snapshotTimezone: "Asia/Kolkata",
                  importJobId: null,
                  ruleId: null,
                  rulePriority: 100,
                  isPrimaryRule: false,
                  poolRelationship: "OVERLAPPING_POOL",
                  onHandQty: null,
                  reservedQty: null,
                  damagedQty: null,
                  blockedQty: null,
                  availableQty: 72,
                  inTransitQty: null,
                  interpretedAvailableQty: 72,
                  warnings: [],
                },
              ],
              selectedSourceSystemId: conflictResolved ? "src-u" : null,
              selectedSnapshotId: conflictResolved ? "snap-u" : null,
              manualOverrideAvailableQty: null,
              resolutionReason: conflictResolved
                ? "Verified physical count"
                : null,
              resolvedAt: conflictResolved
                ? "2026-12-17T10:05:00.000Z"
                : null,
              updatedAt: "2026-12-17T10:05:00.000Z",
            },
          ],
          total: 1,
          page: 1,
          pageSize: 50,
          totalPages: 1,
        },
      }),
    );

    await page.route("**/api/v1/reconciliation/conflicts/conf-1/resolve", (route) => {
      conflictResolved = true;
      return route.fulfill({
        status: 201,
        json: { id: "conf-1", status: "RESOLVED_MANUALLY" },
      });
    });

    await page.route("**/api/v1/reconciliation/positions*", (route) =>
      route.fulfill({
        status: 200,
        json: {
          items: [
            {
              id: "pos-1",
              skuId: "sku-1",
              skuCode: "SERUM-30ML",
              skuName: "Vitamin C Serum 30ml",
              warehouseId: "wh-1",
              warehouseCode: "BLR-01",
              warehouseName: "Bengaluru Hub",
              onHandQty: conflictResolved ? 100 : null,
              reservedQty: conflictResolved ? 10 : null,
              damagedQty: conflictResolved ? 0 : null,
              blockedQty: conflictResolved ? 0 : null,
              availableQty: conflictResolved ? 90 : null,
              inTransitQty: conflictResolved ? 12 : null,
              status: conflictResolved
                ? "MANUALLY_RESOLVED"
                : "CONFLICT_UNRESOLVED",
              authoritativeSourceSystemId: conflictResolved ? "src-u" : null,
              authoritativeSourceCode: conflictResolved ? "UNICOMMERCE" : null,
              authoritativeSourceName: conflictResolved
                ? "Unicommerce WMS"
                : null,
              authoritativeSnapshotId: conflictResolved ? "snap-u" : null,
              ruleExplanation: conflictResolved
                ? 'Operator manually selected "Unicommerce WMS": Verified physical count'
                : "Unresolved conflict between Unicommerce WMS (90) vs Amazon India (72).",
              provenance: {
                inputs: { selectedSource: "UNICOMMERCE" },
                formulaOrRule: "MANUAL_SOURCE_SELECTION",
                assumptions: [
                  "Overlapping quantities were not summed.",
                ],
                sourceRecords: { snapshots: ["snap-u"] },
                calculatedAt: "2026-12-17T10:05:00.000Z",
              },
              reconciledAt: "2026-12-17T10:05:00.000Z",
            },
          ],
          total: 1,
          page: 1,
          pageSize: 50,
          totalPages: 1,
        },
      }),
    );

    await page.route("**/api/v1/reconciliation/raw-records*", (route) =>
      route.fulfill({
        status: 200,
        json: { items: [], total: 0, page: 1, pageSize: 50, totalPages: 1 },
      }),
    );

    await page.goto("/login");
    await page.getByLabel(/Work Email/i).fill("owner@brand.in");
    await page.getByLabel(/Password/i).fill("Password!2026");
    await page.getByRole("button", { name: "Sign in" }).click();

    await page.getByRole("link", { name: "Reconciliation" }).click();
    await expect(page).toHaveURL(/\/app\/reconciliation/);

    // 1. Confirm pending candidate SKU alias
    await expect(page.getByText("Pending Confirmation")).toBeVisible();
    await page.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(page.getByText("Confirmed", { exact: true }).first()).toBeVisible();

    // 2. Check Warehouse Aliases tab preserves original source name
    await page.getByRole("button", { name: /Warehouse Aliases/i }).click();
    await expect(page.getByText("Amazon Bengaluru FC North")).toBeVisible();

    // 3. Check Source Ownership Rules form has required controls
    await page.getByRole("button", { name: "Source Ownership Rules" }).click();
    await expect(
      page.getByLabel(/Duplicate Pool Relationship/i),
    ).toBeVisible();
    await expect(
      page.getByLabel(/Snapshot Timezone/i),
    ).toBeVisible();

    // 4. Check Conflicts & Positions -> verify side-by-side competing sources & resolve
    await page.getByRole("button", { name: /Conflicts & Positions/i }).click();
    await expect(page.getByText("Avail: 90", { exact: true })).toBeVisible();
    await expect(page.getByText("Avail: 72", { exact: true })).toBeVisible();

    await page
      .getByPlaceholder("e.g. Cycle count confirmed WMS")
      .fill("Verified physical count");
    await page
      .getByRole("button", { name: "Accept Selected Source" })
      .click();

    await expect(page.getByText("Manually Resolved")).toBeVisible();
    await page.getByRole("button", { name: "Why Authoritative" }).click();
    await expect(page.getByText(/MANUAL_SOURCE_SELECTION/)).toBeVisible();
  });
});
