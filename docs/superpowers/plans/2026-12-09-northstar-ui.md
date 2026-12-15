# Northstar Template — UI Revamp Implementation Plan

> **For agentic workers:** Follow the test-first and scoped review steps from `superpowers:subagent-driven-development` or `superpowers:executing-plans`. Use the scratch-copy and no-commit workflow below instead of Git-based setup. This is the UI chat's plan; start when the user gives this lane its kickoff.

**Goal:** Make the local React dashboard look and behave almost exactly like `new_template.html`, using real Trading Sim inputs, results, and saved runs.

**Architecture:** Recreate the template in the existing React app, not by serving its standalone page or porting its demo JavaScript. Use deterministic contract fixtures to build and test the UI independently while the other chat works on the API.

**Tech Stack:** React 19, TypeScript, Vite, Tailwind, existing shadcn components, Lucide, Lightweight Charts 5, Chromium/Playwright for tests.

**Spec:** [`new_template.html`](../../../new_template.html) is the visual source of truth. [`DESIGN.md`](../../../DESIGN.md) guides additions the template does not cover; it does not override the template. Read the sibling [shared API contracts](2026-12-09-northstar-data-and-verification.md#shared-api-contracts) before wiring requests. These two plans replace `2026-12-09-northstar-template.md` for execution. The public demo and parked Pairs showcase are out of scope.

## Global Constraints

- Keep the server bound to `127.0.0.1`. Store `TWELVEDATA_API_KEY` in ignored `.env`; never commit keys, private CSV files, or SQLite data. Do not expose the server to a network without authentication and request protections.
- Treat `trading_sim.sqlite3` as user data. Leave the original file, existing saved runs, and Git index untouched. No live market-data requests during verification, staging, commits, publication, or deployment without separate approval. Do not restart the existing server or replace its served assets.
- Use local assets, existing components, native dialogs and the existing chart library. No new runtime dependency, template CDN, remote font fetch, demo script, invented trade or market data, or automatic provider run on load. Leave the supplied template unchanged.
- Keep all 14 current workspaces, calculations and data sources. Add Intraday Seasonality as workspace 15. Only explicit successful SMA runs save. Preserve TradingView widgets and their fallback; don't add new outbound dependencies.

## Review Focus

1. The shell must match the reference at desktop width; the same controls must work at 320px without page overflow (U1, U5).
2. Applying/canceling CSV, changing presets or applying a grid cell must not fetch or save a run (U2, U3).
3. A late run, History detail, or Yahoo response must not update a different workspace or overwrite newer form input (U2, U4).
4. Partial, flat, benchmark-mismatched and legacy reports must not invent values (U2, U3).
5. Intraday sparse/empty cells must read as unavailable, not 0%, using the supplied bar-end clock (U4).

## Start both chats in parallel

1. Verify the Trading Sim repo root. Read `AGENTS.md`, the template sections below, `frontend/src/App.tsx`, `frontend/src/App.css`, `frontend/src/components/TimeSeriesChart.tsx`, and the shared API contracts. Use the project graph and design skills as applicable.
2. Use `%TEMP%/Northstar-2026-12-09/ui` for this lane: allowlisted current working sources in `src/`, original bytes/hashes in `preimage/`, and status in `progress.md`. Record new target files as absent. There is no committed HEAD; do not create a worktree or baseline commit. Include `frontend/.gitignore` and the lockfile. Exclude Git metadata, `.env`, credential files, private CSVs, real SQLite files/sidecars, generated builds and unrelated artifacts. Use existing cached dependencies and Chromium; build only in scratch. Resume from an existing ledger rather than overwriting it.
3. Do not wait for the API lane. For standalone UI checks, serve the scratch build from a loopback-only test server and use same-origin Playwright overrides for the contract (`--mock-api`). An optional starter runner is `%TEMP%/northstar-template.HGCZxC/tests/northstar_browser.cjs`; recheck it before use. Keep all stubs in tests, never in `frontend/src/` or the build. The default, final browser suite uses the data lane's real Handler fixture without response overrides for success paths.

### Ownership and agents

| Owner | Files / responsibility |
| --- | --- |
| UI coordinator | `frontend/src/App.tsx`, `frontend/src/App.css`, `frontend/src/index.css`, optional `frontend/src/components/SmaControls.tsx`, UI wiring, `tests/northstar_browser.cjs`. One editor of `App.tsx`. |
| UI worker 1 | `frontend/src/components/SmaReport.tsx` and its scoped CSS; SMA-specific additions to `TimeSeriesChart.tsx`. |
| UI worker 2 | `frontend/src/components/IntradayMap.tsx` and its scoped CSS. |
| UI worker 3 | `frontend/src/components/ResearchPanels.tsx` and the existing `MarketWatch.tsx` / `market-watch.css`, or read-only visual review. |
| Data chat only | Python sources, `tests/northstar_fixture.py`, integrated copy-back. Do not edit those files or the live build. |

Use up to **3 subagents concurrently**, with non-overlapping writes and no nested delegation. Give each their task, file allowlist, contract and acceptance cases. The coordinator owns shared imports and the browser runner, reviews each diff, and keeps implementation in scratch.

### U1 — Match the template's shell and control card

**Reference:** `new_template.html:12` (tokens), `:76` (header), `:146` (sidebar), `:165` (content), `:624` (SMA controls).

- [ ] Write `shell_and_controls` in `tests/northstar_browser.cjs`: first heading is “SMA crossover”; desktop header is 48px and expanded sidebar is 228px; grouped workspace labels, breadcrumb and SMA jump links are present. Ctrl/Cmd+K opens the palette; search for Pairs, select with arrows + Enter; Escape returns focus to the opener. At 320px Workspaces opens usable navigation, without horizontal page scroll. No initial analysis POST.
- [ ] Run `node tests/northstar_browser.cjs --mock-api --case shell_and_controls` on the baseline. Support `--case <name>` in the runner. Expected RED: baseline opens on Pairs or fails new shell checks.
- [ ] Recreate the compact Northstar top bar, logo treatment, breadcrumb placement, grouped sidebar/active state, workspace column, jump links, and right-aligned History. Match the template's dark surfaces (`#060a0d`, `#080d11`, `#0b1116`), border (`#1a252e`), rounded cards, spacing, tabs, typography hierarchy, and tabular figures. Preserve desktop collapse; use the phone Workspaces disclosure where a fixed sidebar won't fit. Keep the header status slot but show truthful local/paper status instead of mock market chips. Use local font equivalents if the template fonts are unavailable offline.
- [ ] Match the template's SMA card: ticker, source toggle, fast/slow, capital, slippage, dates, `1Y / 3Y / 5Y / Max`, and Run. Fit commission, optional benchmark inputs, and Include sensitivity grid in a compact advanced area. Presets use the chosen end date and clamp leap-day rollover. Preserve the current provider Max start of `2020-01-01`, not a promise of complete history; keep CSV date bounds editable. No hidden SPY in CSV mode or resubmit on render.
- [ ] Rerun `shell_and_controls`. Expected GREEN: keyboard navigation/focus, layout, and no-POST startup pass.

### U2 — Make CSV and the History drawer real

**Reference:** `new_template.html:170` (History), `:192` (CSV modal). **Consumes:** `/api/run`, `/api/runs`, `/api/runs/{id}`.

- [ ] Add `draft_and_history`: canceling pasted replacement keeps applied CSV; Apply does not run; CSV mode Run sends nonblank `csv` without a provider benchmark; provider mode omits `csv`. Fix invalid CSV and rerun. Assert History count, search, All/Gains/Losses, duplicate grouping, retry after list/detail failure and old/new replay. With a delayed detail response, dismiss or navigate; receipt cannot switch workspace, change a newer result or post a run. Repeat with delayed analysis.
- [ ] Run `node tests/northstar_browser.cjs --mock-api --case draft_and_history`. Expected RED for missing dialog/draft or stale response protection.
- [ ] Use native `<dialog>` for the template-style Paste CSV panel and right drawer. State clearly that SMA accepts daily `date,close`, not OHLCV. Tentative text is separate from applied text; Cancel never changes it. Preserve modal focus/Escape, empty states and retry. Guard request results on dismissal, workspace changes or newer requests.
- [ ] Replay the actual saved snapshot, not a recompute. Restore recorded settings and show observed `from/to` separately from requested `parameters.start/end`. Restore a saved primary CSV from stored closes if available. For a saved separate benchmark CSV, require repaste before rerun; never silently substitute a provider. On legacy runs, label what was not recorded rather than showing defaults as old settings.
- [ ] Rerun `draft_and_history`. Expected GREEN: requests, focus/recovery, and saved counts match explicit actions.

### U3 — Reproduce the SMA report with actual data

**Reference:** `new_template.html:703`–`:1043`. **Produces:** `SmaReport({run, onApplyWindows})` in `frontend/src/components/SmaReport.tsx`; `run` uses the shared SMA response and `onApplyWindows(fast, slow)` edits the draft only.

- [ ] Add `sma_report`: assert six KPIs, chart modes/toggles, closed trip from Data Task D1, monthly gaps, actual sensitivity, ledger sorting/filtering and filtered CSV download. A Jan–Feb–Apr series cannot attribute a Feb–Apr change to April. Flat or short rolling windows have no Sharpe. Applying 20/50 updates draft windows, not the current report or saved count. Legacy fills get no invented net P&L or excursions. Run `node tests/northstar_browser.cjs --mock-api --case sma_report`; expect RED for missing report features.
- [ ] Keep template sequence and proportions: controls → six KPIs (Total Return, CAGR, Max Drawdown, Sharpe, Sortino, Win Rate/R:R) → chart → benchmark attribution and trade-return distribution → monthly matrix → sensitivity → execution ledger. Use compact cards, 2/3/6-up KPI layout and the template matrix treatments. Before Run, show matched empty states, not mock performance. Use anchors `sma-chart`, `sma-tear-sheet`, `sma-seasonality`, `sma-grid`, `sma-ledger`.
- [ ] Port Equity / Price & SMA / Rolling Sharpe via `TimeSeriesChart`. Use separate drawdown, actual starting capital and actual strategy/primary/reference/fill toggles. Plot recorded prior-window SMAs. Rolling Sharpe uses 126 between-close returns, sample standard deviation, zero risk-free rate and 252 annualization; undefined is unavailable, not 0.
- [ ] Show same-period attribution only: label shared dates and don't compare or overlay mismatched spans. Show beta, Treynor and exposure when defined; unsupported alpha/IR/capture stay unavailable. Compute trade distribution, holding and streaks from closed trips. Use adjacent calendar months' last observed closes; mark gaps and partial edge coverage. Label the period covered by annual compounding.
- [ ] Render the returned in-sample grid, with unavailable cells disabled. An absent grid has an explanatory empty state. Ledger supports date/ID search, All/Winners/Losers, latest/P&L/return sort, and export of shown rows. Label MAE/MFE close-only; retain fill-only legacy view. Rerun `sma_report`; expect GREEN.

### U4 — Match research views and add Intraday Seasonality

**Reference:** `new_template.html:1434`–`:2088`. **Consumes:** existing research responses and the [intraday wire contract](2026-12-09-northstar-data-and-verification.md#intraday-seasonality).

- [ ] Add `research_and_intraday`: Markov shows real counts, 20-day volatility, threshold and transitions; no observed outgoing transitions renders unavailable. Monte Carlo summary matches final `fan` P5/P50/P95 and `probability_of_loss`. Check Graham assumptions, including a failed/late Yahoo lookup. Intraday fixture shows `+0.33%` at Mon 09:30 with `n=3`, Tue `n=1` with no return, and distinct unobserved vs zero cells. Invalid daily CSV can be corrected without a save. Run `node tests/northstar_browser.cjs --mock-api --case research_and_intraday`; expect RED for the missing panels/map.
- [ ] Match the reference research layout, summary cards and charts with real outputs. Use Markov `regime_series`, `median_volatility`, `state_days`, `transition_matrix` and observed transitions. Use Monte Carlo final `fan` and the scenario disclaimer. Graham sensitivity uses `EPS × (8.5 + 2g) × 4.4 / Y` on submitted assumptions; forward EPS is not a five-year forecast, and Yahoo lookup stays user-triggered. Keep Pairs, Frontier, Options, Graham paper, four daily strategies and seeded/synthetic Market Making working. Market Watch keeps TradingView/fallback and session metadata. Missing mock flows/movers/treemap, ES, capital market line and alternate regime metrics aren't real data; keep the visual treatment with an unavailable state or actual supported content.
- [ ] Add workspace ID `intraday_seasonality` in Market & regimes. Use the template's matrix/card styling in a dedicated workspace, separate from SMA monthly seasonality. Paste `timestamp,close`, choose 15 (default), 30 or 60 minutes, and explicitly Analyze. Explain one instrument, bar-close times and offsets as supplied. Show Mon–Sun rows and ending `HH:MM` columns in an accessible table with signed percentages, sample counts, diverging legend and neutral zero. Sparse/unobserved cells have no return color. Show imported date range, cadence, and the 3-observation threshold. Scroll wide tables within their panels on phones. Rerun `research_and_intraday`; expect GREEN.

### U5 — Check visual fidelity and hand off

- [ ] Run `npm --prefix frontend run lint` and `npm --prefix frontend run build` in scratch. Expect exit 0; record warnings. Run `node tests/northstar_browser.cjs --mock-api` while API work proceeds; the data lane reruns `node tests/northstar_browser.cjs` against the real Handler. The default runner launches the fixture, uses its `--legacy` option for saved-run replay cases, rejects port 8765, blocks non-fixture origins, and tests all 15 workspaces. Report any stubs, missing checks or failures; fixture-only UI checks are not end-to-end.
- [ ] Inspect actual captures at 1440/768/390/320px. Compare shell, SMA controls/KPIs/chart/lower report, dialogs and layout to `new_template.html` locally, using the source for dimensions if offline template rendering is unavailable. Prioritize placement, density, borders/colors, typography, chart proportions and interactions over any mock numbers. Check focus, touch and reduced motion; reject page overflow and unintended requests/saves. Document any intentional visual deviations (real data, local fonts, smaller screens or accessibility), not a freeform restyle.
- [ ] When reviewed, write `%TEMP%/Northstar-2026-12-09/ui/handoff.md`: scratch source path, file list, preimage/absent manifest, captures, exact commands/results, any fixture overrides, and remaining blockers. Do not copy into the active checkout. The data chat uses that handoff to integrate; if it already ended, the user can send this path to resume integration.
