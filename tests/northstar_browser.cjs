// Run from the scratch source tree: node tests/northstar_browser.cjs [--mock-api] [--case name]
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const http = require("node:http");
const { createRequire } = require("node:module");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const readline = require("node:readline");

const root = path.resolve(__dirname, "..");
if (process.argv.includes("--capture"))
  process.env.NORTHSTAR_CAPTURES = path.join(root, "frontend/test-results");
const { chromium } = createRequire(path.join(root, "frontend/package.json"))(
  "playwright",
);
const mock = process.argv.includes("--mock-api");
const hosted = process.argv.includes("--hosted");
const dev = process.argv.includes("--dev");
assert(!(mock && hosted), "Hosted verification uses the real function");
assert(!dev || (!mock && !hosted), "--dev requires the local real-API fixture");
const caseIndex = process.argv.indexOf("--case");
const only = caseIndex === -1 ? undefined : process.argv[caseIndex + 1];
assert(caseIndex === -1 || only, "--case needs a name");
const button = (view, name) =>
  view.getByRole("button", { name, exact: typeof name === "string" });
const field = (view, name) =>
  view.getByLabel(name, { exact: typeof name === "string" });
const heading = (view, name) =>
  view.getByRole("heading", { name, exact: true });
const dialog = (view, name) => view.getByRole("dialog", { name, exact: true });
const csv = (values, base = Date.UTC(2024, 0, 1)) =>
  "date,close\n" +
  values
    .map(
      (close, i) =>
        new Date(base + i * 864e5).toISOString().slice(0, 10) + "," + close,
    )
    .join("\n");
const shortPrices = csv([10, 12, 9, 7, 8]);
const longPrices = csv(
  Array.from({ length: 228 }, (_, i) =>
    (100 + i * 0.15 + 12 * Math.sin(i / 7)).toFixed(4),
  ),
);
const intradayPrices =
  "timestamp,close\n" +
  [
    ["2024-01-08", 101, 101, 98.98],
    ["2024-01-15", 99, 99, 97.02],
    ["2024-01-22", 101, 101, 98.98],
    ["2024-01-23", 102, 100, 99],
  ]
    .flatMap(([date, ...closes]) =>
      ["09:15", "09:30", "09:45", "10:00"].map(
        (time, i) => `${date}T${time}:00+05:30,${[100, ...closes][i]}`,
      ),
    )
    .join("\n");

async function select(page, name) {
  const toggle = button(page, /^Workspaces/);
  if (
    (await toggle.isVisible()) &&
    (await toggle.getAttribute("aria-expanded")) === "false"
  )
    await toggle.click();
  await button(
    page.getByRole("navigation", { name: "Research modules" }),
    name,
  ).click();
  if (await toggle.isVisible())
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
}

async function capture(page, name) {
  if (!process.env.NORTHSTAR_CAPTURES) return;
  await page.evaluate(() => window.scrollTo(0, 0));
  const out = process.env.NORTHSTAR_CAPTURES;
  fs.mkdirSync(out, { recursive: true });
  await page.screenshot({
    path: path.join(out, `${name}.png`),
    fullPage: !/^(history|paste-dialog|palette|correlation-galaxy-fullscreen)/.test(name),
    animations: "disabled",
  });
  if (/^(sma-report|sma-empty)-/.test(name))
    await page.screenshot({
      path: path.join(out, `${name}-viewport.png`),
      animations: "disabled",
    });
}

const painted = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );

async function layout(page, name, shot = false) {
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width < 800 ? 844 : 900 });
    // Chart ResizeObservers run after the viewport change, before the next painted frame.
    await painted(page);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    );
    assert(overflow <= 1, `${name} at ${width}px: ${overflow}px overflow`);
    if (shot) await capture(page, `${name}-${width}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function correlation_galaxy({ page }) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.route("**/api/analyze", async (route) => {
    if (route.request().postDataJSON()?.kind !== "correlation_galaxy") return route.continue();
    if (route.request().postDataJSON()?.tickers?.[0] === "FAIL") return route.fulfill({ status: 400, json: { error: "Synthetic request failed" } });
    const market = route.request().postDataJSON().market;
    const symbols = market === "IN" ? ["RELIANCE", "TCS", "INFY", "HDFCBANK"] : ["AAPL", "MSFT", "JPM", "XOM"];
    const sectors = Object.fromEntries(symbols.map((symbol, i) => [symbol, ["Technology", "Technology", "Financials", "Energy"][i]]));
    const liquidity = Object.fromEntries(symbols.map((symbol, i) => [symbol, [1000000000, 800000000, 100000000, 50000000][i]]));
    const matrix = [[1, .8, -.4, .2], [.8, 1, -.2, .3], [-.4, -.2, 1, .7], [.2, .3, .7, 1]];
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ kind: "correlation_galaxy", result: {
      symbols, market, source: "Synthetic browser fixture", provider: "fixture", as_of: "2024-01-11", fetched_at: "2024-01-11T00:00:00Z", stale: false,
      size_basis: "Provider-reported liquidity", liquidity, sector_source: "Fixture classifications", sectors,
      frames: [0, 1, 2].map((i) => ({ start: "2024-01-02", date: `2024-01-${String(9 + i).padStart(2, "0")}`, observations: 5,
        matrix, positions: [{ x: -.4+i*.01, y: -.2 }, { x: -.2, y: -.1 }, { x: .2, y: .3 }, { x: .4, y: .2 }], pairs: matrix.map(row => row.map(() => 5)) }))
    } }) });
  });
  await select(page, "Correlation Galaxy");
  assert.equal(
    await page.locator(".current-workspace").textContent(),
    "Correlation Galaxy",
    "Galaxy is its own workspace page",
  );
  const panel = page.getByRole("region", { name: "Correlation Galaxy" });
  await panel.getByRole("heading", { name: "Correlation Galaxy" }).waitFor();
  assert.equal(new URL(page.url()).pathname, "/correlation-galaxy", "Galaxy has its own page URL");
  assert.equal(await panel.getByRole("combobox", { name: "Market" }).count(), 0, "Galaxy uses the global market selector");
  const globalMarket = page.getByRole("banner").getByRole("combobox", { name: "Market" });
  await globalMarket.selectOption("IN");
  assert.match(await panel.getByRole("textbox", { name: "Stocks" }).inputValue(), /RELIANCE/);
  const indianStudy = page.waitForRequest(request => request.url().endsWith("/api/analyze") && request.postDataJSON()?.kind === "correlation_galaxy");
  await panel.getByRole("button", { name: "Run galaxy" }).click();
  assert.equal((await indianStudy).postDataJSON().market, "IN");
  await panel.getByRole("table", { name: "Correlation matrix" }).waitFor();
  assert.equal(await panel.getByRole("columnheader", { name: "RELIANCE" }).count(), 1, "Indian study shows Indian symbols");
  await globalMarket.selectOption("US");
  assert.equal(await panel.getByRole("table", { name: "Correlation matrix" }).count(), 0, "market switch clears the previous study");
  assert.match(await panel.getByRole("textbox", { name: "Stocks" }).inputValue(), /AAPL/);
  const usStudy = page.waitForRequest(request => request.url().endsWith("/api/analyze") && request.postDataJSON()?.kind === "correlation_galaxy");
  await panel.getByRole("button", { name: "Run galaxy" }).click();
  assert.equal((await usStudy).postDataJSON().market, "US");
  const matrixTable = panel.getByRole("table", { name: "Correlation matrix" });
  await matrixTable.waitFor();
  await panel.getByRole("button", { name: "Pause history" }).waitFor({ timeout: 2000 });
  await panel.getByRole("button", { name: "Pause history" }).click();
  const historicalDate = panel.getByLabel("Historical date");
  assert.equal(await historicalDate.getAttribute("type"), "date", "history uses a native date picker");
  await historicalDate.fill("2024-01-08");
  assert.equal(await panel.getByRole("slider", { name: "Historical window" }).inputValue(), "0", "an unavailable date selects the nearest available frame");
  assert.equal(await historicalDate.inputValue(), "2024-01-09", "date picker reflects the selected frame");
  assert.match(await panel.locator(".galaxy-meta strong").textContent(), /2 January 2024.*9 January 2024/, "window dates use day-month-year formatting");
  assert.deepEqual(await matrixTable.getByRole("row").nth(1).getByRole("cell").allTextContents(), ["1.00", "0.80", "-0.40", "0.20"], "matrix correlations show two decimals");
  const colors = await panel.locator(".galaxy-node circle:first-child").evaluateAll(nodes => nodes.map(node => node.getAttribute("fill")));
  assert.equal(new Set(colors).size, colors.length, "each stock has a distinct color, even within one sector");
  await historicalDate.fill("2024-01-11");
  const latestColors = await panel.locator(".galaxy-node circle:first-child").evaluateAll(nodes => nodes.map(node => node.getAttribute("fill")));
  assert.deepEqual(latestColors, colors, "stock colors stay fixed across history");
  const speed = panel.getByRole("combobox", { name: "Speed" });
  assert.equal(await speed.inputValue(), "2", "playback starts at 2×");
  assert.deepEqual(await speed.locator("option").allTextContents(), ["0.5×", "1×", "2×", "4×", "8×"]);
  await speed.selectOption("8");
  assert.equal(await speed.inputValue(), "8");
  assert(Number.parseFloat(await panel.locator(".galaxy-node").first().evaluate(node => getComputedStyle(node).transitionDuration)) < .113, "8× frames settle before the next frame");
  await speed.selectOption("2");
  await panel.getByText(/Similarity groups:/).waitFor();
  assert.deepEqual(await panel.locator(".galaxy-node text").allTextContents(), ["AAPL", "MSFT", "JPM", "XOM"], "all stocks remain labeled on the map");
  const map = panel.locator(".galaxy-map");
  const initialPosition = await panel.locator(".galaxy-node").first().getAttribute("transform");
  await panel.getByRole("button", { name: "Pan right" }).click();
  assert.notEqual(await panel.locator(".galaxy-node").first().getAttribute("transform"), initialPosition, "pan moves the map");
  await panel.getByRole("button", { name: "Zoom in" }).click();
  await panel.getByRole("button", { name: "Reset view" }).click();
  assert.equal(await panel.locator(".galaxy-node").first().getAttribute("transform"), initialPosition, "reset restores the map");
  await panel.getByRole("button", { name: "Expand map" }).click();
  assert.equal(await map.evaluate(node => document.fullscreenElement?.contains(node)), true, "map enters fullscreen");
  assert.equal(await panel.getByRole("button", { name: "Play history" }).isVisible(), true, "playback stays visible in fullscreen");
  await capture(page, "correlation-galaxy-fullscreen");
  await panel.getByRole("button", { name: "Exit fullscreen" }).click();
  assert.equal(await map.evaluate(node => document.fullscreenElement === node), false, "map exits fullscreen");
  const radii = await panel.locator(".galaxy-node circle:first-child").evaluateAll(nodes => nodes.map(node => Number(node.getAttribute("r"))));
  assert(radii[0] > radii[3], "provider-reported liquidity changes node area");
  await panel.getByRole("table", { name: "Correlation matrix" }).getByRole("button", { name: "AAPL" }).click();
  assert.match(await panel.locator(".galaxy-inspect [role=status]").first().textContent(), /AAPL/);
  assert.deepEqual(await panel.locator(".galaxy-node text").allTextContents(), ["AAPL", "MSFT", "JPM", "XOM"], "selection preserves stock identity labels");
  await panel.getByRole("checkbox", { name: "Show selected trail" }).check();
  assert(await panel.locator(".galaxy-trail").count() > 0, "trail is opt-in");
  await panel.getByRole("button", { name: "Previous window" }).click();
  assert.deepEqual(await panel.locator(".galaxy-node text").allTextContents(), ["AAPL", "MSFT", "JPM", "XOM"], "selection and labels persist across playback");
  assert.equal(await panel.getByRole("button", { name: "Reset view" }).isEnabled(), true);
  await panel.getByLabel("Relationship threshold").fill("0.9");
  assert.equal(await panel.getByText(/Strong links:/).textContent(), "Strong links: 0 of 6 pairs · solid positive / dashed negative", "inspection links do not change threshold count");
  assert(await panel.locator(".galaxy-map line:not(.galaxy-trail)").count() > 0, "closest links remain visible above the threshold");
  await panel.getByRole("button", { name: "Pan right" }).click();
  const retainedPosition = await panel.locator(".galaxy-node").first().getAttribute("transform");
  await panel.getByRole("button", { name: "Previous window" }).click();
  assert.notEqual(await panel.locator(".galaxy-node").first().getAttribute("transform"), initialPosition, "playback retains the pan offset");
  await panel.getByRole("button", { name: "Pan left" }).click();
  assert.notEqual(retainedPosition, await panel.locator(".galaxy-node").first().getAttribute("transform"), "pan controls work during playback");
  await panel.getByRole("button", { name: "Next window" }).click();
  await historicalDate.fill("2024-01-09");
  await panel.getByRole("button", { name: "Play history" }).click();
  await panel.getByRole("button", { name: "Pause history" }).waitFor();
  await historicalDate.fill("2024-01-10");
  assert.equal(await panel.getByRole("button", { name: "Play history" }).isVisible(), true, "choosing a date stops active playback");
  assert.equal(await panel.getByRole("slider", { name: "Historical window" }).inputValue(), "1", "chosen date selects its historical frame");
  await panel.getByRole("button", { name: "Play history" }).click();
  await page.waitForFunction(() => document.querySelector('.galaxy-playback input[type="range"]')?.value === "1", null, { timeout: 3000 });
  assert.equal(await historicalDate.inputValue(), "2024-01-10", "autoplay advances the selected date");
  await panel.getByRole("button", { name: "Pause history" }).click();
  await layout(page, "correlation-galaxy", true);
  await panel.getByRole("textbox", { name: "Stocks" }).fill("FAIL, MSFT, JPM");
  await panel.getByRole("button", { name: "Run galaxy" }).click();
  await panel.getByRole("alert").getByText("Synthetic request failed").waitFor();
  assert.equal(await panel.getByRole("table", { name: "Correlation matrix" }).count(), 0, "failed study must not show the previous basket's map");
}

async function shell_and_controls({ page, requests }) {
  await heading(page, "SMA crossover").waitFor();
  assert.equal(
    await page.getByRole("main").getByRole("heading").first().textContent(),
    "SMA crossover",
  );
  assert.equal((await page.getByRole("banner").boundingBox()).height, 48);
  assert.equal((await page.locator(".sidebar").boundingBox()).width, 200);
  for (const group of [
    "Market & regimes",
    "Portfolio & quant",
    "Trading strategies",
    "Valuation & derivatives",
  ])
    await page
      .getByRole("navigation", { name: "Research modules" })
      .getByText(group, { exact: true })
      .waitFor();
  await page
    .locator(".current-workspace")
    .getByText("SMA crossover", { exact: true })
    .waitFor();
  await heading(view(page), "No SMA results yet").waitFor();
  assert.equal(
    await page.locator(".status-dot, .strategy-active-dot").count(),
    0,
  );
  await button(page, "Switch workspace").focus();
  await page.keyboard.press("Control+k");
  const palette = dialog(page, "Switch workspace");
  await field(palette, "Search workspaces").fill("Pairs");
  await capture(page, "palette");
  await page.keyboard.press("Escape");
  await palette.waitFor({ state: "hidden" });
  assert(
    await button(page, "Switch workspace").evaluate(
      (el) => document.activeElement === el,
    ),
  );
  await button(page, "Switch workspace").click();
  await field(palette, "Search workspaces").fill("Pairs");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await heading(page, "Pairs trading").waitFor();
  await select(page, "SMA crossover");
  await button(page, "Collapse sidebar").click();
  assert(await button(page, "Expand sidebar").isVisible());
  await button(page, "Expand sidebar").click();
  await field(page, "End date").fill("2024-02-29");
  await button(page, "1Y").click();
  assert.equal(await field(page, "Start date").inputValue(), "2023-02-28");
  await button(page, "Max").click();
  assert.equal(await field(page, "Start date").inputValue(), "2020-01-01");
  await advanced(page);
  assert.equal(await field(page, "Benchmark ticker").inputValue(), "SPY");
  await advanced(page, false);
  await layout(page, "sma-empty", true);
  await page.setViewportSize({ width: 320, height: 740 });
  await select(page, "Pairs trading");
  await heading(page, "Pairs trading").waitFor();
  assert.equal(requests.filter((r) => r.method === "POST").length, 0);
}
async function revealReport(page, id) {
  const detail = page.locator(`#${id}`);
  if ((await detail.getAttribute("open")) === null)
    await detail.locator("summary").press("Enter");
  return detail;
}

const postCount = (requests) =>
  requests.filter((r) => r.path === "/api/run" && r.method === "POST").length;
const lastPost = (requests) =>
  requests.findLast((r) => r.method === "POST").body;
const view = (page) => page.getByRole("main");
const responseFor = (page, url) =>
  page.waitForResponse((r) => new URL(r.url()).pathname === url);
async function post(page, label, url = "/api/analyze", status = 200) {
  const [response] = await Promise.all([
    responseFor(page, url),
    button(view(page), label).click(),
  ]);
  const data = await response.json();
  assert.equal(
    response.status(),
    status,
    `${url}: ${data.error ?? response.status()}`,
  );
  return data;
}
async function paste(page, value, benchmark = false) {
  const opener = benchmark ? /^(Paste|Replace) benchmark CSV$/ : "Paste CSV";
  await button(page, opener).click();
  const modal = dialog(
    page,
    benchmark ? "Paste benchmark CSV" : "Paste price CSV",
  );
  await field(modal, "CSV with date and close columns").fill(value);
  await button(modal, "Use pasted CSV").click();
  await modal.waitFor({ state: "hidden" });
}
async function advanced(page, open = true) {
  const detail = page.locator(".sma-advanced");
  if (((await detail.getAttribute("open")) !== null) !== open)
    await detail.locator("summary").click();
}
async function smaDates(page, start, end, fast, slow) {
  await field(page, "Start date").fill(start);
  await field(page, "End date").fill(end);
  await field(page, "Fast SMA").fill(String(fast));
  await field(page, "Slow SMA").fill(String(slow));
}
async function setRange(locator, value) {
  await locator.evaluate((el, next) => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    ).set;
    setter.call(el, String(next));
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
}
async function history(page, count) {
  await button(page, "History").click();
  const drawer = dialog(page, "Simulation Run History");
  if (count != null)
    await drawer.getByText(`${count} runs`, { exact: true }).waitFor();
  return drawer;
}
async function closeHistory(page) {
  await button(dialog(page, "Simulation Run History"), "Close history").click();
}
function failOnce(overrides, url, message, method = "GET") {
  overrides.set(`${method} ${url}`, (route) =>
    route.fulfill({ status: 503, json: { error: message } }),
  );
}
// Gate the reply on the UI action rather than racing a fixed sleep.
function delayOnce(overrides, url, method = "GET") {
  const ready = Promise.withResolvers(),
    proceed = Promise.withResolvers(),
    delivered = Promise.withResolvers();
  overrides.set(`${method} ${url}`, async (route, send) => {
    ready.resolve();
    await proceed.promise;
    try {
      await send(route, true);
      const response = await route.request().response();
      await response?.finished();
      await painted(route.request().frame().page());
      delivered.resolve();
    } catch (error) {
      delivered.reject(error);
      throw error;
    }
  });
  return {
    get started() {
      let timer;
      return Promise.race([
        ready.promise,
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(Error(`No ${method} ${url} to delay`)),
            5000,
          );
        }),
      ]).finally(() => clearTimeout(timer));
    },
    release: async () => {
      proceed.resolve();
      await delivered.promise;
    },
  };
}

async function draft_and_history({ page, requests, overrides }) {
  failOnce(overrides, "/api/runs", "Fixture list failure");
  await page.reload({ waitUntil: "networkidle" });
  await select(page, "SMA crossover");
  const drawer = await history(page);
  await button(drawer, "Retry").click();
  const old = button(drawer, /^Load LEGACY run/);
  await old.waitFor();
  await closeHistory(page);
  await smaDates(page, "2024-01-01", "2024-01-31", 1, 2);
  await paste(page, "date,close\n2024-01-01,bad");
  assert.equal(postCount(requests), 0);
  await post(page, "Run analysis", "/api/run", 400);
  await view(page).getByRole("alert").waitFor();
  await history(page, 1);
  await closeHistory(page);
  await paste(page, shortPrices);
  await button(page, "Paste CSV").click();
  const modal = dialog(page, "Paste price CSV");
  await field(modal, "CSV with date and close columns").fill(
    "not the applied CSV",
  );
  await capture(page, "paste-dialog");
  await button(modal, "Cancel").click();
  assert.equal(postCount(requests), 1, "pasting/canceling must not run");
  assert(
    await button(page, "Paste CSV").evaluate(
      (el) => document.activeElement === el,
    ),
  );
  const first = await post(page, "Run analysis", "/api/run");
  assert.equal(lastPost(requests).csv, shortPrices);
  assert.equal(lastPost(requests).benchmark_ticker, "");
  assert(!("benchmark_csv" in lastPost(requests)));
  await post(page, "Run analysis", "/api/run"); // An actual duplicate snapshot.
  await history(page, 3);
  await drawer.getByText("×2 runs", { exact: true }).waitFor();
  await field(drawer, "Group duplicates").uncheck();
  assert.equal(await button(drawer, /^Load AAPL run/).count(), 2);
  await button(drawer, "Gains").click();
  assert.equal(await button(drawer, /^Load AAPL run/).count(), 0);
  await button(drawer, "Losses").click();
  assert.equal(await button(drawer, /^Load AAPL run/).count(), 2);
  await field(drawer, "Filter by ticker").fill("leg");
  assert.equal(await button(drawer, /^Load .* run/).count(), 1);
  const oldId = (await old.getAttribute("aria-label")).split(" ").at(-1);
  const oldPath = `/api/runs/${oldId}`;
  failOnce(overrides, oldPath, "Fixture snapshot failure");
  await old.click();
  await drawer
    .getByRole("alert")
    .filter({ hasText: "Fixture snapshot failure" })
    .waitFor();
  await button(drawer, "Retry run").click();
  await drawer.waitFor({ state: "hidden" });
  await page
    .getByText(/Requested: not recorded.*Observed closes: 2000-01-01/)
    .waitFor();
  assert.equal(await field(page, "Start date").inputValue(), "");
  assert.equal(await field(page, "Capital ($)").inputValue(), "");
  await (
    await revealReport(page, "sma-ledger")
  )
    .getByText(/legacy/i)
    .first()
    .waitFor();
  assert.equal(
    await page
      .locator("#sma-ledger")
      .getByRole("columnheader", { name: /net p.l|mae|mfe/i })
      .count(),
    0,
  );
  assert.equal(postCount(requests), 3);
  await button(page, "Paste CSV").click();
  assert.match(
    await field(modal, "CSV with date and close columns").inputValue(),
    /2000-01-01,10/,
  );
  await page.keyboard.press("Escape");

  await history(page, 3);
  await field(drawer, "Filter by ticker").fill("AAPL");
  await button(drawer, "All").click();
  await button(drawer, /^Load AAPL run/)
    .first()
    .click();
  await drawer.waitFor({ state: "hidden" });
  await page
    .getByText(
      /Requested: 2024-01-01 → 2024-01-31.*Observed closes: 2024-01-01 → 2024-01-05/,
    )
    .waitFor();
  assert.equal(
    await field(page, "Capital ($)").inputValue(),
    String(first.parameters.capital),
  );

  await advanced(page);
  assert(
    !(await field(page, "Use benchmark").isChecked()),
    "replay restores a run without a separate benchmark",
  );
  await field(page, "Use benchmark").check();
  await field(page, "Benchmark ticker").fill("AAPL");
  await paste(page, csv([20, 21, 22, 23, 25]), true);
  const reference = await post(page, "Run analysis", "/api/run");
  assert.equal(lastPost(requests).benchmark_ticker, "AAPL");
  assert(lastPost(requests).benchmark_csv);
  assert.equal(reference.parameters.benchmark_source, "csv");
  const refLine = button(page.locator("#sma-chart"), "AAPL (CSV)");
  await refLine.waitFor();
  assert.equal(await refLine.getAttribute("aria-pressed"), "true");
  await refLine.click();
  assert.equal(await refLine.getAttribute("aria-pressed"), "false");
  await refLine.click();
  await history(page, 4);
  await button(drawer, /^Load AAPL run/)
    .first()
    .click();
  await drawer.waitFor({ state: "hidden" });
  await page
    .getByText(/Paste the saved comparison’s benchmark CSV again/)
    .waitFor();
  await button(view(page), "Run analysis").click();
  await view(page)
    .getByRole("alert")
    .filter({ hasText: /Paste the saved benchmark CSV again/ })
    .waitFor();
  assert.equal(postCount(requests), 4);

  await select(page, "Graham valuation");
  await history(page, 4);
  await field(drawer, "Filter by ticker").fill("LEGACY");
  const late = delayOnce(overrides, oldPath);
  await old.click();
  await late.started;
  await page.keyboard.press("Escape");
  await late.release();
  await heading(view(page), "Graham valuation").waitFor();
  assert.equal(postCount(requests), 4);
  const lateAnalysis = delayOnce(overrides, "/api/analyze", "POST");
  await button(view(page), "Run analysis").click();
  await lateAnalysis.started;
  await select(page, "Pairs trading");
  await lateAnalysis.release();
  assert.equal(
    await view(page)
      .getByRole("region", { name: /results$/ })
      .count(),
    0,
  );
  await heading(view(page), "Pairs trading").waitFor();

  await select(page, "SMA crossover");
  await button(page, "Clear saved reference").click();
  await button(page, "Provider").click();
  await advanced(page);
  assert(await field(page, "Benchmark ticker").isDisabled());
  const provider = await post(page, "Run analysis", "/api/run");
  assert.equal(lastPost(requests).benchmark_ticker, "");
  assert(
    !("csv" in lastPost(requests)) && !("benchmark_csv" in lastPost(requests)),
  );
  assert.equal(provider.parameters.benchmark_source, null);
  await field(page, "Use benchmark").check();
  await field(page, "Benchmark ticker").fill("SPY");
  await post(page, "Run analysis", "/api/run");
  assert.equal(lastPost(requests).benchmark_ticker, "SPY");
  await history(page, 6);
  await field(drawer, "Filter by ticker").fill("");
  await capture(page, "history");
  await closeHistory(page);

  const lateRun = delayOnce(overrides, "/api/run", "POST");
  await field(view(page), "Primary ticker").fill("MSFT");
  await button(view(page), "Run analysis").click();
  await lateRun.started;
  await select(page, "Pairs trading");
  await lateRun.release();
  await heading(view(page), "Pairs trading").waitFor();
  assert.equal(
    await view(page)
      .getByRole("region", { name: /results$/ })
      .count(),
    0,
  );
  await select(page, "SMA crossover");
  await (
    await revealReport(page, "sma-tear-sheet")
  )
    .getByText("AAPL buy-and-hold")
    .waitFor();
  assert.equal(await field(view(page), "Primary ticker").inputValue(), "MSFT");
  await history(page, 7);
  await button(drawer, /^Load MSFT run/).waitFor();
}

async function loadHistoryItem(page, ticker, count, id) {
  const drawer = await history(page, count);
  if (id) await field(drawer, "Group duplicates").uncheck();
  const item = button(
    drawer,
    id ? `Load ${ticker} run ${id}` : new RegExp(`^Load ${ticker} run`),
  );
  id = (await item.getAttribute("aria-label")).split(" ").at(-1);
  const [response] = await Promise.all([
    responseFor(page, `/api/runs/${id}`),
    item.click(),
  ]);
  assert.equal(response.status(), 200);
  await drawer.waitFor({ state: "hidden" });
  await painted(page);
  return { id, snapshot: await response.json() };
}

async function history_sparse_legacy({ page, requests, errors }) {
  const { id, snapshot } = await loadHistoryItem(page, "OLD", 1);
  assert.deepEqual(snapshot, {
    ticker: "OLD",
    source: "CSV import",
    result: { metrics: { total_return: 0 }, legacy_note: { keep: [1, null] } },
  });
  assert.equal(postCount(requests), 0, "Replay must not submit");
  assert.deepEqual(
    errors,
    [],
    "Missing historical report fields must not crash replay",
  );
  await page
    .getByText(/Requested: not recorded.*Observed closes: not recorded/)
    .waitFor();
  for (const name of [
    "Start date",
    "End date",
    "Fast SMA",
    "Slow SMA",
    "Capital ($)",
  ])
    assert.equal(await field(page, name).inputValue(), "", name);
  assert.equal(
    await metric(page.locator("#sma-kpis"), "Total return").textContent(),
    "0.0%",
  );
  assert.equal(
    await metric(page.locator("#sma-kpis"), "Max drawdown").textContent(),
    "—",
  );
  const chart = page.locator("#sma-chart"),
    ledger = page.locator("#sma-ledger");
  for (const mode of ["Equity", "Price & SMA"]) {
    await button(chart, mode).click();
    await chart.getByText("No recorded values for this chart.").waitFor();
    assert(await button(chart, "Fills").isDisabled());
  }
  await revealReport(page, "sma-ledger");
  await ledger.getByText(/Fills were not recorded/i).waitFor();
  assert(await button(ledger, "Export CSV").isDisabled());
  assert.doesNotMatch(
    await view(page).innerText(),
    /\bundefined\b|0 of 0 fills/,
  );
  await layout(page, "history-sparse-legacy");
  assert.equal(postCount(requests), 0);
  await history(page, 1);
  const reread = await page.request.get(
    new URL(`/api/runs/${id}`, page.url()).href,
    { maxRedirects: 0 },
  );
  assert.equal(reread.status(), 200);
  assert.deepEqual(
    await reread.json(),
    snapshot,
    "No new or changed fields in the stored snapshot",
  );
}

async function seedSavedCsvRun(page, ticker, benchmark_ticker, source) {
  const response = await page.request.post(
    new URL("/api/run", page.url()).href,
    {
      data: {
        ticker,
        csv: shortPrices,
        fast: 1,
        slow: 2,
        capital: 10000,
        fee: 40,
        slippage: 60,
        start: "2024-01-01",
        end: "2024-01-31",
        benchmark_ticker,
      },
      maxRedirects: 0,
    },
  );
  const snapshot = await response.json();
  assert.equal(response.status(), 200, snapshot.error);
  assert.equal(snapshot.parameters.benchmark_source, source);
  assert.equal(snapshot.parameters.benchmark_ticker, benchmark_ticker);
  return snapshot;
}

async function requireReferenceResolution(page, requests, count, mention) {
  const outcome = Promise.race([
    responseFor(page, "/api/run").then(
      (response) => `submitted (HTTP ${response.status()})`,
    ),
    view(page)
      .getByRole("alert")
      .filter({ hasText: mention })
      .waitFor()
      .then(() => "blocked"),
  ]);
  await button(view(page), "Run analysis").click();
  assert.equal(
    await outcome,
    "blocked",
    "Run must await deliberate resolution of the saved CSV reference",
  );
  const error = await view(page).getByRole("alert").textContent();
  assert.match(error, /benchmark CSV/i);
  assert.match(error, /clear/i);
  assert.equal(
    postCount(requests),
    count,
    "No run while the reference is unresolved",
  );
}

async function history_saved_csv_reference({ page, requests }) {
  const primary = await seedSavedCsvRun(page, "AAPL", "AAPL", "primary");
  const provider = await seedSavedCsvRun(page, "LOCAL", "SPY", "twelve_data");
  await page.reload({ waitUntil: "networkidle" });
  assert.deepEqual((await loadHistoryItem(page, "AAPL", 2)).snapshot, primary);
  assert.equal(
    postCount(requests),
    0,
    "Loading a saved reference must not run",
  );
  const reference = (run) => ({
    source: run.parameters.benchmark_source,
    ticker: run.parameters.benchmark_ticker,
    beta: run.result.risk_metrics.beta,
    treynor: run.result.risk_metrics.treynor,
  });
  assert(
    Number.isFinite(primary.result.risk_metrics.beta) &&
      Number.isFinite(primary.result.risk_metrics.treynor),
    "Fixture must have benchmark risk metrics",
  );
  const repeated = await post(page, "Run analysis", "/api/run");
  assert.deepEqual(
    reference(repeated),
    reference(primary),
    "Rerun must preserve explicit local reuse and recorded benchmark metrics",
  );
  assert.equal(lastPost(requests).benchmark_ticker, "AAPL");
  assert(!("benchmark_csv" in lastPost(requests)));

  await field(page, "Primary ticker").fill("MSFT");
  await requireReferenceResolution(page, requests, 1, /AAPL/);
  await button(page, "Clear saved reference").click();
  await painted(page);
  assert.equal(
    postCount(requests),
    1,
    "Clearing the stale symbol must only edit the draft",
  );
  const edited = await post(page, "Run analysis", "/api/run");
  assert.equal(edited.ticker, "MSFT");
  assert.equal(edited.source, "CSV import");
  assert.equal(lastPost(requests).benchmark_ticker, "");
  assert.equal(edited.parameters.benchmark_source, null);

  const loaded = await loadHistoryItem(page, "LOCAL", 4);
  assert.deepEqual(loaded.snapshot, provider);
  assert.equal(postCount(requests), 2);
  await view(page)
    .getByText(/SPY.*Twelve Data.*benchmark CSV/i)
    .waitFor();
  await requireReferenceResolution(page, requests, 2, /SPY/);
  await advanced(page);
  const replacement = csv([20, 22, 18, 17, 19]);
  await paste(page, replacement, true);
  await view(page)
    .getByText(/Blank uses a generic label.*Remove CSV/i)
    .waitFor();
  await field(page, "Benchmark ticker").fill("");
  await painted(page);
  assert.equal(
    postCount(requests),
    2,
    "Pasting or relabeling the benchmark CSV must only edit the draft",
  );
  await button(page, "Remove CSV").waitFor();
  const replaced = await post(page, "Run analysis", "/api/run");
  assert.equal(
    replaced.parameters.benchmark_source,
    "csv",
    "Blanking the label must not remove the CSV",
  );
  assert.equal(replaced.parameters.benchmark_ticker, null);
  assert.equal(lastPost(requests).benchmark_csv, replacement);
  assert.equal(postCount(requests), 3);

  assert.deepEqual(
    (await loadHistoryItem(page, "LOCAL", 5, loaded.id)).snapshot,
    provider,
    "The saved reference must remain unchanged",
  );
  assert.equal(postCount(requests), 3);
  await button(page, "Clear saved reference").click();
  await painted(page);
  assert.equal(
    postCount(requests),
    3,
    "Clearing the saved provider reference must only edit the draft",
  );
  const cleared = await post(page, "Run analysis", "/api/run");
  assert.equal(cleared.source, "CSV import");
  assert.equal(cleared.parameters.benchmark_source, null);
  assert.equal(lastPost(requests).benchmark_ticker, "");
  assert(!("benchmark_csv" in lastPost(requests)));
  assert.equal(postCount(requests), 4);
  await layout(page, "history-saved-csv-reference");
}

const usd = (value) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    value,
  );
const pct = (value, digits = 2) => `${(value * 100).toFixed(digits)}%`;
const metric = (panel, label) =>
  panel.getByText(label, { exact: true }).locator("..").locator("dd").first();
const closeTo = (actual, expected, label) =>
  assert(
    Math.abs(actual - expected) < 1e-8,
    `${label}: expected ${expected}, got ${actual}`,
  );
const twoTrips = csv([10, 12, 9, 11, 10, 8, 10]);
const flatPrices = csv(Array(228).fill(100));
const gapPrices = csv([10, 12, 9, 7, 8])
  .replace("2024-01-03", "2024-02-01")
  .replace("2024-01-04", "2024-02-29")
  .replace("2024-01-05", "2024-04-30");
const chartTable = (chart, name) => chart.getByRole("table", { name });
async function openChartData(chart) {
  const details = chart.locator("details");
  if ((await details.getAttribute("open")) === null)
    await details.locator("summary").click();
}

async function sma_report({ page, requests }) {
  const kpis = page.locator("#sma-kpis"),
    chart = page.locator("#sma-chart"),
    ledger = page.locator("#sma-ledger");
  const toggle = (key) => chart.locator(`[data-series-toggle="${key}"]`);
  await heading(view(page), "No SMA results yet").waitFor();
  assert.equal(await kpis.count(), 0);
  await smaDates(page, "2024-01-01", "2024-01-31", 1, 2);
  await paste(page, shortPrices);
  await field(page, "Capital ($)").fill("20000");
  await field(page, "Slip (bps)").fill("60");
  await advanced(page);
  await field(page, "Commission (bps)").fill("40");
  await advanced(page, false);
  const { result } = await post(page, "Run analysis", "/api/run");
  const shares = 20000 / (9 * 1.01),
    proceeds = shares * 7 * 0.99;
  assert.deepEqual(result.trades, [
    { date: "2024-01-03", side: "BUY", price: 9 },
    { date: "2024-01-04", side: "SELL", price: 7 },
  ]);
  const [trip] = result.round_trips;
  assert.equal(result.round_trips.length, 1);
  for (const [key, value] of Object.entries({
    shares,
    costs: shares * 0.16,
    net_pnl: proceeds - 20000,
    net_return: proceeds / 20000 - 1,
    holding_days: 1,
    mae: 7 / 9 - 1,
    mfe: 0,
  }))
    closeTo(trip[key], value, key);
  closeTo(result.metrics.exposure, 0.25, "exposure");
  await kpis.getByText(`${usd(proceeds)} ending equity`).waitFor();
  assert.equal(await kpis.locator(".sma-kpi").count(), 6);
  assert.equal(
    await page.locator(".sma-details > details[open]").count(),
    0,
    "Secondary sections start closed",
  );
  await revealReport(page, "sma-tear-sheet");
  await revealReport(page, "sma-ledger");
  assert.equal(
    await metric(kpis, "Total return").textContent(),
    pct(proceeds / 20000 - 1, 1),
  );
  assert.equal(
    await metric(kpis, "Sharpe ratio").textContent(),
    result.risk_metrics.sharpe.toFixed(2),
  );
  assert.equal(
    await metric(
      page.locator("#sma-tear-sheet"),
      "Time in market",
    ).textContent(),
    "25.0%",
  );
  const trade = ledger.getByRole("row", { name: /2024-01-03.*2024-01-04/ });
  await trade.getByText(usd(proceeds - 20000), { exact: true }).waitFor();
  assert(await trade.getByText(usd(9), { exact: true }).isVisible());
  await chart.locator("[data-sma-drawdown]").waitFor();
  await openChartData(chart);
  const equityTable = chartTable(chart, "Strategy equity data");
  await equityTable
    .getByRole("columnheader", { name: "AAPL buy-and-hold" })
    .waitFor();
  await toggle("primary").click();
  assert.equal(await toggle("primary").getAttribute("aria-pressed"), "false");
  assert.equal(
    await equityTable
      .getByRole("columnheader", { name: "AAPL buy-and-hold" })
      .count(),
    0,
  );
  await toggle("primary").click();
  await toggle("strategy").click();
  assert.equal(
    await equityTable
      .getByRole("columnheader", { name: "Strategy equity" })
      .count(),
    0,
  );
  await toggle("strategy").click();
  await toggle("fills").click();
  assert.equal(await toggle("fills").getAttribute("aria-pressed"), "false");
  await toggle("fills").click();
  await button(chart, "Price & SMA").click();
  await openChartData(chart);
  const priceRow = chartTable(chart, "AAPL close data").getByRole("row", {
    name: /^2024-01-03/,
  });
  assert.deepEqual(await priceRow.getByRole("cell").allTextContents(), [
    "$9.00",
    "$12.00",
    "$11.00",
    "BUY $9.00",
  ]);
  await toggle("fills").click();
  assert.deepEqual(await priceRow.getByRole("cell").allTextContents(), [
    "$9.00",
    "$12.00",
    "$11.00",
  ]);
  await toggle("fills").click();
  await button(chart, "Rolling Sharpe").click();
  await chart
    .getByText(/needs 126 close-to-close returns and nonzero volatility/)
    .waitFor();

  await paste(page, twoTrips);
  await post(page, "Run analysis", "/api/run");
  const rows = ledger.locator("tbody tr[data-trade-id]");
  await ledger.getByText(/2 of 2 closed trades/).waitFor();
  const tradeIds = () => rows.getByRole("rowheader").allTextContents();
  assert.deepEqual(await tradeIds(), ["#2", "#1"]);
  await field(ledger, "Sort trades").selectOption("pnl_desc");
  assert.deepEqual(await tradeIds(), ["#1", "#2"]);
  await field(ledger, "Sort trades").selectOption("ret_desc");
  assert.deepEqual(await tradeIds(), ["#1", "#2"]);
  await button(ledger, "Winners").click();
  assert.deepEqual(await tradeIds(), ["#1"]);
  await field(ledger, "Filter trades by date or ID").fill("2024-01-06");
  await ledger.getByText("No rows match these filters.").waitFor();
  assert(await button(ledger, "Export CSV").isDisabled());
  await button(ledger, "Losers").click();
  assert.deepEqual(await tradeIds(), ["#2"]);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    button(ledger, "Export CSV").click(),
  ]);
  assert.equal(download.suggestedFilename(), "sma-trades.csv");
  const lines = fs
    .readFileSync(await download.path(), "utf8")
    .trim()
    .split(/\r?\n/);
  assert.equal(lines.length, 2);
  assert.match(lines[0], /trade_id,entry_date,exit_date,.*costs,net_pnl/);
  assert.match(lines[1], /^2,2024-01-05,2024-01-06,LONG,10,8,/);
  await field(ledger, "Filter trades by date or ID").fill("");
  await button(ledger, "All").click();

  await smaDates(page, "2024-01-01", "2024-04-30", 1, 2);
  await paste(page, gapPrices);
  await advanced(page);
  await field(page, "Benchmark ticker").fill("AAPL");
  await paste(
    page,
    "date,close\n2024-01-02,20\n2024-02-01,21\n2024-02-29,22\n2024-04-30,23",
    true,
  );
  await post(page, "Run analysis", "/api/run");
  await revealReport(page, "sma-seasonality");
  const march = page.locator('#sma-seasonality [data-month="2024-03"]'),
    april = page.locator('#sma-seasonality [data-month="2024-04"]');
  await april.waitFor();
  for (const cell of [march, april]) {
    assert.equal(await cell.getAttribute("data-state"), "gap");
    assert.match(await cell.textContent(), /Unavailable/);
  }
  assert.match(
    await page.locator('#sma-seasonality [data-month="2024-02"]').textContent(),
    /\d+\.\d+%/,
  );
  await button(chart, "Equity").click();
  assert(await toggle("reference").isDisabled());
  assert(await toggle("primary").isDisabled());
  await page.locator("#sma-tear-sheet > summary").click();
  await chart
    .getByRole("link", { name: "See the shared-period comparison" })
    .click();
  assert.equal(new URL(page.url()).hash, "#sma-attribution-heading");
  await page.getByText(/Shared closes: 2024-01-02 to 2024-04-30/).waitFor();
  await page
    .locator("#sma-tear-sheet")
    .getByText("AAPL (CSV)", { exact: true })
    .waitFor();
  await button(view(page), "Remove CSV").click();

  await smaDates(page, "2024-01-01", "2024-08-31", 2, 3);
  await paste(page, flatPrices);
  await field(page, "Include sensitivity grid").check();
  await post(page, "Run analysis", "/api/run");
  const grid = await revealReport(page, "sma-grid"),
    apply = button(grid, "Apply 20/50 windows");
  await apply.waitFor();
  assert.equal(
    await metric(kpis, "Sharpe ratio").textContent(),
    "—",
    "legacy numeric Sharpe must not replace nullable risk Sharpe",
  );
  assert.match(
    await apply.getAttribute("aria-description"),
    /Sharpe unavailable/,
  );
  await button(chart, "Rolling Sharpe").click();
  await chart
    .getByText(/needs 126 close-to-close returns and nonzero volatility/)
    .waitFor();
  const beforeApply = requests.length;
  await apply.click();
  assert.equal(await field(page, "Fast SMA").inputValue(), "20");
  assert.equal(await field(page, "Slow SMA").inputValue(), "50");
  await page
    .locator("#sma-tear-sheet")
    .getByText("SMA (2/3) Strategy")
    .waitFor();
  assert.equal(requests.length, beforeApply, "grid click must be draft-only");
  await history(page, 5);
  await closeHistory(page);

  await paste(page, longPrices);
  const varied = await post(page, "Run analysis", "/api/run");
  const selected = varied.result.sensitivity.cells.find(
    (cell) => cell.fast === 20 && cell.slow === 50,
  );
  assert.equal(selected.total_return, varied.result.metrics.total_return);
  assert.equal(selected.sharpe, varied.result.risk_metrics.sharpe);
  await chart.getByRole("img", { name: /Rolling 126-return Sharpe/ }).waitFor();
  await openChartData(chart);
  const rolling = chartTable(chart, "Rolling 126-return Sharpe data");
  const equity = varied.result.equity;
  assert.equal(
    await rolling
      .getByRole("row", { name: new RegExp(`^${equity[125].date}`) })
      .getByRole("cell")
      .textContent(),
    "—",
  );
  const returns = equity
    .slice(1, 127)
    .map((point, i) => point.value / equity[i].value - 1);
  const mean = returns.reduce((sum, x) => sum + x, 0) / 126;
  const expected =
    mean *
    Math.sqrt(
      (252 * 125) / returns.reduce((sum, x) => sum + (x - mean) ** 2, 0),
    );
  assert.equal(
    await rolling
      .getByRole("row", { name: new RegExp(`^${equity[126].date}`) })
      .getByRole("cell")
      .textContent(),
    expected.toFixed(2),
  );
  await chart.locator("summary").click();
  await button(chart, "Equity").click();
  await advanced(page, false);
  const openSummaries = page.locator(".sma-details > details[open] > summary");
  for (let remaining = await openSummaries.count(); remaining > 0; remaining--)
    await openSummaries.first().click();
  assert.equal(await openSummaries.count(), 0);
  await layout(page, "sma-report", true);
  await page.setViewportSize({ width: 320, height: 740 });
  const plot = chart.locator(".sma-chart-host");
  await plot.scrollIntoViewIfNeeded();
  await painted(page);
  const frame = await plot.boundingBox();
  await page.mouse.move(frame.x + 12, frame.y + 30);
  const readout = chart.locator(".sma-plot-readout strong");
  await readout.waitFor();
  const leftDate = await readout.textContent();
  assert.match(
    leftDate,
    /^2024-01-/,
    `phone resize must keep the start in view; left chart date was ${leftDate}`,
  );
  for (const id of ["sma-seasonality", "sma-grid", "sma-ledger"])
    await revealReport(page, id);
  for (const name of [
    "Scrollable monthly returns",
    /Scrollable (SMA )?sensitivity/,
    "Scrollable execution ledger",
  ]) {
    const region = view(page).getByRole("region", { name });
    assert(
      await region.evaluate((el) => el.scrollWidth > el.clientWidth),
      `${name} should scroll inside its panel`,
    );
    await region.focus();
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(
      (el) => el.scrollLeft > 0,
      await region.elementHandle(),
    );
  }
  assert.equal(postCount(requests), 5);
}
const results = (page, name) =>
  view(page).getByRole("region", { name: `${name} results`, exact: true });
async function researchDates(page) {
  await field(view(page), "Start date").fill("2024-01-01");
  await field(view(page), "End date").fill("2024-08-31");
}

async function research_and_intraday({ page, requests, overrides }) {
  await select(page, "Market regimes");
  await researchDates(page);
  await paste(page, "date,close\n2024-01-01,bad");
  await post(page, "Run analysis", "/api/analyze", 400);
  await view(page).getByRole("alert").waitFor();
  await paste(page, flatPrices);
  await post(page, "Run analysis");
  const markov = results(page, "Market regimes");
  const matrix = markov.getByRole("table", {
    name: "Markov State Transition Matrix",
  });
  const row = (label) =>
    matrix.getByRole("row").filter({
      has: page.getByRole("rowheader", { name: label, exact: true }),
    });
  await matrix.waitFor();
  assert.deepEqual(
    await row("High Volatility").getByRole("cell").allTextContents(),
    ["Unavailable", "Unavailable"],
  );
  assert.deepEqual(
    await row("Low Volatility").getByRole("cell").allTextContents(),
    ["100.00%", "0.00%"],
  );
  for (const label of ["20-Day Realized Vol", "Median Threshold"])
    assert.equal(await metric(markov, label).textContent(), "0.00%");
  await markov.getByText("208 days", { exact: true }).waitFor();
  await markov.getByText("0 days", { exact: true }).waitFor();
  await paste(page, longPrices);
  const { result: regimes } = await post(page, "Run analysis");
  await markov
    .getByText(pct(regimes.current_volatility), { exact: true })
    .first()
    .waitFor();
  assert.equal(
    await metric(markov, "20-Day Realized Vol").textContent(),
    pct(regimes.current_volatility),
  );
  assert.equal(
    await metric(markov, "Median Threshold").textContent(),
    pct(regimes.median_volatility),
  );
  assert.equal(
    (await metric(markov, "Current Regime").textContent()).toLowerCase(),
    regimes.current_regime,
  );
  for (const [i, label] of ["Low Volatility", "High Volatility"].entries()) {
    assert.deepEqual(
      await row(label).getByRole("cell").allTextContents(),
      regimes.transition_matrix[i].map((x) => pct(x)),
    );
  }
  await capture(page, "markov");
  await layout(page, "markov");

  await select(page, "Monte Carlo");
  await researchDates(page);
  await paste(page, longPrices);
  await field(view(page), /^Simulated paths/).fill("100");
  await field(view(page), /^Horizon/).fill("21");
  const { result: sim } = await post(page, "Run analysis");
  const monte = results(page, "Monte Carlo"),
    terminal = sim.fan.at(-1);
  await monte
    .getByText("Scenarios only, not a probability forecast.")
    .waitFor();
  for (const [label, value] of [
    ["Median End Value", terminal.p50],
    ["95th Percentile", terminal.p95],
    ["5th Percentile", terminal.p5],
  ])
    assert.equal(await metric(monte, label).textContent(), usd(value));
  assert.equal(
    await metric(monte, "Loss Scenarios").textContent(),
    pct(sim.probability_of_loss),
  );
  assert(await monte.getByText(/Day 0 is its last observed close/).isVisible());
  await capture(page, "monte-carlo");
  await layout(page, "monte-carlo");

  await select(page, "Graham valuation");
  const lookup = button(view(page), "Lookup Yahoo"),
    eps = field(view(page), /^Current EPS/);
  failOnce(
    overrides,
    "/api/yahoo-fundamentals",
    "Fixture fundamentals unavailable",
    "POST",
  );
  await lookup.click();
  await view(page)
    .getByRole("status")
    .filter({ hasText: "Fixture fundamentals unavailable" })
    .waitFor();
  assert.equal(await eps.inputValue(), "5");
  const late = delayOnce(overrides, "/api/yahoo-fundamentals", "POST");
  await lookup.click();
  await late.started;
  await eps.fill("4");
  await late.release();
  assert.equal(await eps.inputValue(), "4");
  await lookup.click();
  await view(page)
    .getByRole("status")
    .filter({ hasText: /Forward EPS 7.2 \(not a five-year forecast\)/ })
    .waitFor();
  assert.equal(await eps.inputValue(), "6");
  await eps.fill("4");
  await field(view(page), /^Growth estimate/).fill("6");
  await field(view(page), /^AAA bond yield/).fill("5");
  await field(view(page), /^Market price/).fill("70");
  await post(page, "Run analysis");
  const graham = results(page, "Graham valuation");
  const sensitivity = graham.getByRole("table", {
    name: "Intrinsic Value Sensitivity Matrix",
  });
  await sensitivity.getByText("$72.16", { exact: true }).waitFor();
  assert.equal(await metric(graham, "Estimated Value").textContent(), "$72.16");
  assert.equal(
    await sensitivity.locator("[data-submitted]").textContent(),
    "$72.16",
  );
  assert(await sensitivity.getByText("$86.24", { exact: true }).isVisible());
  await eps.fill("5");
  assert.equal(
    await sensitivity.locator("[data-submitted]").textContent(),
    "$72.16",
    "sensitivity uses submitted inputs",
  );
  await capture(page, "graham");
  await layout(page, "graham");

  await select(page, "India market watch");
  await view(page).getByText("Within regular NSE hours").waitFor();
  assert.match(
    await view(page).locator(".market-session-status time").getAttribute("datetime"),
    /T10:00:00\+05:30$/,
  );
  assert.match(
    await view(page)
      .getByRole("link", { name: "Open full India heatmap" })
      .getAttribute("href"),
    /^https:\/\/www\.tradingview\.com\//,
  );
  await heading(view(page), "FII / DII Cash Market Activity")
    .locator("..")
    .getByText("Unavailable.", { exact: true })
    .waitFor();
  const [market] = await Promise.all([
    responseFor(page, "/api/market-watch"),
    button(view(page), "Refresh status").click(),
  ]);
  assert.equal(market.status(), 200);
  await capture(page, "market-watch");
  await layout(page, "market-watch");

  await select(page, "Intraday Seasonality");
  const intraday = field(view(page), "Paste CSV (timestamp,close)"),
    interval = field(view(page), "Bar interval");
  assert.equal(await interval.inputValue(), "15");
  const invalid = responseFor(page, "/api/analyze");
  await intraday.fill(shortPrices);
  assert.equal((await invalid).status(), 400);
  await view(page).getByRole("alert").waitFor();
  const initial = responseFor(page, "/api/analyze");
  await intraday.fill(intradayPrices);
  assert.equal((await initial).status(), 200);
  assert.deepEqual(lastPost(requests), {
    kind: "intraday_seasonality",
    interval_minutes: 15,
    csv: intradayPrices,
  });
  const table = view(page).getByRole("table", {
    name: "Mean returns by weekday and bar close",
  });
  for (const name of [
    "Mon 09:30, +0.33% mean return, n=3",
    "Mon 09:45, 0.00% mean return, n=3",
    "Mon 10:00, -2.00% mean return, n=3",
    "Tue 09:30, unavailable (below minimum samples), n=1",
    "Wed 09:30, unobserved, n=0",
  ])
    await table.getByRole("cell", { name, exact: true }).waitFor();
  assert.equal(await table.getByRole("rowheader").count(), 7);
  await view(page)
    .getByText(/15-minute cadence · 16 closes · 12 eligible intervals/)
    .waitFor();
  await layout(page, "intraday", true);
  const cadence = responseFor(page, "/api/analyze");
  await interval.selectOption("30");
  assert.equal(
    (await cadence).status(),
    400,
    "the pasted 15-minute bars have no eligible 30-minute pair",
  );
  assert.equal(lastPost(requests).interval_minutes, 30);
  await view(page).getByRole("alert").waitFor();
  assert.equal(await table.count(), 0);
  const thirtyMinuteCsv = intradayPrices
    .split(String.fromCharCode(10))
    .filter(
      (row) =>
        row.startsWith("timestamp") ||
        row.includes("T09:30:") ||
        row.includes("T10:00:"),
    )
    .join(String.fromCharCode(10));
  const replacement = responseFor(page, "/api/analyze");
  await intraday.fill(thirtyMinuteCsv);
  assert.equal((await replacement).status(), 200);
  await view(page)
    .getByText(/30-minute cadence · 8 closes · 4 eligible intervals/)
    .waitFor();
  await table
    .getByRole("cell", {
      name: "Mon 10:00, -2.00% mean return, n=3",
      exact: true,
    })
    .waitFor();
  const latePreview = delayOnce(overrides, "/api/analyze", "POST");
  await intraday.fill(thirtyMinuteCsv + String.fromCharCode(10));
  await latePreview.started;
  await intraday.fill("");
  await latePreview.release();
  assert.equal(
    await table.count(),
    0,
    "clearing a draft drops any late analysis",
  );
  assert.equal(await view(page).getByRole("alert").count(), 0);
  failOnce(
    overrides,
    "/api/analyze",
    "Fixture intraday analysis unavailable",
    "POST",
  );
  const failed = responseFor(page, "/api/analyze");
  await intraday.fill(thirtyMinuteCsv);
  assert.equal((await failed).status(), 503);
  await view(page).getByRole("alert").waitFor();
  await post(page, "Analyze");
  await table
    .getByRole("cell", {
      name: "Mon 10:00, -2.00% mean return, n=3",
      exact: true,
    })
    .waitFor();
  assert.equal(postCount(requests), 0);
  await history(page, 1);
  await closeHistory(page);
}

async function benchmark_controls({ page, requests }) {
  const enabled = field(view(page), "Use benchmark");
  const ref = field(view(page), "Benchmark ticker");
  await smaDates(page, "2024-01-01", "2024-01-31", 1, 2);
  await advanced(page);
  await enabled.waitFor();
  assert(await enabled.isChecked());
  assert.equal(await ref.inputValue(), "SPY");
  await layout(page, "sma-benchmark", true);
  await enabled.focus();
  await page.keyboard.press("Space");
  assert(!(await enabled.isChecked()));
  assert(await ref.isDisabled());
  await post(page, "Run analysis", "/api/run");
  assert.equal(lastPost(requests).benchmark_ticker, "");
  await enabled.check();
  await ref.fill("MSFT");
  await post(page, "Run analysis", "/api/run");
  assert.equal(lastPost(requests).benchmark_ticker, "MSFT");
  await paste(page, shortPrices);
  await ref.fill("MSFT");
  await paste(page, csv([20, 21, 22, 23, 24]), true);
  await enabled.uncheck();
  await post(page, "Run analysis", "/api/run");
  assert.equal(lastPost(requests).benchmark_ticker, "");
  assert(!("benchmark_csv" in lastPost(requests)));
  await enabled.check();
  await post(page, "Run analysis", "/api/run");
  assert.equal(lastPost(requests).benchmark_ticker, "MSFT");
  assert(lastPost(requests).benchmark_csv);

  const before = requests.filter((req) => req.method === "POST").length;
  for (const name of [
    "Market regimes",
    "Monte Carlo",
    "Efficient frontier",
    "Pairs trading",
    "Graham paper strategy",
    "Momentum Trading",
    "Trend Following",
    "Mean Reversion",
    "Breakout Trading",
  ]) {
    await select(page, name);
    await enabled.waitFor();
    assert(await enabled.isChecked(), name);
    assert.equal(await ref.inputValue(), "SPY", name);
    await enabled.uncheck();
    assert(await ref.isDisabled(), name);
  }
  assert.equal(requests.filter((req) => req.method === "POST").length, before);
  await select(page, "Pairs trading");
  await researchDates(page);
  await ref.fill("MSFT");
  await post(page, "Run analysis");
  assert.equal(lastPost(requests).benchmark_ticker, "MSFT");
  await enabled.uncheck();
  const withoutPairBenchmark = await post(page, "Run analysis");
  assert.equal(lastPost(requests).benchmark_ticker, "");
  assert.equal(withoutPairBenchmark.result.benchmark, null);
  assert.deepEqual(lastPost(requests).tickers, ["AAPL", "MSFT"]);

  await select(page, "Monte Carlo");
  await researchDates(page);
  await field(view(page), "Primary ticker").fill("SPY");
  await field(view(page), /^Simulated paths/).fill("100");
  await field(view(page), /^Horizon/).fill("21");
  await ref.fill("MSFT");
  await post(page, "Run analysis");
  const plot = results(page, "Monte Carlo").locator(".monte-carlo-plot");
  await plot.getByText("● MSFT buy-and-hold", { exact: true }).waitFor();
  await layout(page, "monte-carlo-benchmark", true);
  await enabled.uncheck();
  await post(page, "Run analysis");
  await plot
    .getByText("● MSFT buy-and-hold", { exact: true })
    .waitFor({ state: "hidden" });
  assert.equal(
    await plot.getByText(/S&P 500/).count(),
    0,
    "primary SPY is not a separate benchmark",
  );
  await select(page, "Market regimes");
  await field(view(page), "Primary ticker").fill("AAPL");
  await researchDates(page);
  await paste(page, longPrices);
  assert(await enabled.isChecked());
  assert.equal(
    await ref.inputValue(),
    "",
    "CSV starts with no provider benchmark",
  );
  await post(page, "Run analysis");
  assert.equal(lastPost(requests).benchmark_ticker, "");
  await layout(page, "benchmark-controls", true);
}

async function retained_workspaces({ page, requests }) {
  const submits = [
    ["Pairs trading", "Run analysis", "Recent Signal Log"],
    ["Efficient frontier", "Run analysis", "EXPECTED ANNUAL RETURN"],
    ["Options pricing", "Recalculate", "Price sensitivity"],
    [
      "Graham paper strategy",
      "Run analysis",
      "Illustrative paper test with hindsight",
    ],
    ["Momentum Trading", "Run analysis", "Total return"],
    ["Trend Following", "Run analysis", "Total return"],
    ["Mean Reversion", "Run analysis", "Total return"],
    ["Breakout Trading", "Run analysis", "Total return"],
    ["Market Making", "Run simulation", "Ending inventory"],
  ];
  const navigation = page.getByRole("navigation", { name: "Research modules" });
  await button(navigation, "Research dashboard").waitFor();
  assert.equal(
    await navigation.getByRole("button").count(),
    18,
    "Dashboard, 15 original workspaces, Reverse DCF and Correlation Galaxy",
  );
  for (const [name, label, expected] of submits) {
    await select(page, name);
    await heading(view(page), name).waitFor();
    if (!["Options pricing", "Market Making"].includes(name))
      await researchDates(page);
    if (
      [
        "Graham paper strategy",
        "Momentum Trading",
        "Trend Following",
        "Mean Reversion",
        "Breakout Trading",
      ].includes(name)
    )
      await paste(page, flatPrices);
    if (name === "Market Making") {
      await field(view(page), "Event count").fill("10");
      await field(view(page), /^Quoted spread/).fill("500");
    }
    const { result } = await post(page, label);
    const panel = results(page, name);
    await panel.getByText(expected, { exact: true }).waitFor();
    if (name === "Options pricing") {
      await button(panel, "Put Greeks").click();
      await heading(panel, "Greeks for the put").waitFor();
    }
    if (name === "Market Making") {
      assert.equal(result.metrics.trades, 0);
      await panel.getByText("No simulated fills.").waitFor();
    } else if (
      [
        "Graham paper strategy",
        "Momentum Trading",
        "Trend Following",
        "Mean Reversion",
        "Breakout Trading",
      ].includes(name)
    ) {
      assert.equal((result.strategy ?? result).metrics.trades, 0);
      assert.equal(
        await panel.getByRole("table", { name: "Recent paper trades" }).count(),
        0,
      );
    }
    if (name === "Pairs trading") await layout(page, "pairs", true);
  }
  assert.equal(postCount(requests), 0);
  await history(page, 1);
}
// Contract-only data. No mocks or samples are bundled into the app.
const points = (text) =>
  text
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => {
      const [date, value] = line.split(",");
      return { date, value: Number(value) };
    });
const risk = {
  sharpe: null,
  sortino: null,
  win_rate: null,
  risk_reward: null,
  closed_trades: 0,
  beta: null,
  treynor: null,
};
function fixtureRun(body) {
  const prices = points(body.csv || longPrices).filter(
    (p) => p.date >= body.start && p.date <= body.end,
  );
  const from = prices[0].date,
    to = prices.at(-1).date,
    capital = Number(body.capital),
    fast = Number(body.fast),
    slow = Number(body.slow);
  // Known trade dates for these two fixtures; this stub is not the SMA engine.
  const executions =
    fast === 1 && slow === 2
      ? prices.map((p) => p.value).join(",") === "10,12,9,7,8"
        ? [[2, 3]]
        : body.csv === twoTrips
          ? [
              [2, 3],
              [4, 5],
            ]
          : []
      : [];
  const cost = (Number(body.fee) + Number(body.slippage)) / 10000;
  const flat = prices.every((p) => p.value === prices[0].value);
  const trades = [],
    round_trips = [];
  let cash = capital,
    holdings = 0,
    active;
  const equity = prices.map(({ date, value }, i) => {
    if (executions.some(([entry]) => entry === i)) {
      active = { date, price: value, cash };
      holdings = cash / (value * (1 + cost));
      cash = 0;
      trades.push({ date, side: "BUY", price: value });
    } else if (executions.some(([, exit]) => exit === i)) {
      cash = holdings * value * (1 - cost);
      round_trips.push({
        entry_date: active.date,
        exit_date: date,
        entry_price: active.price,
        exit_price: value,
        shares: holdings,
        costs: holdings * (active.price + value) * cost,
        net_pnl: cash - active.cash,
        net_return: cash / active.cash - 1,
        holding_days: 1,
        mae: Math.min(0, value / active.price - 1),
        mfe: Math.max(0, value / active.price - 1),
      });
      trades.push({ date, side: "SELL", price: value });
      holdings = 0;
    }
    return {
      date,
      value: executions.length
        ? cash + holdings * value
        : flat
          ? capital
          : capital * (1 + i * 0.001),
    };
  });
  const total_return = equity.at(-1).value / capital - 1;
  const compare = (series, label) => ({
    label,
    total_return: series.at(-1).value / series[0].value - 1,
    equity: series.map((p) => ({
      date: p.date,
      value: (p.value * capital) / series[0].value,
    })),
  });
  const comparison = body.benchmark_csv
    ? points(body.benchmark_csv)
    : body.benchmark_ticker
      ? prices.map((p, i) => ({ date: p.date, value: 40 + i / 10 }))
      : null;
  const referenceName = body.benchmark_ticker || null;
  const dates = new Set(comparison?.map((p) => p.date));
  const primary = comparison ? prices.filter((p) => dates.has(p.date)) : prices;
  const comparisons = [compare(primary, `${body.ticker} buy-and-hold`)];
  const benchmark = body.benchmark_csv
    ? `${referenceName || "Benchmark"} (CSV)`
    : referenceName;
  if (comparison)
    comparisons.push(
      compare(
        comparison,
        body.benchmark_csv ? benchmark : `${benchmark} buy-and-hold`,
      ),
    );
  const average = (i, n) =>
    i >= n
      ? prices.slice(i - n, i).reduce((sum, p) => sum + p.value, 0) / n
      : null;
  const f = [10, 15, 20, 30, 50],
    s = [40, 50, 100, 150, 200];
  const sensitivity =
    body.include_grid && prices.length > 40
      ? {
          fast: f,
          slow: s,
          cells: f.flatMap((fast) =>
            s
              .filter((slow) => slow < prices.length && slow > fast)
              .map((slow) => ({
                fast,
                slow,
                total_return: flat ? 0 : total_return,
                sharpe: flat ? null : 0.75,
              })),
          ),
        }
      : undefined;
  return {
    ticker: body.ticker,
    fast,
    slow,
    from,
    to,
    source: body.csv ? "CSV import" : "Twelve Data adjusted daily close",
    parameters: {
      start: body.start,
      end: body.end,
      capital,
      fee: Number(body.fee),
      slippage: Number(body.slippage),
      benchmark_ticker: referenceName,
      benchmark_source: body.benchmark_csv
        ? "csv"
        : referenceName
          ? "twelve_data"
          : null,
    },
    result: {
      metrics: {
        total_return,
        max_drawdown: Math.min(0, total_return),
        annualized_return: flat ? 0 : total_return,
        volatility: flat ? 0 : 0.2,
        sharpe: flat ? 0 : 0.75,
        trades: trades.length,
        exposure: executions.length / (prices.length - 1),
      },
      risk_metrics: {
        ...risk,
        sharpe: flat ? null : 0.75,
        win_rate: round_trips.length
          ? round_trips.filter((trip) => trip.net_pnl > 0).length /
            round_trips.length
          : null,
        closed_trades: round_trips.length,
      },
      equity,
      price_series: prices.map((p, i) => ({
        ...p,
        fast_sma: average(i, fast),
        slow_sma: average(i, slow),
      })),
      trades,
      round_trips,
      comparisons,
      benchmark,
      ...(sensitivity && { sensitivity }),
    },
  };
}
function mockStore() {
  const legacy = fixtureRun({
    ticker: "LEGACY",
    csv: csv([10, 12, 9, 7, 8], Date.UTC(2000, 0, 1)),
    start: "2000-01-01",
    end: "2000-01-05",
    fast: 1,
    slow: 2,
    capital: 10000,
    fee: 40,
    slippage: 60,
  });
  delete legacy.parameters;
  delete legacy.result.round_trips;
  delete legacy.result.metrics.exposure;
  return new Map([[1, legacy]]);
}
function mockResponse({ path: url, body }, store) {
  if (url === "/api/runs")
    return [
      200,
      Array.from(store)
        .reverse()
        .slice(0, 12)
        .map(([id, run]) => ({
          id,
          created: "2026-12-09T12:30:00Z",
          ticker: run.ticker,
          source: run.source,
          metrics: run.result.metrics,
        })),
    ];
  if (/^\/api\/runs\/\d+$/.test(url)) {
    const snapshot = store.get(Number(url.split("/").at(-1)));
    return snapshot ? [200, snapshot] : [404, { error: "Saved run not found" }];
  }
  if (url === "/api/run") {
    if (
      body.csv !== undefined &&
      (!body.csv.startsWith("date,close\n") ||
        points(body.csv).some((p) => !Number.isFinite(p.value)))
    )
      return [400, { error: "Invalid daily CSV close" }];
    if (
      points(body.csv || longPrices).filter(
        (p) => p.date >= body.start && p.date <= body.end,
      ).length <= Number(body.slow)
    )
      return [400, { error: "Not enough daily closes" }];
    const run = fixtureRun(body);
    store.set(store.size + 1, run);
    return [200, run];
  }
  if (url === "/api/yahoo-fundamentals")
    return [
      200,
      {
        ticker: "AAPL",
        name: "Apple Inc.",
        currency: "USD",
        source: "Yahoo Finance",
        trailing_eps: 6,
        forward_eps: 7.2,
        forward_eps_growth_percent: 20,
        market_price: 192,
      },
    ];
  if (url === "/api/market-watch") return [200, marketStatus];
  if (url === "/api/analyze") return mockAnalysis(body);
  return [404, { error: `Missing fixture for ${url}` }];
}
const marketStatus = {
  region: "India",
  as_of_ist: "2026-12-09T10:00:00+05:30",
  regular_session_window: true,
  session_note:
    "Regular NSE hours are Monday–Friday, 09:15–15:30 IST; this clock does not check exchange holidays or special sessions.",
  source: "TradingView embedded widgets",
  indices: [
    { name: "Nifty 50", symbol: "NSE:NIFTY" },
    { name: "Sensex", symbol: "BSE:SENSEX" },
    { name: "Nifty Bank", symbol: "NSE:BANKNIFTY" },
  ],
  heatmap: {
    data_source: "NIFTY50",
    grouping: "sector",
    source_url:
      "https://www.tradingview.com/widget-docs/widgets/heatmaps/legacy-stock-heatmap/",
  },
  sectors_url:
    "https://www.tradingview.com/markets/stocks-india/sectorandindustry-sector/",
  news: {
    mode: "TradingView embedded news widget",
    symbol: "NSE:NIFTY",
    source_url:
      "https://www.tradingview.com/widget-docs/widgets/news/news-feed/",
  },
  native_quote_note:
    "Native Indian quotes and sector rankings are unavailable with the current data plan.",
};
function mockSectorRotation(body) {
  const window = Math.min(
    60,
    Math.max(5, Math.round(Number(body.momentum_window) || 20)),
  );
  const weeklyWindow = Math.max(2, Math.round(window / 5));
  const end = new Date("2026-12-09T00:00:00Z");
  const dailyDates = [];
  for (let cursor = new Date(end); dailyDates.length < 30; ) {
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) dailyDates.push(cursor.toISOString().slice(0, 10));
    cursor = new Date(cursor.getTime() - 86400000);
  }
  dailyDates.reverse();
  const weeklyDates = dailyDates.filter((_, index) => index % 5 === 4);
  const sectors = [
    ["NIFTYBANK", "Bank", "#338ced"],
    ["NIFTYFINANCIALSERVICES", "Financial Services", "#e76624"],
    ["NIFTYAUTO", "Auto", "#00a888"],
    ["NIFTYFMCG", "FMCG", "#d28e05"],
    ["NIFTYIT", "IT", "#e24d8b"],
    ["NIFTYPHARMA", "Pharma", "#0aac23"],
    ["NIFTYENERGY", "Energy", "#9887ef"],
    ["NIFTYMETAL", "Metal", "#eb6263"],
    ["NIFTYREALTY", "Realty", "#5bc8e8"],
    ["NIFTYINFRA", "Infrastructure", "#b5cf4c"],
    ["NIFTYPSUBANK", "PSU Bank", "#c58fe8"],
    ["NIFTYCONSUMERDURABLES", "Consumer Durables", "#c2a17f"],
  ];
  const benchmarks = [
    ["NIFTY50", "Nifty 50"],
    ["NIFTY100", "Nifty 100"],
    ["NIFTY500", "Nifty 500"],
  ];
  const round = (value) => Math.round(value * 10000) / 10000;
  const seriesFor = (dates, seed) =>
    sectors.map(([key], index) => ({
      key,
      rs: dates.map((_, frame) =>
        round(100 + (index - 5.5) * 1.8 + 5.5 * Math.sin(frame / 3 + index * 0.8 + seed)),
      ),
      momentum: dates.map((_, frame) =>
        round((index - 5.5) * 0.5 + 8.5 * Math.cos(frame / 4 + index * 0.65 + seed)),
      ),
    }));
  const frames = (dates, seed, label, momentum_window) => ({
    label,
    momentum_window,
    dates,
    benchmarks: Object.fromEntries(
      benchmarks.map(([key, name], index) => [
        key,
        { key, name, series: seriesFor(dates, seed + index * 0.4) },
      ]),
    ),
  });
  return {
    kind: "sector_rotation",
    demo: false,
    market: "IN",
    currency: "INR",
    provider: "yfinance",
    provider_source: "Yahoo Finance price-index closes (test fixture)",
    source: "Yahoo Finance price-index closes (test fixture)",
    fallback: false,
    stale: false,
    fetched_at: "2026-12-09T12:00:00Z",
    as_of: dailyDates.at(-1),
    from: dailyDates[0],
    to: dailyDates.at(-1),
    baseline_date: dailyDates[0],
    price_basis: "price_index_close",
    provider_price_basis: "price_index_close",
    session_basis: "NSE trading sessions aligned across all indices",
    momentum_window: window,
    weekly_momentum_window: weeklyWindow,
    excluded_placeholder_rows: 2,
    normalization: "100 = sector to benchmark close ratio at the first aligned session",
    method:
      "Custom aligned relative-strength and momentum calculation; not Relative Rotation Graph (RRG).",
    benchmarks: benchmarks.map(([key, name]) => ({ key, name, symbol: key })),
    sectors: sectors.map(([key, name, color]) => ({ key, name, color })),
    timeframes: {
      daily: frames(dailyDates, 0, "Daily", window),
      weekly: frames(weeklyDates, 1.3, "Weekly", weeklyWindow),
    },
  };
}
function mockAnalysis(body) {
  const { kind } = body,
    symbols = body.tickers || (body.ticker ? [body.ticker] : []);
  const history = points(shortPrices).map((p) => ({
    date: p.date,
    value: p.value * 1000,
  }));
  const sample = {
    metrics: {
      total_return: 0,
      max_drawdown: 0,
      trades: 0,
      ending_value: 10000,
    },
    method: "Offline test fixture",
    equity: history.map((p) => ({ ...p, value: 10000 })),
    trades: [],
    risk_metrics: risk,
    comparisons: [],
    benchmark: null,
  };
  let result;
  if (kind === "intraday_seasonality") {
    if (!body.csv.startsWith("timestamp,close\n"))
      return [
        400,
        { error: "Paste intraday CSV with timestamp and close columns." },
      ];
    if (body.interval_minutes === 30 && body.csv.includes("T09:45:"))
      return [400, { error: "No adjacent 30-minute bars" }];
    if (body.interval_minutes === 30)
      return [
        200,
        {
          kind,
          source: "Intraday CSV import",
          result: {
            interval_minutes: 30,
            min_count: 3,
            bar_count: 8,
            observation_count: 4,
            from: "2024-01-08",
            to: "2024-01-23",
            slots: ["10:00"],
            cells: [
              { weekday: 0, time: "10:00", count: 3, mean_return: -0.02 },
              { weekday: 1, time: "10:00", count: 1, mean_return: null },
            ],
          },
        },
      ];
    return [
      200,
      {
        kind,
        source: "Intraday CSV import",
        result: {
          interval_minutes: 15,
          min_count: 3,
          bar_count: 16,
          observation_count: 12,
          from: "2024-01-08",
          to: "2024-01-23",
          slots: ["09:30", "09:45", "10:00"],
          cells: [
            { weekday: 0, time: "09:30", count: 3, mean_return: 0.01 / 3 },
            { weekday: 0, time: "09:45", count: 3, mean_return: 0 },
            { weekday: 0, time: "10:00", count: 3, mean_return: -0.02 },
            ...["09:30", "09:45", "10:00"].map((time) => ({
              weekday: 1,
              time,
              count: 1,
              mean_return: null,
            })),
          ],
        },
      },
    ];
  }
  if (body.csv && points(body.csv).some((p) => !Number.isFinite(p.value)))
    return [400, { error: "Invalid daily CSV close" }];
  if (kind === "markov_regimes") {
    const flat = points(body.csv || longPrices).every((p) => p.value === 100);
    const regime_series = points(body.csv || longPrices)
      .slice(20)
      .map(({ date }, i) => ({
        date,
        value: flat ? 0 : i % 2 ? 0.935 : 0.125,
        regime: !flat && i % 2 ? "high" : "low",
      }));
    const high = regime_series.filter((p) => p.regime === "high").length;
    result = {
      method: "Observed 20-day realized-volatility states",
      current_regime: `${regime_series.at(-1).regime} volatility`,
      current_volatility: regime_series.at(-1).value,
      median_volatility: flat ? 0 : 0.53,
      regime_series,
      state_days: { low: regime_series.length - high, high },
      transition_matrix: flat
        ? [
            [1, 0],
            [0, 0],
          ]
        : [
            [0, 1],
            [1, 0],
          ],
      state_order: ["low volatility", "high volatility"],
      comparisons: [],
      benchmark: null,
    };
  } else if (kind === "monte_carlo") {
    const benchmark = body.benchmark_ticker || null;
    const comparisons = [
      {
        label: `${symbols[0]} buy-and-hold`,
        equity: history,
        total_return: -0.2,
      },
    ];
    if (benchmark)
      comparisons.push({
        label: `${benchmark} buy-and-hold`,
        equity: history.map((p, i) => ({ ...p, value: 10000 + 100 * i })),
        total_return: 0.04,
      });
    result = {
      method: "Historical return bootstrap; scenarios, not forecasts",
      paths: Number(body.paths),
      horizon: Number(body.horizon),
      starting_value: 10000,
      history,
      fan: [
        { day: 0, p5: 10000, p50: 10000, p95: 10000 },
        { day: Number(body.horizon), p5: 8530, p50: 10126, p95: 12921 },
      ],
      trajectories: [],
      probability_of_loss: 0.314,
      comparisons,
      benchmark,
    };
  } else if (kind === "graham_valuation" || kind === "graham_strategy") {
    const estimated_value =
      (Number(body.eps) * (8.5 + 2 * Number(body.growth_percent)) * 4.4) /
      Number(body.aaa_yield_percent);
    const market_price = Number(body.market_price || 8);
    const valuation = {
      method:
        "Modified Graham formula using manually supplied EPS, growth, and AAA bond yield",
      estimated_value,
      market_price,
      margin_of_safety: 1 - market_price / estimated_value,
    };
    result =
      kind === "graham_valuation"
        ? valuation
        : {
            valuation,
            strategy: {
              ...sample,
              assumptions:
                "Current value is held fixed: illustrates hindsight.",
            },
            benchmark: null,
            comparisons: [],
          };
  } else if (kind === "pairs_trading") {
    result = {
      ...sample,
      z_score_series: history.map((p, i) => ({ date: p.date, value: i - 2 })),
    };
  } else if (kind === "efficient_frontier") {
    const curve = Array.from({ length: 101 }, (_, i) => ({
      weight_first: i / 100,
      annual_return: 0.05 + i / 500,
      annual_volatility: 0.1 + i / 400,
      sharpe: 0.5 + i / 100,
    }));
    result = {
      method: "Two-asset portfolio",
      curve,
      maximum_sharpe: curve[100],
      minimum_volatility: curve[0],
      comparisons: [],
    };
  } else if (kind === "option_pricing") {
    const greeks = {
      delta: 0.55,
      gamma: 0.06,
      vega_per_vol_point: 0.12,
      theta_per_day: -0.05,
      rho_per_rate_point: 0.04,
    };
    result = {
      method: "Black–Scholes–Merton",
      assumptions: "Constant volatility and rates.",
      price: 3.05,
      call_price: 3.05,
      put_price: 2.65,
      greeks,
      call_greeks: greeks,
      put_greeks: { ...greeks, delta: -0.45 },
      scenario: [70, 85, 100, 115, 130].map((spot) => ({
        spot,
        call: Math.max(3.05, spot - 98),
        put: Math.max(2.65, 98 - spot),
        call_payoff: Math.max(0, spot - 100),
        put_payoff: Math.max(0, 100 - spot),
      })),
    };
  } else if (kind === "market_making") {
    result = {
      ...sample,
      synthetic: true,
      seed: Number(body.seed),
      max_inventory: Number(body.max_inventory),
      ending_inventory: 0,
      total_fees: 0,
      equity: sample.equity.map(({ value }, event) => ({
        event,
        value,
        mid: 100,
        inventory: 0,
      })),
    };
  } else if (kind === "sector_rotation") {
    result = mockSectorRotation(body);
  } else if (
    [
      "momentum_trading",
      "trend_following",
      "mean_reversion",
      "breakout_trading",
    ].includes(kind)
  ) {
    result = sample;
  } else return [400, { error: "Unexpected analysis kind" }];
  return [
    200,
    {
      kind,
      source: body.csv ? "CSV import" : "Deterministic test source",
      symbols,
      result,
    },
  ];
}
async function startServer(scratch, seed) {
  if (mock) {
    const dist = path.join(root, "frontend/dist");
    const server = http
      .createServer((req, res) => {
        const { pathname } = new URL(req.url, "http://127.0.0.1");
        const file = path.resolve(
          dist,
          "." + (pathname === "/" ? "/index.html" : pathname),
        );
        if (
          !file.startsWith(dist + path.sep) ||
          !fs.existsSync(file) ||
          !fs.statSync(file).isFile()
        ) {
          res.writeHead(404).end();
          return;
        }
        const type = {
          ".html": "text/html",
          ".js": "text/javascript",
          ".css": "text/css",
          ".svg": "image/svg+xml",
        }[path.extname(file)];
        if (type) res.setHeader("Content-Type", type);
        fs.createReadStream(file).pipe(res);
      })
      .listen(0, "127.0.0.1");
    await once(server, "listening");
    return {
      port: server.address().port,
      close: () => new Promise((resolve) => server.close(resolve)),
    };
  }
  const fixture = spawn(
    process.env.PYTHON || "python",
    [
      "-I",
      "-B",
      path.join(__dirname, "northstar_fixture.py"),
      root,
      scratch,
      ...seed,
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  const closed = once(fixture, "close");
  const lines = readline.createInterface({ input: fixture.stdout });
  let timer;
  try {
    const port = await Promise.race([
      once(lines, "line").then(([line]) => Number(line.trim())),
      closed.then(([code]) => {
        throw Error(`Fixture exited with ${code}`);
      }),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(Error("Fixture did not announce its port")),
          10000,
        );
      }),
    ]);
    return {
      port,
      close: async () => {
        fixture.kill();
        await closed;
      },
    };
  } catch (error) {
    fixture.kill();
    await closed.catch(() => {});
    throw error;
  } finally {
    clearTimeout(timer);
    lines.close();
  }
}
async function inspectSurface(page, name) {
  const surface = page.locator(".research-surface");
  assert.equal(
    await button(surface, "3D surface").getAttribute("aria-pressed"),
    "true",
    "3D surface opens first",
  );
  const mesh = surface.locator(".surface-mesh");
  await mesh.scrollIntoViewIfNeeded();
  const face = mesh.locator("polygon:not(.surface-zero-plane)").first();
  const before = await face.getAttribute("points");
  const box = await mesh.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    box.x + box.width / 2 + 100,
    box.y + box.height / 2 + 35,
    { steps: 6 },
  );
  await page.mouse.up();
  assert.notEqual(await face.getAttribute("points"), before);
  await button(surface, "Reset view").click();
  assert.equal(await face.getAttribute("points"), before);
  const point = mesh.locator("circle[data-x]").nth(5);
  const x = await point.getAttribute("data-x"),
    y = await point.getAttribute("data-y");
  await point.hover({ force: true });
  const values = surface.locator(".surface-readout b");
  assert.equal(await values.nth(0).innerText(), x);
  assert.equal(await values.nth(1).innerText(), y);
  const z = await values.nth(2).innerText();
  if (name === "strategy")
    assert.match(
      await surface.locator(".surface-detail").innerText(),
      /drawdown.*fills/i,
    );
  if (name === "options")
    assert(await mesh.locator(".surface-contour").count());
  await page.mouse.move(0, 0);
  await painted(page);
  if (process.env.NORTHSTAR_CAPTURES)
    await surface.locator("..").screenshot({
      path: path.join(process.env.NORTHSTAR_CAPTURES, name + "-3d.png"),
    });
  await button(surface, "2D heatmap").click();
  const cell = surface.locator(`button[data-x="${x}"][data-y="${y}"]`);
  assert.equal(await cell.innerText(), z);
  await cell.focus();
  assert.equal(await values.nth(2).innerText(), z);
  if (name === "options")
    assert(await surface.locator(".surface-contour").count());
  await layout(page, name + "-heatmap");
  await page.setViewportSize({ width: 390, height: 844 });
  if (process.env.NORTHSTAR_CAPTURES)
    await surface.screenshot({
      path: path.join(process.env.NORTHSTAR_CAPTURES, name + "-phone.png"),
    });
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function strategy_lab({ page, requests }) {
  await smaDates(page, "2024-01-01", "2024-12-31", 10, 30);
  await paste(page, longPrices);
  const autoSweep = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/analyze") &&
      response.request().postDataJSON()?.kind === "strategy_lab",
  );
  await post(page, "Run analysis", "/api/run");
  const lab = await (await autoSweep).json();
  assert.equal(lab.result.cells.length, 63);
  assert.equal(lab.result.window_count, 63);
  const sweep = page.getByRole("group", {
    name: "Explore training window pairs",
  });
  assert.equal(
    await sweep.evaluate((el) => el.open),
    true,
    "the 3D sweep opens automatically",
  );
  assert(
    await page
      .getByRole("table", { name: "SMA slippage comparison" })
      .isVisible(),
  );
  assert(
    await sweep.evaluate(
      (el) =>
        !!(
          el.compareDocumentPosition(document.querySelector(".lab-results")) &
          Node.DOCUMENT_POSITION_FOLLOWING
        ),
    ),
    "the 3D surface must precede the comparison",
  );
  await layout(page, "strategy-comparison", true);
  await inspectSurface(page, "strategy");
  const pick = page.locator('button[data-x="15"][data-y="50"]');
  const detail = page.waitForResponse((response) =>
    response.url().endsWith("/api/analyze"),
  );
  await pick.click();
  assert.deepEqual((await (await detail).json()).result.selected, {
    fast: 15,
    slow: 50,
  });
  await button(page, "Holdout").click();
  await page
    .getByText(/15 \/ 50/)
    .first()
    .waitFor();
  assert.equal(requests.filter((call) => call.path === "/api/run").length, 1);
}

async function sma_start_dates({ page, requests }) {
  await select(page, "SMA crossover");
  const panel = () => page.getByRole("region", { name: "Start-Date Surface", exact: true });
  const startResponse = () =>
    page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/analyze") &&
        response.request().postDataJSON()?.kind === "sma_start_dates",
    );
  const exampleResponse = startResponse();
  await button(panel(), "Run synthetic example").click();
  const example = await (await exampleResponse).json();
  const grid = example.result;
  await panel().getByText(/Beat buy-and-hold in \d+ of \d+ complete 12-month windows/).waitFor();
  assert.equal(requests.filter((call) => call.body?.kind === "sma_start_dates").length, 1, "one request for the whole sweep");
  assert.equal(await button(panel(), "3D surface").getAttribute("aria-pressed"), "true");
  await panel().getByText(/Synthetic fixture; not market data/).first().waitFor();
  const surface = panel().locator(".research-surface");
  const mesh = surface.locator(".surface-mesh");
  assert.equal(await surface.locator(".surface-zero-label").textContent(), "Tied with buy-and-hold");
  assert.equal(await surface.locator("path.surface-contour").count(), 1);
  const present = new Set(grid.cells.filter((cell) => cell.status === "complete").map((cell) => `${cell.x}:${cell.y}`));
  const xs = grid.months.map((month) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1);
  const ys = [...grid.horizons].sort((a, b) => b - a);
  let facets = 0;
  for (let i = 1; i < xs.length; i++)
    for (let j = 1; j < ys.length; j++) {
      if ([`${xs[i - 1]}:${ys[j - 1]}`, `${xs[i]}:${ys[j - 1]}`, `${xs[i]}:${ys[j]}`, `${xs[i - 1]}:${ys[j]}`].every((key) => present.has(key))) facets += 2;
    }
  assert.equal(await surface.locator("[data-surface-facet]").count(), facets, "no facets bridge a missing corner");
  const polygon = surface.locator("[data-surface-facet]").first();
  const originalPoints = await polygon.getAttribute("points");
  await mesh.scrollIntoViewIfNeeded();
  const box = await mesh.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 65, box.y + box.height / 2 + 25, { steps: 6 });
  await page.mouse.up();
  assert.notEqual(await polygon.getAttribute("points"), originalPoints);
  await button(panel(), "Reset view").click();
  assert.equal(await polygon.getAttribute("points"), originalPoints);
  await button(panel(), "2D heatmap").click();
  assert.equal(await surface.getByRole("columnheader", { name: "2020-01", exact: true }).count(), 1, "blank start months remain visible");
  assert.equal(await surface.locator("tbody tr").first().locator("td").first().innerText(), "—");
  const cells = surface.locator("button[data-x][data-y]");
  await cells.first().focus();
  assert.match(await surface.locator(".surface-detail").innerText(), /\d{4}-\d{2}-\d{2}.*SMA .*buy & hold .*difference /);
  await page.keyboard.press("ArrowRight");
  const selection = await page.locator(":focus").evaluate((el) => ({ x: Number(el.dataset.x), y: Number(el.dataset.y) }));
  const selectedCell = grid.cells.find((cell) => cell.x === selection.x && cell.y === selection.y);
  const replayResponse = startResponse();
  await page.keyboard.press("Enter");
  const selectedReplay = await (await replayResponse).json();
  assert.deepEqual(selectedReplay.result.cell, selectedCell);
  const replay = page.getByRole("region", { name: "Start-date replay", exact: true });
  await replay.waitFor();
  assert(await replay.evaluate((el) => document.activeElement === el));
  await button(panel(), "3D surface").click();
  await page.setViewportSize({ width: 390, height: 844 });
  await painted(page);
  assert.equal(await button(panel(), "3D surface").getAttribute("aria-pressed"), "true", "mobile keeps 3D as the default");
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await button(panel(), "2D heatmap").click();
  assert.equal(await button(panel(), "2D heatmap").getAttribute("aria-pressed"), "true", "2D remains available as a fallback");

  await page.setViewportSize({ width: 1440, height: 900 });
  const fixtureCsv = require("node:child_process").execFileSync(
    process.env.PYTHON || "python",
    ["-c",
      "import datetime as d,math; from backend import daily_prices as p; days=p.market_sessions(d.date(2020,1,1),d.date(2024,12,31),'US'); print('date,close'); [print(str(day)+','+str(100+i*.03+12*math.sin(i/13))) for i,day in enumerate(days)]"],
    { cwd: root, encoding: "utf8" },
  );
  await smaDates(page, "2020-01-01", "2024-12-31", 5, 20);
  await field(page, "Capital ($)").fill("20000");
  await field(page, "Slip (bps)").fill("15");
  await paste(page, fixtureCsv);
  const original = await post(page, "Run analysis", "/api/run");
  const originalKpis = await page.locator(".sma-kpis").innerText();
  const runSweep = startResponse();
  await button(panel(), "Test start dates").click();
  const result = (await (await runSweep).json()).result;
  assert.equal(result.settings.ticker, original.ticker);
  assert.equal(result.settings.source, original.source);
  assert.equal(result.settings.currency, original.currency);
  assert.equal(result.settings.market, original.market);
  for (const key of ["capital", "fee", "slippage", "start", "end"]) assert.equal(result.settings[key], original.parameters[key]);
  assert.equal(result.settings.fast, original.fast);
  assert.equal(result.settings.slow, original.slow);
  await button(panel(), "2D heatmap").click();
  const chosen = result.cells.find((cell) => cell.month === "2021-01" && cell.months === 12);
  const exactResponse = startResponse();
  await panel().locator(`button[data-x="${chosen.x}"][data-y="12"]`).click();
  const exact = (await (await exactResponse).json()).result;
  assert.deepEqual(exact.cell, chosen);
  assert.equal(exact.replay.dates[0], chosen.start);
  assert.equal(exact.replay.dates.at(-1), chosen.end);
  assert(exact.replay.fills.every((fill) => fill.date >= chosen.start && fill.date <= chosen.end));
  assert.equal(await page.locator(".sma-kpis").innerText(), originalKpis, "replay leaves the original run unchanged");
  assert.equal(await field(page, "Fast SMA").inputValue(), "5");
  assert.equal(await field(page, "Start date").inputValue(), "2020-01-01");
  assert.equal(requests.filter((call) => call.path === "/api/run").length, 1, "replay never saves a new run");
  await smaDates(page, "2020-01-01", "2020-06-30", 5, 20);
  await post(page, "Run analysis", "/api/run");
  const shortSweep = startResponse();
  await button(panel(), "Test start dates").click();
  const short = (await (await shortSweep).json()).result;
  assert.equal(short.summary.complete, 0);
  await panel().getByText("No complete 12-month windows (0 supported by this history and warmup).", { exact: true }).waitFor();
}

async function india_frontend({ page, requests, overrides }) {
  const market = field(page, "Market");
  assert.equal(
    await market.inputValue(),
    "IN",
    "fresh sessions default to India",
  );
  await layout(page, "india-dashboard", true);
  await market.focus();
  await market.press("ArrowDown");
  await market.press("Enter");
  assert.equal(
    await market.inputValue(),
    "US",
    "native select supports keyboard selection",
  );
  await page.reload({ waitUntil: "networkidle" });
  assert.equal(
    await field(page, "Market").inputValue(),
    "US",
    "selection is remembered",
  );
  await field(page, "Market").selectOption("IN");
  await select(page, "SMA crossover");
  await field(page, "Primary ticker").fill("AAPL");
  await field(page, "Market").selectOption("US");
  assert.equal(await field(page, "Primary ticker").inputValue(), "AAPL");
  await field(page, "Market").selectOption("IN");
  assert.equal(
    await field(page, "Primary ticker").inputValue(),
    "AAPL",
    "switching never rewrites an existing symbol",
  );
  await button(page, "Use India (NSE) ticker preset").click();
  assert.equal(await field(page, "Primary ticker").inputValue(), "RELIANCE");
  assert.deepEqual(
    await page
      .locator("#market-tickers option")
      .evaluateAll((nodes) => nodes.map((n) => n.value)),
    ["RELIANCE", "TCS", "INFY", "HDFCBANK"],
  );
  await field(page, "Capital (₹)").waitFor();
  await paste(page, shortPrices);
  await smaDates(page, "2024-01-01", "2024-01-05", 1, 2);
  let savedMetadataRun;
  overrides.set("POST /api/run", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    savedMetadataRun = {
      ...json,
      market: "IN",
      currency: "INR",
      source: "Deterministic CSV fixture",
      fallback: true,
      stale: true,
      price_basis: "unadjusted close",
    };
    await route.fulfill({ json: savedMetadataRun });
  });
  await post(page, "Run analysis", "/api/run");
  const report = page.getByRole("region", { name: "SMA crossover results" });
  await report.getByText("Price basis: unadjusted close").waitFor();
  await report.getByText("Fallback data", { exact: true }).waitFor();
  await report.getByText("Stale data", { exact: true }).waitFor();
  assert.match(await report.locator(".sma-kpis").innerText(), /₹/);
  await field(page, "Market").selectOption("US");
  const beforeMismatch = requests.filter((r) => r.method === "POST").length;
  await button(page, "Run analysis").click();
  await page
    .getByRole("alert")
    .getByText(/Confirm the market/)
    .waitFor();
  assert.equal(
    requests.filter((r) => r.method === "POST").length,
    beforeMismatch,
    "a ticker cannot silently change exchanges",
  );
  assert.match(
    await report.locator(".sma-kpis").innerText(),
    /₹/,
    "old result remains INR after market change",
  );
  await layout(page, "india-sma-metadata", true);
  const call = requests.findLast((r) => r.path === "/api/run");
  assert.equal(call.body.market, "IN");
  assert.equal(call.body.currency, "INR");
  const drawer = await history(page, 2);
  const savedButton = button(drawer, /^Load RELIANCE run/);
  const savedId = (await savedButton.getAttribute("aria-label"))
    .split(" ")
    .at(-1);
  overrides.set(`GET /api/runs/${savedId}`, (route) =>
    route.fulfill({ json: savedMetadataRun }),
  );
  await savedButton.click();
  await drawer.waitFor({ state: "hidden" });
  assert.equal(
    await field(page, "Market").inputValue(),
    "IN",
    "saved explicit market overrides the dropdown",
  );
  assert.match(await report.locator(".sma-kpis").innerText(), /₹/);
  await history(page, 2);
  await button(drawer, /^Load LEGACY run/).click();
  await drawer.waitFor({ state: "hidden" });
  assert.equal(
    await field(page, "Market").inputValue(),
    "US",
    "legacy replay retains its USD draft",
  );
  assert.match(await report.locator(".sma-kpis").innerText(), /\$/);
  assert.equal(
    await report.getByText("Fallback data", { exact: true }).count(),
    0,
  );
  await select(page, "Options pricing");
  await field(page, "Market").selectOption("IN");
  await field(page, "Premium paid ₹/share · blank = model price").fill("7");
  await post(page, "Recalculate");
  await page
    .getByText("100-share contract:", { exact: false })
    .first()
    .waitFor();
  assert.match(await page.locator(".option-prices").innerText(), /₹/);
  const count = requests.filter((r) => r.path === "/api/analyze").length;
  await button(page, /^View P&L/).click();
  const pnl = page.getByRole("region", {
    name: "Modeled profit and loss surface",
  });
  assert(await pnl.evaluate((el) => el === document.activeElement));
  await button(page, "Put Greeks").click();
  await heading(page, "Modeled P&L · Long call").waitFor();
  assert.equal(requests.filter((r) => r.path === "/api/analyze").length, count);
  await page.setViewportSize({ width: 390, height: 844 });
  await painted(page);
  assert.equal(
    await pnl
      .getByRole("button", { name: "3D surface", exact: true })
      .getAttribute("aria-pressed"),
    "true",
  );
  await layout(page, "india-options", true);
  await field(page, "Market").selectOption("US");
  assert.match(await pnl.innerText(), /₹/, "model retains submitted currency");
  const origin = new URL(page.url()).origin;
  await page.goto(`${origin}/?workspace=sma&market=IN`);
  assert.equal(
    await field(page, "Market").inputValue(),
    "IN",
    "explicit shared market overrides remembered US",
  );
  await page.goto(`${origin}/?workspace=sma&market=US&currency=INR`);
  assert.equal(await field(page, "Market").inputValue(), "US");
  await field(page, "Capital (₹)").waitFor();
  assert.equal(
    await report.getByText("Fallback data", { exact: true }).count(),
    0,
    "absent metadata invents no status",
  );
  assert.equal(
    requests.filter((r) => r.method === "POST").length,
    2,
    "switches, presets and shared links never run analysis",
  );
}

async function options_surface({ page, requests }) {
  await select(page, "Options pricing");
  await field(page, "Premium paid $/share · blank = model price").fill("7");
  await post(page, "Recalculate");
  await page
    .getByRole("heading", { name: /Modeled P&L · Long call/ })
    .waitFor();
  await page
    .getByText(
      /Premium paid \$7\.00 per share · volatility 25% · risk-free rate 4\.5%/,
    )
    .waitFor();
  assert.equal(
    await button(page, "3D surface").getAttribute("aria-pressed"),
    "true",
  );
  await inspectSurface(page, "options");
  const analyses = requests.filter(
    (call) => call.path === "/api/analyze",
  ).length;
  const reveal = page.getByRole("button", { name: /^View P&L/ });
  const panel = page.getByRole("region", {
    name: "Modeled profit and loss surface",
  });
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    const scroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (options) {
      window.lastSurfaceScroll = options;
      return scroll.call(this, options);
    };
  });
  await reveal.click();
  await panel.waitFor();
  assert.equal(
    await page.evaluate(() => window.lastSurfaceScroll.behavior),
    "instant",
    "reduced motion must not smooth-scroll to the surface",
  );
  assert(
    await panel.evaluate((el) => el === document.activeElement),
    "the surface must take focus",
  );
  assert.equal(
    requests.filter((call) => call.path === "/api/analyze").length,
    analyses,
    "revealing must not recalculate",
  );
  assert.equal(
    await field(
      page,
      "Premium paid $/share · blank = model price",
    ).inputValue(),
    "7",
    "inputs must not reset",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await painted(page);
  assert.equal(
    await button(page, "2D heatmap").getAttribute("aria-pressed"),
    "true",
    "the 2D fallback stays on at phone width",
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await reveal.click();
  assert(
    await panel.evaluate((el) => el === document.activeElement),
    "phone reveal must focus the surface",
  );
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
    0,
    "options overflow at 390px",
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await layout(page, "options-surface", !!process.env.NORTHSTAR_CAPTURES);
}

async function vol_target({ page, requests }) {
  await select(page, "Trend Following");
  await researchDates(page);
  await paste(page, longPrices);
  await post(page, "Run analysis");
  assert.equal(
    await view(page)
      .getByRole("region", { name: "Volatility targeting comparison" })
      .count(),
    0,
    "vol target is off by default",
  );
  await field(view(page), /^Volatility target/).fill("15");
  const { result } = await post(page, "Run analysis");
  assert.equal(result.vol_target.target_percent, 15);
  assert.equal(
    requests.filter(
      (call) => call.method === "POST" && call.path === "/api/analyze",
    ).length,
    2,
    "changing the target runs once more",
  );
  const card = view(page).getByRole("region", {
    name: "Volatility targeting comparison",
  });
  await card
    .getByRole("rowheader", { name: "Vol target 15%", exact: true })
    .waitFor();
  await card
    .getByRole("rowheader", { name: "Unscaled exposure", exact: true })
    .waitFor();
  const scaled = await card
    .getByRole("row", { name: /Vol target 15%/ })
    .getByRole("cell")
    .allTextContents();
  const plain = await card
    .getByRole("row", { name: /Unscaled exposure/ })
    .getByRole("cell")
    .allTextContents();
  assert.equal(scaled.length, 3);
  assert.notDeepEqual(
    scaled,
    plain,
    "scaled and unscaled rows differ once exposure is capped",
  );
  await card
    .getByRole("region", { name: "Exposure history · fraction invested" })
    .waitFor();
  await layout(page, "vol-target", true);
  await page.setViewportSize({ width: 390, height: 844 });
  await painted(page);
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
    0,
    "vol target card overflows at 390px",
  );
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function dashboard_home({ page, requests, external }) {
  await heading(view(page), "Research dashboard").waitFor();
  await heading(view(page), "Latest saved backtest").waitFor();
  await view(page).getByText("LEGACY", { exact: true }).waitFor();
  assert.equal(
    requests.filter(
      (call) => call.method === "POST" || call.path === "/api/market-watch",
    ).length,
    0,
    "Dashboard must not run analysis or load market data",
  );
  assert.deepEqual(external, []);
  await view(page)
    .getByText(/Northstar Radar/i)
    .first()
    .waitFor();
  const replay = view(page).getByRole("slider");
  await replay.waitFor();
  const snapshot = JSON.parse(
    fs.readFileSync(path.join(root, "frontend/dist/radar.json"), "utf8"),
  );
  assert.equal(
    await replay.inputValue(),
    String(snapshot.rebalances.length - 1),
  );
  await layout(page, "research-dashboard", true);
  await replay.press("Home");
  assert.equal(await replay.inputValue(), "0");
  const rows = page
    .getByRole("region", { name: "Momentum ranking" })
    .locator("tbody tr");
  assert.match(
    await rows.first().innerText(),
    new RegExp(snapshot.rebalances[0].holdings[0]),
  );
  await replay.press("End");
  assert.match(
    await rows.first().innerText(),
    new RegExp(snapshot.rebalances.at(-1).holdings[0]),
  );
  await button(view(page), "Browse saved runs").click();
  await dialog(page, "Simulation Run History")
    .getByText("1 runs", { exact: true })
    .waitFor();
  await closeHistory(page);
  await button(view(page), "Open SMA backtest").click();
  await heading(view(page), "SMA crossover").waitFor();
  await button(page, "Northstar home").click();
  await button(view(page), "Open Intraday Seasonality").click();
  await heading(view(page), "Intraday Seasonality").waitFor();
  await button(page, "Northstar home").click();
  await button(view(page), "Open India Market Watch").click();
  await heading(view(page), "India market watch").waitFor();
  assert.equal(
    requests.filter(
      (call) =>
        call.method === "POST" &&
        !(
          call.path === "/api/analyze" &&
          call.body?.kind === "sector_rotation"
        ),
    ).length,
    0,
    "Opening Market Watch may load the sector rotation map, but no other analysis may run",
  );
  assert.equal(
    requests.filter((call) => call.body?.kind === "sector_rotation").length,
    1,
    "The dashboard itself must not prefetch the rotation map",
  );
}

async function five_case({ page, requests, overrides }) {
  const region = page.getByRole("region", {
    name: "Five strategies versus buy and hold",
  });
  const origin = new URL(page.url()).origin;
  const analyses = () =>
    requests
      .filter((call) => call.path === "/api/analyze")
      .map((call) => call.body);
  await page.goto(`${origin}/?workspace=dashboard`);
  await region.getByText("PRELOADED SNAPSHOT").waitFor();
  assert.equal(await region.locator("tbody tr").count(), 6);
  assert.deepEqual(analyses(), [], "opening the case must not call the API");
  const benchmark = await region.locator("tbody tr").first().innerText();
  const sma = await region.locator("tbody tr").nth(1).innerText();
  assert.match(benchmark, /BENCHMARK/i);
  await region
    .locator(".time-series-legend")
    .getByText(/Synthetic index buy & hold/)
    .waitFor();

  for (const query of [
    "case=five-v1&slippage=999",
    "case=five-v1&slippage=abc",
    "slippage=30",
  ]) {
    await page.goto(`${origin}/?workspace=dashboard&${query}`);
    await region.getByText("PRELOADED SNAPSHOT").waitFor();
    assert.equal(
      await field(region, "Slippage (bps per side)").inputValue(),
      "5",
    );
    assert.deepEqual(
      analyses(),
      [],
      "a malformed link must fall back without calling the API",
    );
  }

  overrides.set("POST /api/analyze", (route) =>
    route.fulfill({
      status: 503,
      json: { error: "Fixture analysis unavailable" },
    }),
  );
  await page.goto(`${origin}/?workspace=dashboard&case=five-v1&slippage=30`);
  await region
    .getByRole("alert")
    .getByText("Fixture analysis unavailable")
    .waitFor();
  assert.equal(
    await field(region, "Slippage (bps per side)").inputValue(),
    "5",
    "a failed shared link must restore the displayed snapshot configuration",
  );
  assert.equal(
    await region.locator("tbody tr").nth(1).innerText(),
    sma,
    "failed recalculation must retain the snapshot",
  );

  await field(region, "Slippage (bps per side)").fill("30");
  const recalculated = page.waitForResponse((response) =>
    response.url().endsWith("/api/analyze"),
  );
  await button(region, "Run experiment").click();
  await recalculated;
  await region.getByText("RECALCULATED OUTPUT").waitFor();
  assert.deepEqual(analyses().at(-1), { kind: "five_v1", slippage: 30 });
  assert.equal(
    await region.locator("tbody tr").first().innerText(),
    benchmark,
    "the benchmark must stay fixed",
  );
  assert.notEqual(
    await region.locator("tbody tr").nth(1).innerText(),
    sma,
    "the experiment must change strategy output",
  );
  assert.equal(
    await page.evaluate(() => location.search),
    "?workspace=dashboard&case=five-v1&slippage=30",
  );

  await page.evaluate(() => {
    window.writtenLink = null;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text) => {
          window.writtenLink = text;
        },
      },
    });
  });
  await field(region, "Slippage (bps per side)").fill("101");
  await button(region, "Copy this configuration").click();
  await region
    .getByRole("status")
    .getByText(/Enter a whole number from 0 to 100/)
    .waitFor();
  assert.equal(
    await page.evaluate(() => window.writtenLink),
    null,
    "invalid slippage must not produce a copied link",
  );
  await field(region, "Slippage (bps per side)").fill("30");
  await button(region, "Copy this configuration").click();
  const link = await page.evaluate(() => window.writtenLink);
  assert.equal(link, `${origin}/?workspace=dashboard&case=five-v1&slippage=30`);
  assert.doesNotMatch(link, /csv|ticker|key|token|run=/i);
  await page.goto(link);
  await region.getByText("RECALCULATED OUTPUT").waitFor();
  assert.equal(
    await field(region, "Slippage (bps per side)").inputValue(),
    "30",
  );
  await layout(page, "five-case", true);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await region.getByRole("columnheader").count(),
    5,
    "phone cards must retain accessible column headers",
  );
  assert.equal(
    await region.getByRole("rowheader").count(),
    6,
    "phone cards must retain accessible row headers",
  );
  assert(
    await region.locator(".case-cell-label").first().isVisible(),
    "phone values need visible metric labels",
  );
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function dashboard_empty({ page, requests }) {
  await heading(view(page), "Research dashboard").waitFor();
  await view(page)
    .getByText(/No backtests saved yet/)
    .waitFor();
  assert.equal(
    await view(page).getByText("Total return", { exact: true }).count(),
    0,
  );
  assert.deepEqual(
    requests.map(({ method, path }) => [method, path]),
    [["GET", "/api/runs"]],
    "Empty dashboard should only read saved History",
  );
}

async function india_market_defaults({ page, external }) {
  await select(page, "India market watch");
  await view(page).getByText("Within regular NSE hours").waitFor();
  assert.match(
    await view(page).locator(".market-session-status time").getAttribute("datetime"),
    /T10:00:00\+05:30$/,
  );
  await page.waitForLoadState("networkidle");
  assert.equal(
    external.length,
    0,
    "India Watch must not load a generic provider widget with a foreign-market default",
  );
  const instruments = [
    ["Nifty 50", "NSE-NIFTY"],
    ["Sensex", "BSE-SENSEX"],
    ["Nifty Bank", "NSE-BANKNIFTY"],
  ];
  for (const [label, symbol] of instruments) {
    const link = view(page).getByRole("link", {
      name: `Open ${label} chart`,
      exact: true,
    });
    assert.equal(
      await link.getAttribute("href"),
      `https://www.tradingview.com/symbols/${symbol}/`,
    );
  }
  const heatmapUrl = new URL(
    await view(page)
      .getByRole("link", { name: "Open full India heatmap" })
      .getAttribute("href"),
  );
  assert.equal(heatmapUrl.searchParams.get("dataset"), "NIFTY50");
  assert.doesNotMatch(await view(page).innerText(), /NASDAQ|S&P 500|US stocks/);
  await layout(page, "india-default", true);
}

async function sector_rotation_map({ page, requests, overrides }) {
  failOnce(overrides, "/api/analyze", "Sector feed unavailable", "POST");
  await select(page, "India market watch");
  const map = page.locator(".sector-rotation");
  await heading(map, "Sector rotation map").waitFor();
  await map.locator(".sector-map-svg").waitFor();
  const badge = map.locator(".sector-data-badge");
  await map.locator('.sector-data-badge[data-demo="true"]').waitFor();
  assert.equal(await badge.textContent(), "Demo data · synthetic");
  await map
    .getByText(/Live sector history could not be loaded \(Sector feed unavailable\)/)
    .waitFor();
  assert.equal(await map.locator("[data-sector-hit]").count(), 12);
  await button(map, "Retry live data").click();
  await map
    .locator(
      `.sector-data-badge[data-demo="${mock ? "false" : "true"}"]`,
    )
    .waitFor();
  assert.equal(
    await badge.textContent(),
    mock ? "Live NSE price-index data" : "Demo data · synthetic",
  );
  if (!mock)
    await map
      .getByText(/Synthetic demo series; not market data/)
      .first()
      .waitFor();
  const rotationCalls = requests.filter(
    (call) =>
      call.path === "/api/analyze" && call.body?.kind === "sector_rotation",
  );
  assert.equal(rotationCalls.length, 2, "initial load and one retry");
  assert.deepEqual(rotationCalls.at(-1).body, {
    kind: "sector_rotation",
    momentum_window: 20,
  });
  const provenance = map.locator(".sector-provenance");
  await provenance.getByText(/not Relative Rotation Graph \(RRG\)/).waitFor();
  await provenance
    .getByText(
      mock
        ? /Yahoo Finance price-index closes \(test fixture\)/
        : /Synthetic demo series; not market data/,
    )
    .waitFor();
  await provenance.getByText(/100 = sector to benchmark close ratio/).waitFor();

  const rankingValues = (
    await map.locator(".sector-rank-numbers strong").allTextContents()
  ).map(Number);
  assert.equal(rankingValues.length, 12);
  rankingValues.forEach((value, index) => {
    if (index > 0)
      assert(
        rankingValues[index - 1] >= value,
        "Sector ranking must be sorted by relative strength",
      );
  });

  const readout = map.locator(".sector-date-readout");
  const frameInfo = async () => {
    const text = await readout.locator("small").textContent();
    const match = /Frame (\d+) of (\d+)/.exec(text);
    assert(match, `Frame readout missing: ${text}`);
    return { frame: Number(match[1]), total: Number(match[2]) };
  };
  const initialFrame = await frameInfo();
  assert.equal(initialFrame.frame, initialFrame.total);
  assert.match(await readout.locator("time").textContent(), /Dec 2026/);
  assert.match(await readout.locator("small").textContent(), /20 sessions momentum/);

  await button(map, "Previous frame").click();
  assert.equal((await frameInfo()).frame, initialFrame.total - 1);
  await button(map, "Previous frame").click();
  assert.equal((await frameInfo()).frame, initialFrame.total - 2);
  await button(map, "Next frame").click();
  assert.equal((await frameInfo()).frame, initialFrame.total - 1);

  const scrubber = map.getByRole("slider", { name: "Playback date" });
  await setRange(scrubber, 5);
  assert.equal((await frameInfo()).frame, 6);
  const scrubbedDate = await readout.locator("time").textContent();
  assert.notEqual(scrubbedDate, "");

  await button(map, "Play history").click();
  await button(map, "Pause history").waitFor();
  await page.waitForFunction(
    () =>
      /Frame ([7-9]|\d{2,}) of/.test(
        document.querySelector(".sector-date-readout small")?.textContent || "",
      ),
    null,
    { timeout: 5000 },
  );
  await button(map, "Pause history").click();
  assert(
    (await frameInfo()).frame >= 7,
    "Playback should advance to the next frame",
  );
  const advancedDate = await readout.locator("time").textContent();
  assert.notEqual(advancedDate, scrubbedDate);

  await button(map, "2×").click();
  assert.equal(await button(map, "2×").getAttribute("aria-pressed"), "true");
  await button(map, "4×").click();
  assert.equal(await button(map, "4×").getAttribute("aria-pressed"), "true");
  await button(map, "1×").click();
  assert.equal(await button(map, "1×").getAttribute("aria-pressed"), "true");

  const trail = map.getByRole("slider", { name: "Trail length" });
  await setRange(scrubber, 12);
  await setRange(trail, 8);
  assert.equal(
    await map.locator(".sector-trail-control output").textContent(),
    "8 frames",
  );
  assert.equal(
    await map.locator(".sector-bubble-group line").count() > 0,
    true,
    "Historical trails should render",
  );
  assert(
    (await map.locator(".sector-bubble-group polygon").count()) > 0,
    "Directional markers should render",
  );

  await setRange(scrubber, initialFrame.total - 1);
  await button(map, "Play history").click();
  await button(map, "Pause history").waitFor();
  assert.equal((await frameInfo()).frame, 1, "Play at the end restarts at frame 1");
  await button(map, "Pause history").click();

  await map
    .locator('[data-sector-hit="NIFTYBANK"]')
    .evaluate((el) => el.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  const inspection = map.locator(".sector-inspect");
  await inspection.getByRole("heading", { name: "Bank", exact: true }).waitFor();
  assert.equal(
    await map.locator('[data-sector-hit="NIFTYBANK"]').getAttribute("aria-pressed"),
    "true",
  );
  assert.equal(
    await map.locator(".sector-bubble-group.is-selected").getAttribute("data-sector-key"),
    "NIFTYBANK",
  );
  await inspection.getByText("Relative strength", { exact: true }).waitFor();
  await inspection.getByText("Momentum", { exact: true }).waitFor();
  await inspection.getByText("Historical change", { exact: true }).waitFor();

  await field(map, "Timeframe").selectOption("weekly");
  await readout.getByText(/weekly/).waitFor();
  assert.match(await readout.locator("small").textContent(), /4 weeks momentum/);
  await inspection.getByRole("heading", { name: "Bank", exact: true }).waitFor();
  assert.equal(
    await map.locator(".sector-bubble-group.is-selected").getAttribute("data-sector-key"),
    "NIFTYBANK",
  );

  await field(map, "Benchmark").selectOption("NIFTY100");
  await inspection.getByRole("heading", { name: "Bank", exact: true }).waitFor();
  assert.match(
    await map
      .locator(".sector-map-svg")
      .getAttribute("aria-label"),
    /Nifty 100/,
  );

  await button(map, "Advanced").click();
  let advancedPanel = map.getByRole("dialog", {
    name: "Advanced sector rotation settings",
  });
  await advancedPanel.waitFor();
  await page.keyboard.press("Escape");
  await advancedPanel.waitFor({ state: "hidden" });
  assert(
    await button(map, "Advanced").evaluate(
      (el) => document.activeElement === el,
    ),
    "Escape returns focus to the Advanced trigger",
  );
  await button(map, "Advanced").click();
  advancedPanel = map.getByRole("dialog", {
    name: "Advanced sector rotation settings",
  });
  await advancedPanel.waitFor();
  const windowInput = field(advancedPanel, "Momentum window (sessions)");
  await windowInput.fill("4");
  await button(advancedPanel, "Apply window").click();
  await advancedPanel
    .getByRole("alert")
    .getByText(/Enter a whole number from 5 to 60/)
    .waitFor();
  await windowInput.fill("10");
  const [windowResponse] = await Promise.all([
    responseFor(page, "/api/analyze"),
    button(advancedPanel, "Apply window").click(),
  ]);
  assert.equal(windowResponse.status(), 200);
  await advancedPanel.waitFor({ state: "hidden" });
  assert.deepEqual(lastPost(requests), {
    kind: "sector_rotation",
    momentum_window: 10,
  });
  await readout.getByText(/2 weeks momentum/).waitFor();
  await inspection.getByRole("heading", { name: "Bank", exact: true }).waitFor();

  await button(map, "Zoom in").click();
  assert.equal(
    await map.locator(".sector-map-svg").getAttribute("data-pannable"),
    "true",
  );
  assert.equal(await button(map, "Zoom out").isDisabled(), false);
  await button(map, "Pan right").click();
  await button(map, "Reset view").click();
  assert.equal(await button(map, "Zoom out").isDisabled(), true);
  await button(map, "Expand map").click();
  await page.waitForFunction(() => Boolean(document.fullscreenElement));
  await button(map, "Exit fullscreen").waitFor();
  await button(map, "Exit fullscreen").click();
  await page.waitForFunction(() => !document.fullscreenElement);
  await button(map, "Expand map").waitFor();

  await page.setViewportSize({ width: 1440, height: 900 });
  await painted(page);
  const desktopMap = await map.locator(".sector-map-card").boundingBox();
  const desktopPanel = await map.locator(".sector-panel").boundingBox();
  const workspaceBox = await map.boundingBox();
  assert(
    desktopMap.width / workspaceBox.width > 0.65,
    "The map should occupy roughly three quarters of the workspace on desktop",
  );
  assert(
    desktopPanel.x >= desktopMap.x + desktopMap.width,
    "Ranking and inspection should sit beside the map on desktop",
  );
  await layout(page, "sector-rotation", true);
  await page.setViewportSize({ width: 390, height: 844 });
  await painted(page);
  const mobileMap = await map.locator(".sector-map-card").boundingBox();
  const mobilePanel = await map.locator(".sector-panel").boundingBox();
  assert(
    mobilePanel.y >= mobileMap.y + mobileMap.height,
    "Inspection and ranking should stack below the map on mobile",
  );
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function workspace_guides_and_sharing({ page, requests }) {
  const origin = new URL(page.url()).origin;
  await page.goto(`${origin}/?workspace=sma&draft=not-for-sharing`);
  await heading(view(page), "SMA crossover").waitFor();
  assert.equal(
    await page
      .locator(
        "#sma-chart, #sma-tear-sheet, #sma-seasonality, #sma-grid, #sma-ledger",
      )
      .count(),
    0,
    "Do not render a deck of empty result sections",
  );
  const guide = page.getByRole("region", { name: "Method & limits" });
  const share = page.getByRole("region", { name: "Share workspace" });
  const navigation = page.getByRole("navigation", { name: "Research modules" });
  const workspaces = await navigation
    .getByRole("button")
    .evaluateAll((buttons) =>
      buttons.map((el) => el.getAttribute("aria-label")),
    );
  assert.equal(workspaces.length, 18);
  for (const name of workspaces) {
    await select(page, name);
    await button(page, "Method & limits").press("Enter");
    await guide.getByText(name, { exact: true }).waitFor();
    assert(
      (await guide.getByRole("listitem").count()) >= 2,
      `${name}: explain material limits`,
    );
    await page.keyboard.press("Escape");
    await guide.waitFor({ state: "hidden" });
  }
  assert.equal(
    requests.filter(
      (call) =>
        call.method === "POST" &&
        call.path !== "/api/yahoo-fundamentals" &&
        !(
          call.path === "/api/analyze" &&
          call.body?.kind === "sector_rotation"
        ),
    ).length,
    0,
    "Navigation and guides must not run research",
  );
  await page.goto(`${origin}/?workspace=not-a-tool`);
  await heading(view(page), "Research dashboard").waitFor();
  await select(page, "India market watch");
  await select(page, "SMA crossover");
  await page.goBack();
  await heading(view(page), "India market watch").waitFor();
  await page.goForward();
  await heading(view(page), "SMA crossover").waitFor();
  await page.reload();
  await heading(view(page), "SMA crossover").waitFor();

  // Exercise clipboard success and denial without touching the machine clipboard.
  await page.evaluate(() => {
    window.writtenLink = null;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text) => {
          window.writtenLink = text;
        },
      },
    });
  });
  await button(page, "Share workspace").click();
  const url = field(share, "Local workspace link");
  const expected = `${origin}/?workspace=sma&market=US&currency=USD`;
  assert.equal(await url.inputValue(), expected);
  assert(await url.evaluate((el) => el.readOnly));
  await button(share, "Copy link").click();
  await share.getByRole("status").getByText("Link copied.").waitFor();
  assert.equal(await page.evaluate(() => window.writtenLink), expected);
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => {
      throw Error("Clipboard denied");
    };
  });
  await button(share, "Copy link").click();
  await share
    .getByRole("status")
    .getByText(/copy it manually/i)
    .waitFor();
  assert.equal(
    await url.evaluate((el) =>
      el.value.substring(el.selectionStart, el.selectionEnd),
    ),
    expected,
  );
  assert.equal(await button(share, "Download result summary").count(), 0);
  await page.keyboard.press("Escape");

  await paste(page, shortPrices);
  await smaDates(page, "2024-01-01", "2024-01-05", 1, 2);
  await post(page, "Run analysis", "/api/run");
  await button(page, "Share workspace").click();
  const count = requests.length;
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    button(share, "Download result summary").click(),
  ]);
  assert.equal(download.suggestedFilename(), "northstar-sma-summary.txt");
  const summary = fs.readFileSync(await download.path(), "utf8");
  assert.match(summary, /SMA crossover/);
  assert.match(summary, /Total return:/i);
  assert.match(summary, /Method & limits/);
  assert.match(summary, /2024-01-01/);
  assert.doesNotMatch(
    summary,
    /^date,close\r?$|2024-01-03,9|localhost|127\.0\.0\.1|not-for-sharing/m,
  );
  assert.equal(requests.length, count, "Share must not call an API");
  await layout(page, "share", true);
  await page.keyboard.press("Escape");
  await page.goto(
    `${origin}/?workspace=intraday_seasonality&draft=not-for-sharing#result`,
  );
  await heading(view(page), "Intraday Seasonality").waitFor();
  await button(page, "Share workspace").click();
  assert.equal(
    await field(share, "Local workspace link").inputValue(),
    `${origin}/?workspace=intraday_seasonality&market=US&currency=USD`,
  );
  await page.keyboard.press("Escape");
  await field(view(page), "Paste CSV (timestamp,close)").fill(intradayPrices);
  await view(page)
    .getByText(/16 closes · 12 eligible intervals/)
    .waitFor();
  await button(page, "Share workspace").click();
  const [matrix] = await Promise.all([
    page.waitForEvent("download"),
    button(share, "Download result summary").click(),
  ]);
  const matrixSummary = fs.readFileSync(await matrix.path(), "utf8");
  assert.match(matrixSummary, /Mon 09:45: 0.00% \(n=3\)/);
  assert.match(matrixSummary, /Tue 09:30: Unavailable \(n=1\)/);
  assert.doesNotMatch(matrixSummary, /2024-01-08T09:15/);
  await page.keyboard.press("Escape");
  await field(view(page), "Paste CSV (timestamp,close)").fill("");
  await button(page, "Share workspace").click();
  assert.equal(
    await button(share, "Download result summary").count(),
    0,
    "Clearing the input drops the analysis export",
  );

  await page.addInitScript(() => {
    delete HTMLElement.prototype.popover;
  });
  await page.goto(`${origin}/?workspace=sma`);
  await button(page, "Method & limits").click();
  await guide.getByText("SMA crossover", { exact: true }).waitFor();
  await button(guide, "Close guide").click();
  await guide.waitFor({ state: "hidden" });
}

async function history_provider_source_switch({ page, requests }) {
  const saved = await seedSavedCsvRun(page, "AAPL", "AAPL", "primary");
  await page.reload({ waitUntil: "networkidle" });
  assert.deepEqual((await loadHistoryItem(page, "AAPL", 1)).snapshot, saved);
  await field(page, "Primary ticker").fill("MSFT");
  await button(view(page), "Provider").click();
  await requireReferenceResolution(page, requests, 0, /AAPL/);
  await button(view(page), "Clear saved reference").click();
  assert.equal(
    postCount(requests),
    0,
    "Changing source or clearing the reference must not submit",
  );
  const rerun = await post(page, "Run analysis", "/api/run");
  assert.equal(rerun.ticker, "MSFT");
  assert.equal(rerun.source, "Twelve Data adjusted daily close");
  assert.equal(rerun.parameters.benchmark_source, null);
  assert.equal(lastPost(requests).benchmark_ticker, "");
}

async function history_benchmark_csv_detach({ page, requests }) {
  const response = await page.request.post(
    new URL("/api/run", page.url()).href,
    {
      data: {
        ticker: "AAPL",
        fast: 1,
        slow: 2,
        fee: 40,
        slippage: 60,
        start: "2024-01-01",
        end: "2024-01-31",
        benchmark_ticker: "SPY",
        benchmark_csv: shortPrices,
      },
      maxRedirects: 0,
    },
  );
  const saved = await response.json();
  assert.equal(response.status(), 200, saved.error);
  assert.equal(saved.parameters.benchmark_source, "csv");
  await page.reload({ waitUntil: "networkidle" });
  assert.deepEqual((await loadHistoryItem(page, "AAPL", 1)).snapshot, saved);
  await advanced(page);
  await paste(page, shortPrices, true);
  assert.equal(await field(page, "Benchmark ticker").inputValue(), "SPY");
  await button(view(page), "Remove CSV").click();
  assert.equal(
    postCount(requests),
    0,
    "Repaste or remove must only edit the draft",
  );
  const rerun = await post(page, "Run analysis", "/api/run");
  assert.equal(rerun.source, "Twelve Data adjusted daily close");
  assert.equal(
    rerun.parameters.benchmark_source,
    null,
    "Removing the CSV must not turn its ticker into a provider reference",
  );
  assert.equal(lastPost(requests).benchmark_ticker, "");
  assert(!("benchmark_csv" in lastPost(requests)));
}

async function hosted_history({ page, requests, external }) {
  await heading(view(page), "Research dashboard").waitFor();
  assert.deepEqual(
    requests,
    [],
    "The hosted dashboard needs no function call on load",
  );
  assert.deepEqual(external, []);
  const startupAssets = await page.evaluate(() =>
    performance
      .getEntriesByType("resource")
      .map((entry) => new URL(entry.name).pathname),
  );
  assert(
    !startupAssets.some((name) =>
      /lightweight-charts|SmaReport|ResearchPanels/.test(name),
    ),
    "Chart modules should load only when opened",
  );
  await select(page, "SMA crossover");
  await smaDates(page, "2024-01-01", "2024-01-31", 1, 2);
  await field(page, "Primary ticker").fill("AAPL");
  await paste(page, shortPrices);
  const result = await post(page, "Run analysis", "/api/run");
  assert.equal(result.source, "CSV import");
  assert.equal(result.result.trades.length, 2);
  await history(page, 1);
  await closeHistory(page);
  await page.reload({ waitUntil: "networkidle" });
  const drawer = await history(page, 1);
  await drawer.getByText(/Saved in this browser/).waitFor();
  await button(drawer, /^Load AAPL run/).click();
  await drawer.waitFor({ state: "hidden" });
  await view(page)
    .getByText(/Saved run #.*Observed closes: 2024-01-01/)
    .waitFor();
  assert.deepEqual(
    requests.map((call) => [call.method, call.path]),
    [["POST", "/api/run"]],
    "History must reload without contacting Python",
  );
  await layout(page, "vercel-sma", true);

  await select(page, "Intraday Seasonality");
  const preview = responseFor(page, "/api/analyze");
  await field(view(page), "Paste CSV (timestamp,close)").fill(intradayPrices);
  assert.equal((await preview).status(), 200);
  const table = view(page).getByRole("table", {
    name: "Mean returns by weekday and bar close",
  });
  await table
    .getByRole("cell", {
      name: "Mon 09:30, +0.33% mean return, n=3",
      exact: true,
    })
    .waitFor();
  await layout(page, "vercel-intraday", true);
  await history(page, 1);
  await closeHistory(page);

  await page.addInitScript(() =>
    Object.defineProperty(window, "indexedDB", {
      get() {
        throw new DOMException("Fixture storage is disabled", "SecurityError");
      },
    }),
  );
  await page.reload({ waitUntil: "networkidle" });
  await select(page, "SMA crossover");
  await smaDates(page, "2024-01-01", "2024-01-31", 1, 2);
  await paste(page, shortPrices);
  await post(page, "Run analysis", "/api/run");
  await view(page)
    .getByText(/Analysis completed, but browser storage did not save/)
    .waitFor();
  await (
    await revealReport(page, "sma-ledger")
  )
    .getByText(/1 of 1 closed trades/)
    .waitFor();
}

// The same immutable snapshots exercise API history and browser-only history.
async function history_comparison({ page, requests, overrides }) {
  await select(page, "SMA crossover");
  await smaDates(page, "2024-01-01", "2024-01-31", 1, 2);
  await paste(page, shortPrices);
  await post(page, "Run analysis", "/api/run");
  await field(page, "Primary ticker").fill("DRAFT");
  const base = fixtureRun({
    ticker: "AAPL", csv: shortPrices, start: "2024-01-01",
    end: "2024-01-31", fast: 1, slow: 2, capital: 10000,
    fee: 0, slippage: 0,
  });
  base.market = "US";
  base.currency = "USD";
  base.result.metrics = { ...base.result.metrics, total_return: 0, max_drawdown: 0, sharpe: 0 };
  const runs = Array.from({ length: 5 }, () => structuredClone(base));
  runs[1].fast = 2; // Same ticker/source/metrics but different saved settings.
  runs[1].parameters.fee = 12;
  Object.assign(runs[2], {
    ticker: "INFY", market: "IN", currency: "INR", source: "Fixture alternate source",
    from: "2024-01-02", to: "2024-01-04",
  });
  Object.assign(runs[2].parameters, {
    start: "2023-12-01", end: "2024-02-01", capital: 25000,
    slippage: 8, benchmark_ticker: "NIFTY", benchmark_source: "csv",
  });
  runs[3].ticker = "OLD";
  delete runs[3].parameters;
  delete runs[3].market;
  delete runs[3].currency;
  delete runs[3].from;
  delete runs[3].result.risk_metrics;
  runs[3].result.metrics.sharpe = null;
  runs[4].ticker = "FIFTH";
  const summaries = runs.map((run, i) => ({
    id: 101 + i, created: `2026-12-${10 + i}T12:30:00Z`,
    ticker: run.ticker, source: run.source, market: run.market,
    currency: run.currency, metrics: run.result.metrics,
  })).reverse();
  const fixtureBefore = JSON.stringify({ runs, summaries });
  const readIds = [];
  let missing = null, pending = null;
  // Browser fixtures operate only on this test origin's disposable IndexedDB.
  async function browserSnapshots(action, id) {
    return page.evaluate(async ({ action, id, runs, summaries }) => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("northstar-hosted-history", 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(["recent", "snapshots"], action === "read" ? "readonly" : "readwrite");
          const snapshots = tx.objectStore("snapshots");
          let records;
          if (action === "seed") {
            tx.objectStore("recent").clear();
            snapshots.clear();
            for (const row of summaries) tx.objectStore("recent").put(row);
            runs.forEach((run, i) => snapshots.put(run, 101 + i));
          } else if (action === "delete") snapshots.delete(id);
          else if (action === "restore") snapshots.put(runs[id - 101], id);
          else {
            records = [tx.objectStore("recent").getAll(), snapshots.getAll()];
          }
          tx.oncomplete = () => resolve(records?.map((request) => request.result));
          tx.onabort = () => reject(tx.error);
        });
      } finally { db.close(); }
    }, { action, id, runs, summaries });
  }
  if (hosted) {
    await browserSnapshots("seed");
    await page.addInitScript(() => {
      const original = IDBDatabase.prototype.transaction;
      window.comparisonFixture = { reads: [], gate: false, started: false, release: null };
      IDBDatabase.prototype.transaction = function (stores, mode, ...rest) {
        const tx = original.call(this, stores, mode, ...rest);
        if (mode === "readonly" && stores.length === 1 && stores[0] === "snapshots") {
          const get = tx.objectStore.bind(tx);
          tx.objectStore = (name) => {
            const store = get(name), originalGet = store.get.bind(store);
            store.get = (id) => {
              window.comparisonFixture.reads.push(id);
              return originalGet(id);
            };
            return store;
          };
          if (window.comparisonFixture.gate) {
            window.comparisonFixture.gate = false;
            Object.defineProperty(tx, "oncomplete", { set(callback) {
              tx.addEventListener("complete", (event) => {
                window.comparisonFixture.started = true;
                window.comparisonFixture.release = () => callback.call(tx, event);
              });
            } });
          }
        }
        return tx;
      };
    });
  } else {
    const list = (route) => {
      overrides.set("GET /api/runs", list);
      return route.fulfill({ json: summaries });
    };
    overrides.set("GET /api/runs", list);
    for (const row of summaries) {
      const key = `GET /api/runs/${row.id}`;
      const read = async (route) => {
        overrides.set(key, read);
        readIds.push(row.id);
        if (pending) {
          const gate = pending;
          pending = null;
          gate.started.resolve();
          await gate.proceed.promise;
          await route.fulfill({ json: runs[row.id - 101] });
          gate.delivered.resolve();
          return;
        }
        return route.fulfill(row.id === missing
          ? { status: 404, json: { error: "Fixture snapshot no longer available" } }
          : { json: runs[row.id - 101] });
      };
      overrides.set(key, read);
    }
  }
  await page.reload({ waitUntil: "networkidle" });
  await select(page, "SMA crossover");
  // Restore the active report once, then make the draft deliberately disagree.
  let drawer = await history(page, 5);
  await field(drawer, "Group duplicates").uncheck();
  await button(drawer, "Load AAPL run 101").click();
  await drawer.waitFor({ state: "hidden" });
  await field(page, "Primary ticker").fill("DRAFT");
  const unchanged = async () => ({
    text: await view(page).innerText(),
    inputs: await view(page).locator("input, select, textarea").evaluateAll((nodes) =>
      nodes.map((node) => [node.id, node.value, node.checked])),
    market: await page.evaluate(() => localStorage.getItem("northstar.market")),
  });
  const draftBefore = await unchanged();
  const storageBefore = hosted ? await browserSnapshots("read") : null;
  const requestStart = requests.length;
  const checkbox = (id) => field(drawer, `Select ${runs[id - 101].ticker} run ${id}`);
  const count = (n) => drawer.getByText(`${n} of 4 selected`, { exact: true }).waitFor();
  drawer = await history(page, 5);
  await field(drawer, "Group duplicates").check();
  await drawer.getByText("×2 runs", { exact: true }).waitFor();
  await button(drawer, "Compare runs").click();
  assert.equal(await drawer.getByRole("checkbox", { name: /^Select / }).count(), 5);
  assert.equal(await drawer.getByText("×2 runs", { exact: true }).count(), 0);
  await count(0);
  assert(await button(drawer, "Compare selected").isDisabled());
  await checkbox(101).focus();
  await page.keyboard.press("Space");
  await count(1);
  assert(await button(drawer, "Compare selected").isDisabled());
  await checkbox(102).check();
  await count(2);
  assert(await button(drawer, "Compare selected").isEnabled());
  await field(drawer, "Filter by ticker").fill("INFY");
  await count(2);
  await checkbox(103).check();
  await field(drawer, "Filter by ticker").fill("");
  assert(await checkbox(101).isChecked());
  assert(await checkbox(102).isChecked());
  await checkbox(104).check();
  await count(4);
  assert(await checkbox(105).isDisabled(), "a fifth selection must be refused");
  assert(await checkbox(101).isEnabled(), "selected records remain deselectable at the limit");
  await checkbox(104).uncheck();
  assert(await checkbox(105).isEnabled());
  await checkbox(104).check();
  await button(drawer, "Compare selected").click();
  await heading(drawer, "Saved run comparison").waitFor();
  const table = drawer.getByRole("table", { name: "Saved backtest comparison", exact: true });
  await table.waitFor();
  assert.equal(await page.getByRole("dialog").count(), 1, "comparison stays in the History dialog");
  assert.equal(await table.getByRole("columnheader").count(), 5);
  assert((await table.getByRole("rowheader").count()) >= 15);
  const tableText = await table.innerText();
  for (const text of ["101", "102", "103", "104", "AAPL", "INFY", "OLD", "Not recorded"])
    assert(tableText.includes(text), `comparison table needs ${text}`);
  assert.match(tableText, /execution count/i);
  assert.match(tableText, /closed trades/i);
  assert.match(tableText, /0\.00%/);
  assert.match(tableText, /USD|\$/);
  assert.match(tableText, /INR|₹/);
  const notices = (await drawer.innerText()).replace(tableText, "");
  for (const category of [/ticker/i, /market|currency/i, /observed/i, /requested/i,
    /capital/i, /fee/i, /slippage/i, /benchmark/i, /source/i, /Comparability not verified/i])
    assert.match(notices, category);
  assert.match(notices, /identical.*data|same.*data|matching.*data/i);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await painted(page);
    await drawer.evaluate((node) => {
      node.scrollTop = 0;
      for (const child of node.querySelectorAll("*")) {
        if (child.scrollHeight > child.clientHeight) child.scrollTop = 0;
        if (child.scrollWidth > child.clientWidth) child.scrollLeft = 0;
      }
    });
    assert(await heading(drawer, "Saved run comparison").isVisible());
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    if (width === 1440)
      assert(await table.evaluate((node) => {
        const scroller = node.parentElement;
        const cell = node.tBodies[0].rows[0].cells[0].getBoundingClientRect();
        return scroller.scrollHeight > scroller.clientHeight && scroller.clientHeight >= 200
          && cell.top >= scroller.getBoundingClientRect().top && cell.bottom <= scroller.getBoundingClientRect().bottom;
      }), "desktop table scrolls inside the dialog with rows visible");
    if (width === 390) {
      assert(await table.evaluate((node) => {
        for (let parent = node.parentElement; parent; parent = parent.parentElement)
          if (parent.scrollWidth > parent.clientWidth && /auto|scroll/.test(getComputedStyle(parent).overflowX)) return true;
        return false;
      }), "mobile table scrolls within the dialog");
    }
    await capture(page, `history-comparison-${width}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await button(drawer, "Back to selection").click();
  await count(4);
  for (const id of [101, 102, 103, 104]) assert(await checkbox(id).isChecked());
  await button(drawer, "Clear selection").click();
  await count(0);
  await checkbox(101).check();
  await checkbox(104).check();
  if (hosted) await browserSnapshots("delete", 104);
  else missing = 104;
  await button(drawer, "Compare selected").click();
  await button(drawer, "Retry comparison").waitFor();
  assert.match(await drawer.getByRole("alert").innerText(), /104/);
  assert.equal(await table.count(), 0, "a missing snapshot must not yield a partial table");
  if (hosted) await browserSnapshots("restore", 104);
  else missing = null;
  await button(drawer, "Retry comparison").click();
  await table.waitFor();
  await button(drawer, "Back to selection").click();
  if (hosted) await page.evaluate(() => { window.comparisonFixture.gate = true; });
  else pending = {
    started: Promise.withResolvers(), proceed: Promise.withResolvers(), delivered: Promise.withResolvers(),
  };
  const late = pending;
  await button(drawer, "Compare selected").click();
  if (hosted) await page.waitForFunction(() => window.comparisonFixture.started);
  else await late.started.promise;
  await closeHistory(page);
  drawer = await history(page, 5);
  if (hosted) await page.evaluate(() => window.comparisonFixture.release());
  else { late.proceed.resolve(); await late.delivered.promise; }
  await painted(page);
  assert.equal(await heading(drawer, "Saved run comparison").count(), 0, "late reads cannot resurrect comparison");
  await button(drawer, "Compare runs").click();
  await count(0);
  await button(drawer, "Cancel comparison").click();
  assert(await field(drawer, "Group duplicates").isChecked(), "normal grouping preference survives comparison");
  await drawer.getByText("×2 runs", { exact: true }).waitFor();
  await closeHistory(page);
  assert.deepEqual(await unchanged(), draftBefore, "comparison must not restore or change draft, report or market");
  assert.equal(JSON.stringify({ runs, summaries }), fixtureBefore, "fixture snapshots are immutable");
  assert(requests.slice(requestStart).every((request) => request.method === "GET" && /^\/api\/runs(?:\/\d+)?$/.test(request.path)),
    "comparison cannot run analysis or contact a provider");
  if (hosted) {
    assert.equal(requests.length, requestStart, "hosted comparison uses IndexedDB, never the API");
    assert.deepEqual(await browserSnapshots("read"), storageBefore, "comparison does not write browser history");
    assert((await page.evaluate(() => window.comparisonFixture.reads)).includes(104));
  } else assert(readIds.includes(104));
}

async function configuration_layouts({ page, requests }) {
  const workspaces = [
    "SMA crossover",
    "Market regimes",
    "Monte Carlo",
    "Efficient frontier",
    "Pairs trading",
    "Momentum Trading",
    "Trend Following",
    "Mean Reversion",
    "Breakout Trading",
    "Market Making",
    "Graham valuation",
    "Graham paper strategy",
    "Options pricing",
    "Intraday Seasonality",
  ];
  for (const name of workspaces) {
    await select(page, name);
    const form = page.locator(".control-form");
    await form.waitFor();
    assert.equal(
      await page.locator(".footnote").count(),
      0,
      "repeated global warnings must not return",
    );
    if (name === "Pairs trading")
      assert.doesNotMatch(
        await form.innerText(),
        /Twelve Data adjusted daily closes/,
        "an empty form must not claim a provider before fetching",
      );
    const slug = name.toLowerCase().replaceAll(" ", "-");
    for (const width of [1440, 768, 390, 320]) {
      await page.setViewportSize({ width, height: width < 800 ? 844 : 900 });
      await painted(page);
      const dimensions = await form.evaluate((form) => {
        const inputs = [
          ...form.querySelectorAll(
            "input:not([type=checkbox],[type=hidden]), select",
          ),
        ].filter((el) => el.getBoundingClientRect().width > 0);
        return inputs.map((el) => ({
          id: el.id,
          type: el.type,
          width: el.getBoundingClientRect().width,
          height: el.getBoundingClientRect().height,
        }));
      });
      for (const input of dimensions) {
        assert.equal(
          Math.round(input.height),
          width <= 700 ? 44 : 36,
          `${name}/${width}: ${input.id} control height`,
        );
        if (width === 1440 && input.type === "number")
          assert(
            input.width <= 200,
            `${name}: numeric input stretches to ${input.width}`,
          );
      }
      if (width === 1440) {
        const misaligned = await form
          .locator(".control-row")
          .evaluateAll((rows) =>
            rows.flatMap((row) => {
              const bands = new Map();
              for (const input of row.querySelectorAll(
                "input:not([type=checkbox],[type=hidden]), select",
              )) {
                const field = input.closest(".field");
                if (!field) continue;
                const band = Math.round(field.getBoundingClientRect().top);
                const tops = bands.get(band) ?? [];
                tops.push(Math.round(input.getBoundingClientRect().top));
                bands.set(band, tops);
              }
              return [...bands.values()].filter(
                (tops) => Math.max(...tops) - Math.min(...tops) > 1,
              );
            }),
          );
        assert.deepEqual(
          misaligned,
          [],
          `${name}: controls in the same row need a shared baseline`,
        );
      }
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        `${name}/${width}: page overflow`,
      );
      if (width === 1440 || width === 390) {
        await capture(page, `config-${slug}-${width}`);
        if (process.env.NORTHSTAR_CAPTURES)
          await form.locator("..").screenshot({
            path: path.join(
              process.env.NORTHSTAR_CAPTURES,
              `config-panel-${slug}-${width}.png`,
            ),
            animations: "disabled",
          });
      }
    }
    if (name === "SMA crossover") {
      await page.locator(".sma-advanced summary").click();
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        await painted(page);
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          `SMA advanced/${width}: page overflow`,
        );
        await capture(page, `config-sma-advanced-${width}`);
      }
      await page.locator(".sma-advanced summary").click();
    }
    if (await field(page, "Use benchmark").isVisible()) {
      const toggle = field(page, "Use benchmark");
      const enabled = await toggle.isChecked();
      const before = await field(page, "Benchmark ticker").boundingBox();
      await toggle.setChecked(!enabled);
      assert.equal(await field(page, "Benchmark ticker").isDisabled(), enabled);
      const after = await field(page, "Benchmark ticker").boundingBox();
      assert.deepEqual(
        after,
        before,
        `${name}: benchmark toggles must not move the input`,
      );
      await toggle.setChecked(enabled);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  await select(page, "Research dashboard");
  await field(page, "Slippage (bps per side)").waitFor();
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await painted(page);
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      `Experiment/${width}: page overflow`,
    );
    await capture(page, `config-experiment-${width}`);
  }
  assert.equal(
    requests.filter((r) => r.method === "POST").length,
    0,
    "layout inspection and toggles must not calculate",
  );
}

async function main() {
  const realCases = {
    sma_start_dates,
    india_frontend,
    five_case,
    strategy_lab,
    options_surface,
    vol_target,
    dashboard_empty,
    history_sparse_legacy,
    history_saved_csv_reference,
    history_provider_source_switch,
    history_benchmark_csv_detach,
  };
  const cases = hosted
    ? { hosted_history, history_comparison, five_case, strategy_lab, options_surface }
    : {
        configuration_layouts,
        correlation_galaxy,
        dashboard_home,
        india_market_defaults,
        sector_rotation_map,
        workspace_guides_and_sharing,
        shell_and_controls,
        draft_and_history,
        history_comparison,
        sma_report,
        research_and_intraday,
        retained_workspaces,
        benchmark_controls,
        ...realCases,
      };
  assert(!only || Object.hasOwn(cases, only), `Unknown case ${only}`);
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || "chrome",
    headless: true,
  });
  const failures = [];
  try {
    for (const [name, test] of Object.entries(cases)) {
      if (only && only !== name) continue;
      if (mock && Object.hasOwn(realCases, name)) {
        console.log(`SKIP ${name}: requires the real API`);
        continue;
      }
      const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "northstar-test-"));
      let server, page, vite;
      try {
        const seed =
          name === "india_frontend"
            ? ["--legacy"]
            : name === "history_sparse_legacy"
              ? ["--sparse-legacy"]
              : Object.hasOwn(realCases, name)
                ? []
                : ["--legacy"];
        server = await startServer(scratch, hosted ? ["--hosted"] : seed);
        assert(
          Number.isInteger(server.port) &&
            server.port > 0 &&
            server.port <= 65535 &&
            server.port !== 8765,
          "Unsafe fixture port",
        );
        let origin = `http://127.0.0.1:${server.port}`;
        if (dev) {
          const { createServer } = await import(
            pathToFileURL(
              createRequire(path.join(root, "frontend/package.json")).resolve(
                "vite",
              ),
            ).href
          );
          vite = await createServer({
            root: path.join(root, "frontend"),
            server: {
              host: "127.0.0.1",
              port: 0,
              hmr: false,
              proxy: { "/api": origin },
            },
          });
          await vite.listen();
          origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
        }
        page = await browser.newPage({
          viewport: { width: 1440, height: 900 },
          reducedMotion: "reduce",
          serviceWorkers: "block",
        });
        if (!name.startsWith("india_"))
          await page.addInitScript(() => {
            if (!localStorage.getItem("northstar.market"))
              localStorage.setItem("northstar.market", "US");
          });
        page.setDefaultTimeout(5000);
        const requests = [],
          errors = [],
          external = [],
          overrides = new Map(),
          store = mock ? mockStore() : null;
        page.on("pageerror", (error) => errors.push(error.message));
        await page.context().route("**/*", async (route) => {
          const req = route.request(),
            url = new URL(req.url());
          if (url.origin !== origin) {
            external.push(url);
            return route.abort();
          }
          if (!url.pathname.startsWith("/api/")) return route.continue();
          const call = {
            path: url.pathname,
            method: req.method(),
            body: req.postDataJSON(),
          };
          requests.push(call);
          const send = async (route, pause = false) => {
            if (!mock) {
              if (!pause) return route.continue();
              const response = await route.fetch({
                maxRedirects: 0,
                timeout: 10000,
              });
              return route.fulfill({ response });
            }
            const [status, json] = mockResponse(call, store);
            return route.fulfill({ status, json });
          };
          const key = `${call.method} ${call.path}`,
            override = overrides.get(key);
          if (override) {
            overrides.delete(key);
            return override(route, send);
          }
          return send(route);
        });
        await page.goto(
          name.startsWith("india_") ? origin : `${origin}/?market=US`,
          { waitUntil: "networkidle" },
        );
        if (
          ![
            "dashboard_home",
            "dashboard_empty",
            "five_case",
            "india_market_defaults",
            "workspace_guides_and_sharing",
            "hosted_history",
            "options_surface",
            "india_frontend",
          ].includes(name)
        )
          await select(page, "SMA crossover");
        await test({ page, requests, errors, overrides, external });
        assert.deepEqual(errors, [], "browser page errors");
        assert.deepEqual(external, [], "unexpected non-fixture request");
        console.log(`PASS ${name}`);
      } catch (error) {
        failures.push(name);
        console.error(`FAIL ${name}: ${error.stack || error}`);
      } finally {
        await page?.close();
        await vite?.close();
        await server?.close();
        fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 3 });
      }
    }
  } finally {
    await browser.close();
  }
  assert.equal(failures.length, 0, `Failed cases: ${failures.join(", ")}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
