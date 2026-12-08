import { expect, test } from "@playwright/test";
import { META_ZIPS, pickFiles } from "./helpers";

test("phone width", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Choose files" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Choose a folder" })).toHaveCount(0);

  await pickFiles(page, META_ZIPS);
  const ana = page.getByRole("button", { name: "Ana" });
  await expect(ana).toBeVisible();
  await ana.click();
  await expect(page.getByRole("heading", { level: 1, name: "Ana" })).toBeVisible();
  await expect(page.locator(".js-plotly-plot").first()).toBeVisible();

  const [scrollWidth, innerWidth] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
});
