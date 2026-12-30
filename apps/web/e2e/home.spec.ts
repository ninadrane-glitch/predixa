import { expect, test } from "@playwright/test";

test("renders homepage hero, CTAs, interactive preview tabs, and limitations", async ({
  page,
}) => {
  await page.goto("/");

  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Know what to stock. Where to stock. When to reorder.",
    }),
  ).toBeVisible();

  await expect(page.getByRole("link", { name: /Book a Demo/i }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /Explore Platform/i }).first()).toBeVisible();

  const bucketsTab = page.getByRole("tab", { name: "Warehouse Stock" });
  await bucketsTab.click();
  await expect(
    page.getByRole("heading", { name: /Multi-Warehouse Stock Buckets/i }),
  ).toBeVisible();

  await expect(
    page.getByText(/File-Based Imports Available First/i),
  ).toBeVisible();
});
