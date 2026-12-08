import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { GENERATED, SEARCH_LABEL } from "./helpers";

const LARGE = join(GENERATED, "large");

test("large chat stays responsive", async ({ page }) => {
  test.skip(!existsSync(join(LARGE, "message_30.json")), "no large fixture: needs ../.venv (npm run fixtures)");
  test.setTimeout(120_000);
  await page.goto("/");
  // A real folder drag cannot be synthesised; the folder button's input takes the directory instead.
  await page.getByTestId("folder-input").setInputFiles(LARGE);

  const search = page.getByLabel(SEARCH_LABEL);
  const started = Date.now();
  let slowest = 0;
  while (!(await search.isVisible())) {
    expect(Date.now() - started, "dashboard appears within 30 s").toBeLessThan(30_000);
    const t0 = Date.now();
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => done())));
    slowest = Math.max(slowest, Date.now() - t0);
    await page.waitForTimeout(50);
  }
  console.log(`large: dashboard after ${Date.now() - started} ms, slowest frame round-trip ${slowest} ms`);
  expect(slowest).toBeLessThanOrEqual(200);

  const kpis = page.locator(".kpis");
  const before = await kpis.innerText();
  const searched = Date.now();
  await search.fill("coffee");
  await expect(kpis).not.toHaveText(before, { timeout: 3_000 });
  console.log(`large: search updated after ${Date.now() - searched} ms`);
});
