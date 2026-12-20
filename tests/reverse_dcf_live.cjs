// Explicit live smoke check; requires Yahoo access and a running deployment.
const { createRequire } = require("node:module");
const path = require("node:path");
const { chromium } = createRequire(path.resolve("frontend/package.json"))(
  "playwright",
);
(async () => {
  const browser = await chromium.launch({ headless: true, channel: "msedge" });
  try {
    const page = await browser.newPage();
    await page.goto(
      `${process.argv[2] || "http://127.0.0.1:8766"}/?workspace=dcf`,
    );
    await page
      .getByText(
        "Annual inputs loaded. Illustrative forecast assumptions retained.",
        { exact: true },
      )
      .waitFor({ timeout: 90000 });
    await page
      .getByText("Loaded stock source & original values", { exact: true })
      .click();
    console.log(
      await page.locator("section.reverse-dcf details").last().innerText(),
    );
    await page.screenshot({
      path: "frontend/test-results/reverse-dcf-live.png",
      fullPage: true,
    });
    console.log("Live hosted Yahoo stock loading passed.");
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
