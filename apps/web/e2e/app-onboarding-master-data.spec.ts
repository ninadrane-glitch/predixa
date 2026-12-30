import { expect, test } from "@playwright/test";

test.describe("Authenticated App Shell & Route Protection", () => {
  test("redirects unauthenticated users from /app/* and /onboarding to /login", async ({
    page,
  }) => {
    for (const protectedPath of [
      "/app/dashboard",
      "/app/products",
      "/app/inventory/skus",
      "/app/warehouses",
      "/app/suppliers",
      "/app/settings",
      "/onboarding",
    ]) {
      await page.goto(protectedPath);
      await expect(page).toHaveURL(/\/login/);
    }
  });

  test("supports onboarding completion, navigation shell, and master data pages with API", async ({
    page,
  }) => {
    let onboardingCompleted = false;
    const mockUser = () => ({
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
        onboardingStep: onboardingCompleted ? 6 : 1,
        onboardingCompletedAt: onboardingCompleted ? "2026-12-17T10:00:00.000Z" : null,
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
          onboardingStep: onboardingCompleted ? 6 : 1,
          onboardingCompletedAt: onboardingCompleted ? "2026-12-17T10:00:00.000Z" : null,
        },
      ],
    });

    await page.route("**/api/v1/auth/csrf", (route) =>
      route.fulfill({ status: 200, json: { csrfToken: "csrf-123" } }),
    );
    await page.route("**/api/v1/auth/login", (route) =>
      route.fulfill({ status: 200, json: { user: mockUser(), csrfToken: "csrf-123" } }),
    );
    await page.route("**/api/v1/auth/me", (route) =>
      route.fulfill({ status: 200, json: { user: mockUser() } }),
    );
    await page.route("**/api/v1/onboarding", (route) =>
      route.fulfill({
        status: 200,
        json: {
          organizationId: "org-1",
          onboardingStep: 1,
          onboardingCompletedAt: null,
          businessProfile: {
            businessName: "Kaya Botanics",
            industry: "Personal Care",
            currencyCode: "INR",
            timezone: "Asia/Kolkata",
          },
          salesChannels: ["SHOPIFY"],
          warehouses: [],
          suppliers: [],
          planningPreferences: {
            defaultReviewPeriodDays: 7,
            targetStockCoverageDays: 30,
            defaultSafetyStockDays: 7,
            safetyStockMethod: "DAYS_OF_COVER",
          },
        },
      }),
    );
    await page.route("**/api/v1/onboarding/progress", (route) =>
      route.fulfill({ status: 200, json: { onboardingStep: 2 } }),
    );
    await page.route("**/api/v1/onboarding/complete", async (route) => {
      onboardingCompleted = true;
      await route.fulfill({
        status: 200,
        json: { onboardingStep: 6, onboardingCompletedAt: "2026-12-17T10:00:00.000Z" },
      });
    });
    await page.route("**/api/v1/organizations/current", (route) =>
      route.fulfill({
        status: 200,
        json: {
          id: "org-1",
          name: "Kaya Botanics",
          slug: "kaya-botanics",
          industry: "Personal Care",
          currencyCode: "INR",
          timezone: "Asia/Kolkata",
          salesChannels: ["SHOPIFY"],
          minHistoryDaysForForecast: 14,
          defaultSafetyStockDays: 7,
          defaultReviewPeriodDays: 7,
          targetStockCoverageDays: 30,
          safetyStockMethod: "DAYS_OF_COVER",
          excessCoverDaysThreshold: 90,
          slowMovingWindowDays: 60,
          onboardingCompletedAt: "2026-12-17T10:00:00.000Z",
        },
      }),
    );
    await page.route("**/api/v1/products*", (route) =>
      route.fulfill({
        status: 200,
        json: { items: [], total: 0, page: 1, pageSize: 15, totalPages: 1 },
      }),
    );
    await page.route("**/api/v1/categories*", (route) =>
      route.fulfill({ status: 200, json: [] }),
    );
    await page.route("**/api/v1/skus*", (route) =>
      route.fulfill({
        status: 200,
        json: { items: [], total: 0, page: 1, pageSize: 15, totalPages: 1 },
      }),
    );
    await page.route("**/api/v1/warehouses*", (route) =>
      route.fulfill({
        status: 200,
        json: { items: [], total: 0, page: 1, pageSize: 15, totalPages: 1 },
      }),
    );
    await page.route("**/api/v1/suppliers*", (route) =>
      route.fulfill({
        status: 200,
        json: { items: [], total: 0, page: 1, pageSize: 15, totalPages: 1 },
      }),
    );

    await page.goto("/login");
    await page.getByLabel(/Work Email/i).fill("owner@brand.in");
    await page.getByLabel(/Password/i).fill("Password!2026");
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/onboarding/);
    await page.getByRole("button", { name: /6\s*Create Workspace/i }).click();
    await page.getByRole("button", { name: "Launch Dashboard" }).click();

    await expect(page).toHaveURL(/\/app\/dashboard/);
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

    await page.getByRole("link", { name: "Stockout Intelligence" }).click();
    await expect(
      page.getByRole("heading", { name: /Stockout Intelligence/i }),
    ).toBeVisible();

    await page.getByRole("link", { name: "SKUs" }).click();
    await expect(page.getByRole("heading", { name: "SKU Catalog" })).toBeVisible();
  });
});
