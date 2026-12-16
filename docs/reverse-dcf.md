# Reverse DCF Terrain

Open `/?workspace=dcf` for the dedicated workspace. Enter an NSE ticker (the `.NS` suffix is optional) and load annual inputs through the existing Yahoo fundamentals endpoint with `mode: "dcf"`. Initial lookup uses RELIANCE. Revenue/EBIT and balance-sheet debt/cash/shares use the latest common annual period; the reference quote has its own timestamp. Missing inputs, financial companies and mixed statement/quote currencies are rejected. Yahoo vendor consolidation, EBIT scope and corporate-action basis require review; source warnings and imported originals stay in the disclosure after edits. Imported precision is retained internally; fields display at most two decimals and accept comma-separated numbers. Scenario assumptions remain editable and are retained across ticker loads.

This offline assumptions explorer uses absolute rupees and individual shares internally. Inputs and cash flows display in crore (10,000,000); values display in rupees per share. The reference price is never an input to the DCF calculation.

For years t=1 through 5, revenue grows at the selected constant rate. EBIT margin equals base margin plus (selected margin minus base margin) × t/5. NOPAT equals EBIT × (1 − tax). Reinvestment equals incremental revenue divided by sales-to-capital; FCFF equals NOPAT minus reinvestment. Growth is nonnegative.

Terminal NOPAT uses year-five revenue grown once at terminal growth, year-five margin and the stated tax rate. Terminal FCFF equals terminal NOPAT × (1 − terminal growth / terminal ROIC). Terminal value equals terminal FCFF / (WACC − terminal growth). Enterprise value is the five discounted FCFFs plus terminal value discounted five years. Equity equals enterprise value minus net debt; per-share value divides by shares. Terminal reinvestment exceeding 100% is unsupported and errors explicitly.

## Example and source disclosures

Infosys FY2024 consolidated figures come from its [annual report](https://www.infosys.com/investors/reports-filings/annual-report/annual/documents/infosys-ar-24.pdf), function-wise consolidated profit and loss (PDF page 338). Original revenue is ₹153,670 crore and operating profit ₹31,747 crore. The source disclosures in the application preserve original inputs alongside edited assumptions and explain the net-cash treatment and share basis.

Reference ₹1,498.80 is the issuer-reported NSE monthly high for July 2023, [Q2 FY2024 report, PDF page 5](https://www.infosys.com/investors/reports-filings/quarterly-results/2023-2024/q2/documents/q2-2024.pdf). It is neither a daily closing quote nor a current quote. This retrospective illustration uses later annual accounts and is not a historical investment test. Tax, sales-to-capital, WACC, terminal growth and terminal ROIC are illustrative assumptions.

The surface uses a fixed vertical scale across WACC and reference edits. Contours linearly interpolate triangular grid facets; the lead sentence linearly interpolates adjacent growth grid points and is approximate. No crossing produces “No match in this range.” Mobile opens the keyboard-accessible heatmap; desktop uses SVG 3D without WebGL or a chart dependency.

Run `node tests/reverse_dcf_selfcheck.mjs`, `node tests/reverse_dcf_browser.cjs`, and the repository self-checks. Browser verification uses installed Edge and captures desktop/mobile to ignored `frontend/test-results/`.
