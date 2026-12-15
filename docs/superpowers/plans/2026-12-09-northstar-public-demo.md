# Northstar Public Demo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Open Northstar on a working sample backtest and add an intraday seasonality heatmap as its signature research view.

**Architecture:** A separate static Vite build consumes sample JSON computed offline in Python. It reuses the current engine for comparisons and reads only generated sample aggregates for the seasonality map. The normal local build never imports the demo.

**Tech Stack:** Standard-library Python, `zoneinfo` with IANA data (`tzdata` where needed), React, TypeScript, Vite, existing Lightweight Charts, semantic HTML table for the map.

**Spec:** [Northstar public demo design brief](../specs/2026-12-09-northstar-public-demo-design.md)

## Global Constraints

- Preview a separate static build with reproducible, labeled sample data: no live data, credentials, uploads, local API, or database. Real data requires redistribution clearance before any public use.
- Preserve the local app, SMA-only History, and the original database and Git index. Keep the Pairs refresh parked. No staging, publication, or deployment without separate approval. Do not commit without approval either.
- Use the incumbent design language, keyboard and touch controls, and visible sample-data labels.

## Review Focus

1. Warmup differs by strategy: no strategy can enter before the common first eligible fill date (Task 1).
2. Higher costs change the actual engine results, not just a label or tooltip (Tasks 1–2).
3. A time-zone offset change must not move the opening slot an hour (Task 3).
4. Half days, missing bars, and sparse data must not be colored as zero return (Tasks 3–4).
5. Serving only the static folder must work at phone width without a private API or third-party asset request (Tasks 2 and 4).

## Milestone A: Chart-led demo, ready to preview locally

### Task 1: Generate the comparison bundle

**Files:** Create `demo_comparison.py`, `demo_selfcheck.py`. Reuse `strategies.py:235` (`daily_close_strategy`) and `trading_sim.py:197` (`buy_hold`) unchanged.

**Interfaces:** `build_comparison() -> dict` returns `source: "Simulated prices"`, `benchmark` (the existing `buy_hold` result), and `presets` (ordered `total_bps`, `fee_bps`, `slippage_bps`, and `strategies` keyed by the four current API IDs). Strategy values have `lookback`, `equity`, and `metrics`. `python demo_comparison.py --output PATH` writes strict JSON; the default path is `frontend/demo/generated/comparison.json`.

- [ ] **Write checks:** Bundle twice with the same settings and assert equality. For every preset, check `len(equity) == 120`, matching dates with the benchmark, starting value `10000`, and no initial fill. With a strictly increasing series, expect the first Momentum and Trend fills on the second scored close. Check preset totals `[0, 10, 25]` and that Momentum ending equity at 25 bps is lower than at 0. Stub provider lookup and DB initialization to fail if used.
- [ ] **Run `python demo_selfcheck.py`:** Confirm the missing generator is what fails.
- [ ] **Implement:** Start at 100 on `2024-01-02` and generate 170 synthetic weekdays. For transitions indexed `i=1..169`, multiply by `1 + drift[i // 30] + rng.uniform(-.01, .01)`, then round to four decimals. Use seed 42 and `drift=(.003, -.005, 0, .004, -.002, .003)`. Score the last 120 closes. Fix lookbacks at 20 for Momentum, Mean Reversion (3% discount), and Breakout; 50 for Trend. Run the unmodified engine with exactly `N` pre-score closes for Momentum and Breakout or `N-1` for Trend and Mean Reversion, so the first eligible fill is the second scored close. Drop warmup equity; compute buy-and-hold once from scored closes. Keep any test-only fixture out of the public output.
- [ ] **Verify:** `python demo_selfcheck.py` passes. Generate JSON twice at temporary paths and compare bytes.

### Task 2: Build and inspect the first screen

**Files:** Create `frontend/demo/index.html`, `frontend/demo/main.tsx`, `frontend/demo/CompareView.tsx`, `frontend/demo/demo.css`, `frontend/vite.demo.config.ts`, and `frontend/tsconfig.demo.json`. Modify `frontend/package.json` and `.gitignore` for the demo command and generated directories. Reuse `frontend/src/components/TimeSeriesChart.tsx` and its needed local styles; do not import `App.tsx`.

**Interfaces:** `CompareView()` consumes `./generated/comparison.json`. `npm --prefix frontend run demo:build` generates sample data, type-checks the demo, and builds `frontend/dist-demo`. Set Vite `root` to `frontend/demo`, `base: './'`, and `publicDir: false`. Normal `npm run build` must work without demo JSON.

- [ ] **Define the smoke checks:** Default view plots Momentum and buy-and-hold at 10 bps. Selecting 25 bps changes the plotted line and strategy end value. Selecting Breakout updates the chart and headline metrics. Fail on `/api/`, external asset requests, or uncaught errors. Check 1440 × 900, 375px touch, and 320px, including visible keyboard focus. Confirm these checks fail before the entry exists.
- [ ] **Implement:** Show one purpose line, data label, chart and two headline metrics (net return and max drawdown). Place cost controls beside the chart on desktop and below it on mobile; use buttons for strategy rows. Show the passive-cost caveat and method below the results. Keep assets local and styling consistent with `DESIGN.md`.
- [ ] **Verify:** Run `npm --prefix frontend run demo:build`; serve the output with `python -m http.server --bind 127.0.0.1 --directory frontend/dist-demo 8791`. Run the checks above with external requests blocked and inspect both desktop and phone captures. Verify the served folder contains only static demo assets and no private files. Run the normal lint and build separately. Stop only the preview server this task started.

## Milestone B: Intraday Seasonality Map

### Task 3: Calculate map statistics from real-format bars offline

**Files:** Create `intraday_seasonality.py`, `intraday_selfcheck.py`. Generate `frontend/demo/generated/seasonality.json` only from the synthetic generator.

**Interfaces:** `seasonality_from_csv(text: str) -> dict` returns `timezone: "America/New_York"`, `bar_minutes: 30`, `min_sessions: 10`, `excluded_incomplete_sessions`, `slots` (13 `HH:MM` starts), and `cells` (65 weekday-major rows with `weekday` 0–4, `slot`, `n`, `median_bps`, `median_abs_bps`, `q1_bps`, `q3_bps`). Report statistics to two decimals or `null` when sparse. `build_seasonality_demo() -> dict` adds `source: "Simulated prices"`. `python intraday_seasonality.py --demo-output PATH` writes that fixture only; it must not accept a private input CSV. The offline parsing function is reusable separately with authorized data.

- [ ] **Write checks:** Winter `14:30Z` and summer `13:30Z` map to `09:30` ET. With ten complete Mondays (five opening-slot returns of +100 and five of -100 bps), assert `n == 10`, signed median `0`, typical move `100`, quartiles `-100`/`100`. Add an incomplete day and an early close; assert both are excluded. Assert sparse cells report counts with `null` metrics. Reject duplicate normalized slots, missing offsets, and nonfinite/nonpositive prices. Fixture has 65 cells and exactly 12 observations per cell. Run `python intraday_selfcheck.py` and confirm the missing analyzer causes failure.
- [ ] **Implement:** Convert aware bar-start timestamps with `ZoneInfo("America/New_York")`; require alignment to 30 minutes in-session. Skip weekend and extended-hours bars. Count and discard sessions missing any of the 13 regular-session slots. Validate finite returns, compute medians and inclusive quartiles using `statistics`, and apply the sample floor. If time-zone data is missing, report that `tzdata` is needed; do not fall back to a fixed UTC offset. For the public source generate 12 complete synthetic weeks from `2024-01-08` with seed 42. Sample uniform moves within ±30 bps at the open and close and ±8 bps midday; label the pattern as simulated by construction.
- [ ] **Verify:** `python intraday_selfcheck.py` passes, and two runs generate byte-identical JSON with no provider or database access.

### Task 4: Add the map and verify both views

**Files:** Create `frontend/demo/IntradayMap.tsx`. Modify `frontend/demo/main.tsx`, `frontend/demo/demo.css`, and `frontend/package.json` for view navigation and the map generator in `demo:build`.

**Interfaces:** `IntradayMap()` consumes `./generated/seasonality.json`. `Compare` stays the default. `Intraday Map` is directly reachable via the `#intraday` fragment. Toggle `Median return` and `Typical move`.

- [ ] **Define browser checks:** Five weekday rows and 13 ET slot headers. Selecting Monday 09:30 by keyboard or touch shows `09:30–10:00 ET` and `12 sessions`. A sparse test fixture displays `—`, not `0 bps`, with its real count. At 375px the table scrolls within a labeled region without widening the page. Verify return to Compare and repeat the no-network checks.
- [ ] **Implement:** Use a semantic table with clickable cells, explicit signed numeric values, a zero-centered diverging scale for return and a sequential scale for typical move. Keep scales consistent within a view and provide a visible legend and persistent details panel. Validate color contrast and separation; do not rely on color alone.
- [ ] **Verify for review:** Run `python demo_selfcheck.py`, `python intraday_selfcheck.py`, `python selfcheck.py`, `python risk_selfcheck.py`, `python market_selfcheck.py`, plus `npm --prefix frontend run lint`, `npm --prefix frontend run build`, and `npm --prefix frontend run demo:build`. Repeat the static browser checks and inspect local captures. Confirm the original SQLite and staged-entry fingerprints are unchanged. Show the local preview for review before any publishing decision.
