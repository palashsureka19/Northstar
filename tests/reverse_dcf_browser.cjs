const { createRequire } = require("node:module");
const path = require("node:path");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { chromium } = createRequire(path.resolve("frontend/package.json"))(
  "playwright",
);
(async () => {
  const browser = await chromium.launch({ headless: true, channel: "msedge" });
  fs.mkdirSync("frontend/test-results", { recursive: true });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  await page.route("**/api/yahoo-fundamentals", (route) =>
    route.fulfill({
      status: 503,
      json: { error: "Offline verification: cited example retained." },
    }),
  );
  await page.goto(
    `${process.argv[2] || process.env.NORTHSTAR_TEST_URL || "http://127.0.0.1:8765"}/?workspace=dcf`,
  );
  const terrain = page.getByRole("region", {
    name: "Reverse DCF Terrain",
    exact: true,
  });
  const section = page.locator("section.reverse-dcf");
  await section.waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: "frontend/test-results/reverse-dcf-desktop.png",
    fullPage: true,
  });
  const mesh = section.locator("svg.surface-mesh");
  await mesh.waitFor();
  const originalView = await mesh
    .locator("g polygon")
    .last()
    .getAttribute("points");
  const box = await mesh.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    box.x + box.width / 2 + 40,
    box.y + box.height / 2 + 20,
  );
  await page.mouse.up();
  assert.notEqual(
    await mesh.locator("g polygon").last().getAttribute("points"),
    originalView,
  );
  await section
    .getByRole("button", { name: "Reset view", exact: true })
    .click();
  const before = await mesh
    .locator("g polygon")
    .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("points")));
  await section.getByLabel("Reference price ₹", { exact: true }).fill("2000");
  await section.getByLabel("Reference price ₹", { exact: true }).blur();
  await page.waitForTimeout(100);
  const after = await mesh
    .locator("g polygon")
    .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("points")));
  assert.notEqual(before[0], after[0]);
  assert.deepEqual(before.slice(1), after.slice(1));
  await section.getByLabel("WACC %", { exact: true }).fill("3");
  await section.getByLabel("WACC %", { exact: true }).blur();
  await section.getByRole("alert").filter({ hasText: "WACC must" }).waitFor();
  await section.getByLabel("WACC %", { exact: true }).fill("12");
  await section.getByLabel("WACC %", { exact: true }).blur();
  await section.getByLabel("Reference price ₹", { exact: true }).fill("100000");
  await section.getByLabel("Reference price ₹", { exact: true }).blur();
  await section.getByText("No match in this range", { exact: true }).waitFor();
  await section.getByLabel("Reference price ₹", { exact: true }).fill("1498.8");
  await section.getByLabel("Reference price ₹", { exact: true }).blur();
  await page.setViewportSize({ width: 390, height: 844 });
  await section.getByRole("table").first().waitFor();
  const firstCell = section.locator(".surface-grid button").first();
  await firstCell.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  assert.match(
    await section.getByRole("heading", { name: /^Selected:/ }).innerText(),
    /2% growth/,
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: "frontend/test-results/reverse-dcf-mobile.png",
    fullPage: true,
  });
  await page.unroute("**/api/yahoo-fundamentals");
  let requests = 0;
  await page.route("**/api/yahoo-fundamentals", (route) => {
    requests++;
    return route.fulfill({
      json: {
        name: "Fixture Company",
        source: "Deterministic fixture",
        warnings: ["Share basis must be checked."],
        dcf: {
          currency: "INR",
          revenue: 1234567890000,
          ebit: 246913578000,
          net_debt: -10000000,
          shares: 1000000000,
          reference_price: 999.12,
          annual_date: "2025-03-31",
          balance_sheet_date: "2025-03-31",
          reference_date: "2025-04-01",
        },
      },
    });
  });
  await section.getByLabel("NSE ticker", { exact: true }).fill("TEST");
  await section
    .getByRole("button", { name: "Load annual inputs", exact: true })
    .click();
  await section
    .getByText(
      "Annual inputs loaded. Illustrative forecast assumptions retained.",
      { exact: true },
    )
    .waitFor();
  assert.equal(
    await section
      .getByLabel("Annual revenue crore", { exact: true })
      .inputValue(),
    "1,23,456.79",
  );
  await section.getByLabel("WACC %", { exact: true }).fill("13.25");
  await section.getByLabel("WACC %", { exact: true }).blur();
  assert.equal(requests, 1);
  assert.equal(
    await section.getByLabel("WACC %", { exact: true }).inputValue(),
    "13.25",
  );
  await section.getByLabel("WACC %", { exact: true }).fill("13.256");
  await section.getByLabel("WACC %", { exact: true }).blur();
  assert.equal(
    await section.getByLabel("WACC %", { exact: true }).inputValue(),
    "13.25",
  );
  void terrain;
  await browser.close();
  console.log(
    "Reverse DCF desktop/mobile, reference independence, invalid WACC and no-match checks passed",
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
