import { expect, test } from "@playwright/test";

test.describe("AI Decision Assistant (/app/assistant)", () => {
  test("redirects unauthenticated visitors from /app/assistant", async ({
    page,
  }) => {
    await page.goto("/app/assistant");
    await expect(page).toHaveURL(/\/login/);
  });

  test("answers suggested questions from mocked deterministic tool responses with citations and timestamps", async ({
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

    const convDetail = {
      id: "conv-1",
      title: "Which SKU is likely to stock out first?",
      createdAt: "2026-12-18T10:00:00.000Z",
      updatedAt: "2026-12-18T10:00:00.000Z",
      messages: [
        {
          id: "m1",
          conversationId: "conv-1",
          role: "USER",
          content: "Which SKU is likely to stock out first?",
          intent: null,
          toolCalls: [],
          citations: [],
          supportingValues: [],
          recommendedAction: null,
          calculationExplanation: null,
          dataTimestamp: null,
          assumptions: [],
          warnings: [],
          providerUsed: null,
          createdAt: "2026-12-18T10:00:00.000Z",
        },
        {
          id: "m2",
          conversationId: "conv-1",
          role: "ASSISTANT",
          content: "SERUM-30 at MUM-01 is projected to stock out first (3d).",
          intent: "STOCKOUT_FIRST",
          toolCalls: [
            {
              toolName: "getStockoutRisksTool",
              argumentsSummary: { organizationId: "org-1" },
              recordCount: 1,
              dataTimestamp: "2026-12-18T09:50:00.000Z",
            },
          ],
          citations: [
            {
              entityType: "SKU",
              id: "sku-1",
              label: "SERUM-30 @ MUM-01",
              href: "/app/stockout-intelligence/sku-1",
            },
          ],
          supportingValues: [
            {
              label: "SERUM-30 (MUM-01)",
              value: "3d until stockout",
              context: "Avail: 30, Demand: 10.00/d",
            },
          ],
          recommendedAction: "Expedite replenishment for SERUM-30.",
          calculationExplanation: "available=30 / dailyDemand=10.00",
          dataTimestamp: "2026-12-18T09:50:00.000Z",
          assumptions: ["Lead time 10 days"],
          warnings: [],
          providerUsed: "deterministic-template",
          createdAt: "2026-12-18T10:00:01.000Z",
        },
      ],
    };

    await page.route("**/api/v1/auth/csrf", (route) =>
      route.fulfill({ status: 200, json: { csrfToken: "csrf-123" } }),
    );
    await page.route("**/api/v1/auth/me", (route) =>
      route.fulfill({ status: 200, json: { user: ownerUser } }),
    );
    await page.route("**/api/v1/assistant/suggested-questions", (route) =>
      route.fulfill({
        status: 200,
        json: [
          {
            id: "sq-1",
            intent: "STOCKOUT_FIRST",
            question: "Which SKU is likely to stock out first?",
            category: "Stockout Risk",
          },
        ],
      }),
    );
    await page.route("**/api/v1/assistant/conversations", (route) => {
      if (route.request().method() === "POST") {
        return route.fulfill({ status: 201, json: convDetail });
      }
      return route.fulfill({ status: 200, json: [] });
    });

    await page.goto("/app/assistant");
    await page
      .getByRole("button", { name: /Which SKU is likely to stock out first\?/i })
      .click();

    await expect(
      page.getByText(/SERUM-30 at MUM-01 is projected to stock out first/),
    ).toBeVisible();
    await expect(page.getByText("SERUM-30 @ MUM-01 →")).toBeVisible();
  });
});
