import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { META_ZIPS, SAMPLE10, pickFiles } from "./helpers";

test("phone width", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Choose files" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Choose a folder" })).toHaveCount(0);

  await pickFiles(page, META_ZIPS);
  const ana = page.getByRole("button", { name: "Ana" });
  await expect(ana).toBeVisible();
  await ana.click();
  await expect(page.getByRole("heading", { level: 1, name: "Ana" })).toBeVisible();
  await expect(page.locator(".plot svg").first()).toBeVisible();

  const [scrollWidth, innerWidth] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
});

test("every legend name is fully visible at phone width", async ({ page }) => {
  await page.goto("/");
  await pickFiles(page, [join(SAMPLE10, "message_1.json")]);
  await expect(page.locator(".plot .legend").first()).toBeVisible();
  const legends = page.locator(".plot .legend");
  const count = await legends.count();
  expect(count).toBeGreaterThan(2);
  for (let i = 0; i < count; i++) {
    const legend = legends.nth(i);
    await legend.scrollIntoViewIfNeeded();
    const box = await legend.boundingBox();
    const names = legend.locator(".legend-name");
    expect(await names.count()).toBeGreaterThan(1);
    for (let n = 0; n < (await names.count()); n++) {
      const name = names.nth(n);
      const text = (await name.textContent()) ?? "";
      const clip = await name.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const parent = el.closest(".legend")!.getBoundingClientRect();
        return { clippedX: el.scrollWidth > el.clientWidth + 1, left: r.left - parent.left, right: parent.right - r.right };
      });
      expect(clip.clippedX, text).toBe(false);
      expect(clip.left, text).toBeGreaterThanOrEqual(-0.5);
      expect(clip.right, text).toBeGreaterThanOrEqual(-0.5);
      expect(box!.x + box!.width, text).toBeLessThanOrEqual(page.viewportSize()!.width + 0.5);
    }
  }
});
