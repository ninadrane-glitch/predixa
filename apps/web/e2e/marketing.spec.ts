import { expect, test } from "@playwright/test";

const PUBLIC_ROUTES = [
  { path: "/", heading: /Know what to stock/i },
  { path: "/platform", heading: /evidence-backed decision layer/i },
  { path: "/solutions", heading: /outgrowing manual inventory spreadsheets/i },
  { path: "/how-it-works", heading: /Upload data, reconcile, calculate, act/i },
  { path: "/integrations", heading: /Start with Excel & CSV today/i },
  { path: "/pricing", heading: /Plans structured around SKU volume/i },
  { path: "/about", heading: /Operational clarity for Indian D2C/i },
  { path: "/contact", heading: /Talk with our team/i },
  { path: "/book-demo", heading: /See how Predixa fits/i },
  { path: "/login", heading: /Sign in/i },
  { path: "/register", heading: /Create account & organization/i },
] as const;

test.describe("Public marketing website", () => {
  for (const route of PUBLIC_ROUTES) {
    test(`route ${route.path} renders cleanly`, async ({ page }) => {
      const response = await page.goto(route.path);
      expect(response?.status()).toBeLessThan(400);
      await expect(page.getByRole("heading", { level: 1, name: route.heading })).toBeVisible();
    });
  }

  test("mobile navigation menu toggles and closes with Escape", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    const menuButton = page.getByRole("button", { name: /Open menu/i });
    await expect(menuButton).toBeVisible();
    await menuButton.click();

    await expect(
      page.getByRole("navigation", { name: "Mobile navigation" }),
    ).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("navigation", { name: "Mobile navigation" }),
    ).toBeHidden();
  });

  test("contact form validates inputs and handles success and failure states", async ({
    page,
  }) => {
    await page.goto("/contact");

    await page.getByLabel(/Full Name/i).fill("A");
    await page.getByRole("button", { name: "Send Inquiry" }).click();
    await expect(
      page.locator('[role="alert"]:not(#__next-route-announcer__)'),
    ).toBeVisible();

    await page.route("**/api/v1/public/contact", async (route) => {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ message: "Database temporarily unavailable" }),
      });
    });

    await page.getByLabel(/Full Name/i).fill("Ananya Verma");
    await page.getByLabel(/Work Email/i).fill("ananya@kayabrand.in");
    await page.getByLabel(/Company \/ Brand Name/i).fill("Kaya Brand");
    await page.getByLabel(/How can we help/i).fill("Need help reconciling 3 regional warehouses.");
    await page.getByRole("button", { name: "Send Inquiry" }).click();
    await expect(
      page.locator('[role="alert"]:not(#__next-route-announcer__)'),
    ).toContainText("Database temporarily unavailable");

    await page.unroute("**/api/v1/public/contact");
    await page.route("**/api/v1/public/contact", async (route) => {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          id: "40000000-0000-0000-0000-000000000010",
          type: "CONTACT",
          status: "NEW",
          submittedAt: "2026-12-17T10:00:00.000Z",
          message: "Thank you. Your inquiry has been recorded for our team.",
        }),
      });
    });

    await page.getByRole("button", { name: "Send Inquiry" }).click();
    await expect(page.getByRole("status")).toContainText("Inquiry received");
  });

  test("demo request form validates and handles submission", async ({ page }) => {
    await page.goto("/book-demo");

    await page.route("**/api/v1/public/demo-requests", async (route) => {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          id: "40000000-0000-0000-0000-000000000020",
          type: "DEMO_REQUEST",
          status: "NEW",
          submittedAt: "2026-12-17T10:05:00.000Z",
          message: "Your demo request has been saved.",
        }),
      });
    });

    await page.getByLabel(/Full Name/i).fill("Rohan Mehta");
    await page.getByLabel(/Work Email/i).fill("rohan@d2cops.in");
    await page.getByLabel(/Company \/ Brand Name/i).fill("Veda Essentials");
    await page.getByLabel(/Active Warehouses/i).selectOption("2-5");
    await page.getByLabel(/Active SKUs/i).selectOption("250-1,000");
    await page.getByRole("button", { name: "Request Walkthrough" }).click();

    await expect(page.getByRole("status")).toContainText("Demo request saved");
  });

  test("serves sitemap.xml and robots.txt", async ({ request }) => {
    const sitemapRes = await request.get("/sitemap.xml");
    expect(sitemapRes.status()).toBe(200);
    const sitemapBody = await sitemapRes.text();
    expect(sitemapBody).toContain("/book-demo");
    expect(sitemapBody).toContain("/integrations");

    const robotsRes = await request.get("/robots.txt");
    expect(robotsRes.status()).toBe(200);
    const robotsBody = await robotsRes.text();
    expect(robotsBody).toContain("Disallow: /workspace");
  });
});
