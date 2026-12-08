import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { META_ZIPS, CHARTS_CHUNK, SEARCH_LABEL, pickFiles } from "./helpers";

test("no requests after load", async ({ page, baseURL }) => {
  await page.goto("/");
  await page.waitForLoadState("load");
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute("content", /connect-src 'none'/);

  const urls: string[] = [];
  page.on("request", (request) => urls.push(request.url()));
  await pickFiles(page, META_ZIPS);
  await page.getByRole("button", { name: "Ana" }).click();
  await page.getByLabel(SEARCH_LABEL).fill("two");
  // "Said most by" is a search KPI: the dashboard has none, so this waits for the results.
  await expect(page.getByText("Said most by", { exact: true })).toBeVisible();
  await page.waitForTimeout(500); // a stray beacon would show up by now

  expect(urls.length, "the worker and chart chunks were requested").toBeGreaterThan(0);
  const origin = new URL(baseURL!).origin;
  for (const url of urls) {
    expect(new URL(url).origin, url).toBe(origin);
    expect(new URL(url).pathname, url).toMatch(/^\/assets\/[^/]+\.(js|woff2|css)$/);
  }
});

test("charts load only after a chat is opened", async ({ page }) => {
  const charts: string[] = [];
  page.on("request", (request) => CHARTS_CHUNK.test(new URL(request.url()).pathname) && charts.push(request.url()));
  await page.goto("/");
  await page.waitForLoadState("load");
  await pickFiles(page, META_ZIPS);
  const ana = page.getByRole("button", { name: "Ana" });
  await expect(ana).toBeVisible(); // the chat list is up; nothing is open yet
  expect(charts).toEqual([]);
  await ana.click();
  await expect.poll(() => charts.length).toBeGreaterThan(0);
});

test("switching theme mode keeps the search results", async ({ page }) => {
  await page.goto("/");
  await pickFiles(page, META_ZIPS);
  await page.getByRole("button", { name: "Ana" }).click();
  await page.getByLabel(SEARCH_LABEL).fill("two");
  const kpi = page.getByText("Said most by", { exact: true });
  await expect(kpi).toBeVisible();
  await page.getByRole("button", { name: /^Theme:/ }).click();
  await expect(kpi).toBeVisible();
});

test("keyboard opens the file chooser", async ({ page }) => {
  await page.goto("/");
  const choose = page.getByRole("button", { name: "Choose files" });
  for (let i = 0; i < 10 && !(await choose.evaluate((el) => el === document.activeElement)); i++) {
    await page.keyboard.press("Tab");
  }
  await expect(choose).toBeFocused();
  expect(await choose.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
  const chooser = page.waitForEvent("filechooser");
  await page.keyboard.press("Enter");
  await chooser;
});

test("Greek text uses the web font", async ({ page }) => {
  const fonts: string[] = [];
  page.on("request", (request) => request.url().endsWith(".woff2") && fonts.push(request.url()));
  await page.goto("/");
  await pickFiles(page, [join(import.meta.dirname, "..", "test", "fixtures", "sample", "message_1.json")]);
  await expect(page.getByText(/Βασίλης/).first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('16px "IBM Plex Sans Variable"', "Βασίλης"))).toBe(true);
  expect(fonts.some((url) => url.includes("greek"))).toBe(true);
});

test("a bar tooltip has an opaque background", async ({ page }) => {
  await page.goto("/");
  await pickFiles(page, META_ZIPS);
  await page.getByRole("button", { name: "Ana" }).click();
  const card = page.locator("section.card", { has: page.getByRole("heading", { name: "Messages per month" }) });
  const bar = card.locator("svg rect[rx]").first();
  await bar.scrollIntoViewIfNeeded();
  await bar.hover();
  const tip = page.locator("div[style*='box-shadow']").filter({ hasText: /\d/ }).first();
  await expect(tip).toBeVisible();
  const [bg, border] = await tip.evaluate((el) => {
    const s = getComputedStyle(el);
    return [s.backgroundColor, s.borderTopWidth];
  });
  expect(bg).not.toMatch(/^(transparent|rgba\(0, 0, 0, 0\))$/);
  expect(border).toBe("1px");
});
