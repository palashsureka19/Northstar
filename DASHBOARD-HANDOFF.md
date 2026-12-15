# Northstar dashboard handoff — 2026-12-08

Read `AGENTS.md` first. The **Graham strategy fix and dashboard spacing pass are implemented and verified**. The existing dashboard at `http://127.0.0.1:8765` served the latest built HTML and assets byte-for-byte; refresh the browser tab, not the Python process. No implementation is pending. Use this handoff for current status; `UI-HANDOFF.md` has older layout instructions and is historical.

## Latest scope and decisions

- The user asked to fix spacing across the dashboard, borrow useful UI elements from `northstar_strategy_workbench.html`, and **preserve existing graphs and KPIs**. Two agents used the actual dashboard on desktop and mobile. The reference HTML was read locally; no CDN dependencies or sample data were copied.
- `frontend/src/App.tsx:177` and `frontend/src/index.css:68`: grouped sidebar and mobile Workspaces picker, consistent panel insets and form headers, responsive field/result grids, paired dates, and a footer with the assumption/source note and Run action. Single-ticker analyses retain Paste CSV. Frontier and Pairs show Twelve Data only because their analysis needs two ticker series and this CSV input provides one.
- `frontend/src/App.tsx:352`: readable trade/signal tables and explicit History empty states. Graham's hindsight warning remains before results, then headline KPIs and the equity chart, then secondary risk metrics. Frontier marker labels moved into the legend so they no longer collide on the plot (`frontend/src/components/FrontierChart.tsx:67`); marker coordinates and series are unchanged.
- `frontend/src/components/OptionsChart.tsx:32` keeps the visible range on resize so the existing payoff plot fits narrow screens. `frontend/src/MarketWatch.tsx` and `frontend/src/market-watch.css` reduce spacing waste when a widget fails; successful widget configuration was not changed. No analytical formulas or KPI values changed during the spacing work.

## Graham strategy

The user chose **long or cash**, replacing the capped short that still could go to $0 on an overvalued rally. `strategies.py:159` enters only when the prior close is strictly below the discounted estimate and exits to cash when the prior close reaches or exceeds the estimate. Fills still occur at the next close; commissions, slippage, benchmarking, and the API shape are unchanged. It is not an equity floor or a guarantee against loss. Applying a fixed present-day estimate to past prices is an illustrative paper test with hindsight. `GRAHAM-RESTART-HANDOFF.md` contains the offline `/api/analyze` regression fixture; don't follow its restart steps unless needed.

## Verification

- `python -B selfcheck.py` passed. The overvalued $120–$360 rally remains at $10,000 without trades; mixed-path, fee, and benchmark assertions pass.
- `npm --prefix frontend run build` passed (existing >500 kB chunk warning). `npm --prefix frontend run lint` had four existing React warnings, no errors. Scoped `git diff --check` passed. Served bundle verified: `index-B0QV9na9.js` and `index-BijKImex.css`.
- Isolated Chrome/Playwright exercised all nine workspaces at **1440, 1080, 820, 390, and 320px** without page-level horizontal overflow. Checked CSV analysis, presets and filters, Graham trade prices/order, Frontier allocation and legend, Options payoff/Greeks, History save/load in a temporary DB, and Market Watch's failure fallback. Inspected desktop/mobile screenshots, including the final Frontier legend. Live providers and successful TradingView embeds were not tested.
- Scratch fixtures and screenshots, if still present: `%LOCALAPPDATA%\Temp\northstar-spacing.5ltZbk\`. `dashboard-check.cjs` starts `fixture-server.py` with deterministic prices, stubbed Yahoo, a disposable SQLite DB, and an OS-assigned loopback port. It blocks external browser requests. Do not reuse another browser's running MCP profile.

## DESIGN.md review — no edits made

1. `DESIGN.md:166` ends mid-sentence in the Neutral color description. Treat it as a draft, not a mandate to redesign.
2. `DESIGN.md:159`: replace the full-viewport 75% data-area target with a check such as “at 1440×900 with settings collapsed, show headline KPIs and the primary plot without scrolling.” The shell alone leaves only about 76% of viewport area before the form or gaps.
3. `DESIGN.md:10`: `#64748B` reaches only **3.83:1** on `#0F161B` and **3.51:1** on `#151F26`. Use `#94A3B8` for small text on those surfaces (7.12:1 and 6.52:1); reserve the darker token for appropriate non-text details.

## Preserve on resume

Keep the server on `127.0.0.1`. Leave `.env`, provider settings, and `trading_sim.sqlite3` alone. The real `/api/run` saves history; use `/api/analyze` for a non-saving smoke test or a disposable DB to test persistence. The `master` working tree already contains many staged and unrelated changes; nothing was staged, committed, or pushed for this work. An untracked `frontend/src/graphify-out/cache/stat-index.json` is a generated cache, not part of the UI. Wait for the user's next task rather than redoing the spacing pass, changing the design, or restarting a working server.
