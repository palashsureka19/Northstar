# Northstar Template Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development or superpowers:executing-plans. Check off tasks only after verification.

**Goal:** Implement the supplied Northstar dashboard with the actual Trading Sim workflows and results.

**Architecture:** Use the reference for layout and interactions. Keep React, Lightweight Charts, the local Python API, and SQLite history. Return financial results from Python; derive visual summaries from those results in React.

**Spec:** `new_template.html` (layout/interaction reference), `DESIGN.md` (incumbent identity), `AGENTS.md` and `STRATEGY_HANDOFF.md` (constraints).

## Global constraints

Keep the server bound to 127.0.0.1. Store `TWELVEDATA_API_KEY` in ignored `.env`; never commit keys, private CSV files, or SQLite data. Do not expose the server to a network without authentication and request protections.

Treat `trading_sim.sqlite3` as user data. Leave the original file, existing saved runs, and Git index untouched. Keep the server on `127.0.0.1`. Local implementation only: no live market-data requests during verification, staging, commits, publication, or deployment without separate approval.

Work in a scratch source copy (no committed HEAD for a linked worktree); exclude private data and integrate only reviewed files that still match their preimages. No new runtime dependency, template script/CDN/font, fake results, invented live status, or schema migration. Only explicit successful SMA runs save. Older snapshots must stay readable.

## Review focus

1. Empty, canceled, or restored CSV must not silently fetch prices.
2. Both sides of trade costs belong in closed returns. Open holdings are unrealized.
3. Short, flat, and overlapping samples must not produce false statistics.
4. Navigation or dismissal while a request is in flight must not replace a new workspace.
5. Older snapshots cannot acquire invented trades, fees, assumptions, or grid results.

### Task 1: SMA data contract and offline inputs

Files: `trading_sim.py`, new `sma_selfcheck.py`. First write and run failing engine and temporary-DB HTTP tests. Fixture `[10,12,9,7,8]`, windows 1/2, enters at 9 on day 3 and exits at 7 on day 4. At 20,000 and 1% combined cost per side, shares = 20,000/(9×1.01), proceeds = shares×7×0.99, net return = proceeds/20,000−1. Assert an open position has no closed trip, invalid input never fetches or saves, and old JSON is read back unchanged.

- [ ] Extend `backtest(..., benchmark=None, *, capital=10000)`, `buy_hold(..., *, capital=10000)`, and `/api/run`. Validate finite capital 1–1e9, whole windows, costs, and explicit CSV before provider use. Default benchmark stays SPY for provider runs; primary CSV defaults to no external benchmark. Preserve buy-and-hold; align distinct benchmark comparisons to shared dates. Benchmark CSV stays offline.
- [ ] Add `parameters: {start,end,capital,fee,slippage,benchmark_ticker,benchmark_source}`; source is `csv`, `twelve_data`, `primary`, or null. Add `result.round_trips` with `entry_date,exit_date,entry_price,exit_price,shares,costs,net_pnl,net_return,holding_days,mae,mfe`. MAE/MFE are before-cost excursions across observed closes from entry through exit. Add exposure (fraction of between-close intervals held) and pass exact net returns to risk metrics.
- [ ] Optional `include_grid` boolean (false unless requested) adds `result.sensitivity: {fast,slow,cells}` using `[10,15,20,30,50] × [40,50,100,150,200]`, same prices, costs, capital, at most 5,000 closes. Skip `fast>=slow` or `slow>=len(prices)`. Cells hold `{fast,slow,total_return,sharpe}`; undefined Sharpe is null. A 221-row fixture yields 23 cells and the 20/50 cell matches the main run. No extra fetch or write.
- [ ] Make one-series CSV in Monte Carlo, Markov, and Graham paper offline by default with primary buy-and-hold. Preserve optional benchmarks and provider defaults. Run `python -B sma_selfcheck.py`, `python -B selfcheck.py`, `python -B risk_selfcheck.py`, and `python -B market_selfcheck.py`.

### Task 2: Northstar shell, SMA controls, and real History

Files: `frontend/src/App.tsx`, new `frontend/src/components/SmaControls.tsx` and `frontend/src/northstar.css`. Write browser assertions before UI changes.

- [ ] Adopt the compact shell and SMA landing (48px desktop header, 228px sidebar/collapsed rail, active breadcrumb, paper-only status, narrow Workspaces disclosure, grouped routes, and SMA jump row). Use a native workspace palette with Ctrl/Command+K, search, Arrow/Enter, Escape, and focus return. Keep all controls reachable without hiding document overflow.
- [ ] Show ticker, fast/slow, capital, commission, slippage, dates, and 1Y/3Y/5Y/Max presets. Use selected end for presets. Native Paste CSV applies only to draft; Run explicitly submits. Allow optional remote benchmark ticker in Twelve Data mode and local benchmark CSV in CSV mode. Restore saved primary CSV from stored closes; require repaste if a saved benchmark CSV cannot be recovered.
- [ ] Use a native History drawer for actual `/api/runs`, preserving search, sign filters, duplicate grouping, and retry. Load actual `/api/runs/{id}` without recomputing; show failure and ignore late responses after dismissal/navigation. Preserve legacy replay.

### Task 3: Real SMA report

Files: new `frontend/src/components/SmaReport.tsx`, `frontend/src/components/TimeSeriesChart.tsx`, `frontend/src/App.tsx` and `frontend/src/northstar.css`. Test against known actual outputs, not hardcoded UI samples.

- [ ] Render the six KPIs, equity and separate drawdown, close and prior-window SMAs, and 126-return rolling Sharpe (sample SD, zero rate, 252 annualization). Toggle actual overlays and BUY/SELL fills. Short/flat series show unavailable rather than zero.
- [ ] Show benchmark attribution over equal spans, suppress mismatched-period overlays, and report defined beta/Treynor/exposure. Extra alpha/IR/capture use matched sessions with labeled conventions or are unavailable. Histogram and holding/streak stats use exact closed trips. Show month-end changes, missing and edge periods, and annual compounding without assigning a multi-month gap to one month.
- [ ] Show actual in-sample grid. Applying a cell fills draft windows only. Ledger has exact paired executions, date/ID search, All/Winners/Losers, latest/P&L/return sort, and export of filtered rows. Label close-only MAE/MFE. Legacy snapshots use a fill-only view. Include anchors `sma-chart`, `sma-tear-sheet`, `sma-seasonality`, `sma-grid`, and `sma-ledger`.

### Task 4: Research views and release checks

Files: `frontend/src/App.tsx`, `frontend/src/northstar.css`, new `tests/northstar_fixture.py` and `tests/northstar_browser.cjs`.

- [ ] Add real Markov state/volatility/threshold/persistence and state counts, actual Monte Carlo terminal P5/P50/P95 and loss frequency, and Graham formula and growth/yield sensitivity. Preserve user-triggered Yahoo, actual Options and two-asset Frontier, Pairs, Graham paper, four daily backtests, seeded Market Making, and TradingView with its fallback. Do not fake VIX, market flows/movers, conditional regime returns, alternate regime windows, Monte Carlo ES, or a frontier capital-market line.
- [ ] Serve the build with the real Python Handler at `127.0.0.1:0`, fixture prices and fundamentals, fixed IST, and a disposable DB. Block other origins in Chromium. Exercise all 14 workspaces, bad inputs/recovery, no-trade/no-fill cases, keyboard dialogs, SMA results, filtered CSV download, grid, old/new History, and no unwanted persistence or page errors. Check 1440/768/390/320px and inspect captures.
- [ ] Run all four Python checks, `npm run lint`, `npm run build` and the Chromium harness. Reconcile concurrent edits before copying back. Verify the integrated build against the same offline suite. Leave the existing server process and user database alone during verification.
