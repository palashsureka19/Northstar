# Northstar Template — Data and Verification Implementation Plan

> **For agentic workers:** Follow the test-first and scoped review steps from `superpowers:subagent-driven-development` or `superpowers:executing-plans`. Use the scratch-copy and no-commit workflow below instead of Git-based setup. This is the data/integration chat's plan; start when the user gives this lane its kickoff.

**Goal:** Deliver the local SMA/API and intraday calculations behind the revamp, preserve existing workflows and saves, and verify that both lanes work together.

**Architecture:** Extend the existing loopback Python Handler and keep SQLite's snapshot storage. Compute financial results in Python and give the UI one explicit contract. Verify the combined build with the real Handler, disposable DB and deterministic provider fixtures.

**Tech Stack:** Standard-library Python HTTP, CSV, datetime, statistics, `unittest`, SQLite; existing Vite/Chromium build for final checks. No new runtime dependency.

**Spec:** [`new_template.html`](../../../new_template.html) for visible outputs, [`AGENTS.md`](../../../AGENTS.md) and [historical `STRATEGY_HANDOFF.md`](../../archive/handoffs/STRATEGY_HANDOFF.md) for constraints, and the companion [UI plan](2026-12-09-northstar-ui.md). These two plans replace `2026-12-09-northstar-template.md` for execution. This is the local app, not the separate public demo or parked Pairs showcase.

## Global Constraints

- Keep the server bound to `127.0.0.1`. Store `TWELVEDATA_API_KEY` in ignored `.env`; never commit keys, private CSV files, or SQLite data. Do not expose the server to a network without authentication and request protections.
- Treat `trading_sim.sqlite3` as user data. Leave the original file, existing saved runs, and Git index untouched. No live market-data requests during verification, staging, commits, publication, or deployment without separate approval.
- No schema migration or backfilling old snapshots. Only successful explicit SMA runs save. Analysis, grid cells, replay, and intraday imports do not create extra rows. Don't write raw CSV text into snapshot metadata.
- Don't touch the running server at 8765 or its served `frontend/dist/`. Fixture servers bind to `127.0.0.1:0` only. Never inspect or copy credentials or user data for tests. Activating the new build and backend together is a separate action.

## Review Focus

1. Invalid numerics and explicitly empty CSVs must not fall back to a provider or persist a run (D1, D2).
2. Both sides of costs count in realized returns; equity rounding must not erase a tiny win (D1).
3. Distinct references must not imply comparable dates or beta from mismatched intervals (D2).
4. Grids and replay must not hide fetches/recomputes/writes, even for large or old snapshots (D3).
5. Intraday gaps, duplicate times, and offset changes must not create spurious intervals or fake zeroes (D4).

## Start both chats in parallel

1. Verify the Trading Sim repo root. Read `AGENTS.md`, `trading_sim.py`, `risk_metrics.py`, and the Python self-checks. Use the existing graph where available. Start D1–D4 without waiting for UI.
2. Use `%TEMP%/Northstar-2026-12-09/data/src` for the working copy and its sibling `preimage/` for original bytes/SHA-256 hashes. Mark new targets absent. Copy the current working sources, not an older scratch build. There is no committed HEAD: don't create a worktree/baseline commit. Allowlist source, docs and build manifests; exclude Git metadata, `.env`, credentials, private CSVs, real SQLite files/sidecars and generated builds. Keep `progress.md` under `data/`; resume rather than overwrite an existing run.
3. Optional starters, **not completed work**: `sma_selfcheck.py` and `tests/northstar_fixture.py` in `%TEMP%/northstar-template.HGCZxC`. Review before copying and rerun on the current baseline. SMA assertions previously went RED; a combined feature pass has not been verified. Nothing requires that old scratch directory to exist.

### Ownership and agents

| Owner | Files / responsibility |
| --- | --- |
| Data coordinator | `trading_sim.py`, `selfcheck.py`, `risk_metrics.py` only if needed; route wiring, review and final integration. One editor of `trading_sim.py`. |
| Data worker 1 | New `sma_selfcheck.py`: engine, validation, grid and snapshot checks. |
| Data worker 2 | New `intraday_map.py` and `intraday_map_selfcheck.py`: analyzer and tests. Coordinator wires the route. |
| Data worker 3 | `tests/northstar_fixture.py`: isolated test server and data; or a read-only accounting/compatibility review. |
| UI chat only | `frontend/src/` and `tests/northstar_browser.cjs`. Don't author UI changes while that lane owns them. |

Use up to **3 subagents concurrently**, on disjoint paths, with no nested delegation. Give each their task, exact contract, assertions and file allowlist. If a wire change becomes necessary, record it and synchronize the contract before changing either consumer. Continue independent work without waiting for the other chat.

## Shared API contracts

These are the planned interfaces, not claims about today's server. Existing fields stay unless noted. Validation errors below use HTTP 400 JSON `{ "error": "..." }`.

### SMA runs and history

| Endpoint | Contract |
| --- | --- |
| `POST /api/run` | Object with `ticker`, `start`, `end`, `fast`, `slow`, `fee`, `slippage`; omit `kind` or set `"sma"`. `capital` defaults to 10000; `include_grid` is a JSON boolean, default false. `fee` and `slippage` are per-side bps. Numeric strings from forms are allowed for scalar inputs, but not booleans, blanks, NaN/Infinity, or fractional windows. Require `1 <= fast < slow < usable close count`, costs each `0..1000`, capital `1..1e9`, `start < end <= today`. Keep ticker/date conventions. |
| Source inputs | If present, `csv` and `benchmark_csv` must each be nonblank valid daily `date,close` text; omit inactive keys. Never fall back to a provider on invalid/empty CSV. Clip rows to the inclusive requested dates. With `benchmark_ticker` omitted, CSV primary defaults to no reference; provider primary defaults to SPY. An explicit empty ticker opts out. A valid `benchmark_csv` takes precedence, including when its symbol matches primary. Same ticker without a separate CSV reuses primary. An explicit distinct ticker without benchmark CSV selects the provider; the UI only offers that in provider mode. |
| Success snapshot | Existing `ticker`, `fast`, `slow`, `from`, `to`, `source`, `result` plus `parameters: {start,end,capital,fee,slippage,benchmark_ticker,benchmark_source}`. `parameters.start/end` are requested; `from/to` are observed closes. Existing `source`: `CSV import` or `Twelve Data adjusted daily close`. `benchmark_source` is `"csv"`, `"twelve_data"`, `"primary"`, or null; ticker is normalized uppercase or null. Unnamed reference CSV displays as `Benchmark (CSV)`; named as `<TICKER> (CSV)`. |
| `GET /api/runs` | Keep newest-first summaries (`id`, `created`, `ticker`, `source`, `metrics`), limited to 12. UI filters don't change storage. |
| `GET /api/runs/{id}` | Return stored snapshot as-is; unknown ID is 404. No recomputation, provider calls, writes, or adding fields. Legacy fields may be absent. |

`result` retains `metrics`, `risk_metrics`, `equity`, `price_series`, `trades`, `benchmark`, and `comparisons`. Add:

- `metrics.exposure`: fraction of between-close intervals held (holding immediately after the first close of each interval); no intraday inference. `metrics.trades` still counts fills. Preserve numeric `metrics.sharpe` for old readers; `risk_metrics.sharpe` is nullable and authoritative for report/grid.
- `round_trips`: array (empty if nothing closed) of `entry_date`, `exit_date` (ISO dates), `entry_price`, `exit_price`, `shares`, `costs` (combined costs in dollars), `net_pnl` (dollars), `net_return` (decimal), `holding_days` (calendar), `mae`, `mfe` (decimal close-only excursion from entry through exit, before costs). Do not round before classifying trades. Open holdings are unrealized.
- `comparisons`: primary buy-and-hold even with no reference (full span, one curve). Reused same-ticker reference also yields one curve. Distinct reference yields primary and reference on shared close dates, rebased to the same capital, with at least two shared closes. Keep the existing minimum of four usable reference closes for distinct sources. For beta/Treynor use only intervals with identical consecutive endpoints from the original series, not from stripped/re-paired shared dates.
- `sensitivity` (optional): `{fast:[10,15,20,30,50],slow:[40,50,100,150,200],cells:[{fast,slow,total_return,sharpe}]}`. Returns are decimals; undefined Sharpe is null. Only for `include_grid: true`, at most 5,000 closes, and at least one pair with `fast < slow < len(prices)`. Use the same prices/capital/costs as the parent run and the same risk Sharpe. No extra provider call or save.

`POST /api/analyze` keeps its existing kinds and shape. For `monte_carlo`, `markov_regimes` and `graham_strategy`, a single CSV without a reference defaults to offline primary buy-and-hold. Preserve explicit benchmark options, non-CSV defaults, and daily strategies' benchmark opt-out. Don't change research models to match mock template metrics.

### Intraday seasonality

**Why CSV first:** Daily closes can't reveal time-of-day seasonality. Timestamped intraday closes are sufficient for a descriptive map without OHLCV, providers, timezone lookup or persistence.

```json
{
  "kind": "intraday_seasonality",
  "interval_minutes": 15,
  "csv": "timestamp,close\n2024-01-08T09:15:00+05:30,100\n2024-01-08T09:30:00+05:30,101"
}
```

Send to `POST /api/analyze`. `interval_minutes` is a required JSON integer `15`, `30` or `60` (UI default 15). Require `timestamp,close` and finite positive closes. Accept ISO `YYYY-MM-DDTHH:MM` or `YYYY-MM-DDTHH:MM:00` followed by `Z` or `±HH:MM`, interpreted as bar end. Use one instrument and one market clock as supplied; offsets can vary by date. Don't infer an exchange timezone, convert to browser time or add missing bars. Cap the decoded CSV field at 2 MiB UTF-8 and 20,000 nonblank data rows.

Sort by UTC instant; reject duplicate instants. Count `current_close / preceding_close - 1` only for adjacent bars on the same supplied local date and offset, exactly the chosen interval apart. Skip overnight, gap and offset-crossing pairs. Bucket by ending bar's local weekday (`0=Mon`, `6=Sun`) and clock minute `HH:MM`; arithmetic mean of simple returns. Reject malformed/nonfinite data and files with no eligible pair; keep valid but sparse data. No provider or key reads and no DB writes.

```ts
type IntradayResponse = {
  kind: 'intraday_seasonality'
  source: 'Intraday CSV import'
  result: {
    interval_minutes: 15 | 30 | 60
    min_count: 3
    bar_count: number          // all validated closes
    observation_count: number  // eligible adjacent intervals
    from: string               // earliest supplied local YYYY-MM-DD
    to: string                 // latest supplied local YYYY-MM-DD
    slots: string[]            // observed ending times, sorted ascending
    cells: { weekday: number; time: string; count: number; mean_return: number | null }[]
  }
}
```

Return observed cells in weekday/time order. `mean_return` is null if `count < 3`; no entry means zero observations, not 0% return. A real zero mean is `0`. Fixture: Jan 8/15/22, 2024 at `09:15`→`09:30` with `+05:30`, each starting at 100 and ending at 101/99/101. Monday 09:30 has count 3 and mean approximately `0.003333333333333333`. Jan 23 with one eligible interval gives a Tuesday count 1 and null mean.

## Implementation and verification tasks

### D1 — Validate and account for SMA executions

**Files:** `trading_sim.py`, new `sma_selfcheck.py`. **Produces:** `backtest(prices, fast, slow, fee_bps, slip_bps, benchmark=None, *, capital=10000) -> dict`, `buy_hold(prices, label, *, capital=10000) -> dict`, and the additive SMA metrics above.

- [ ] Write `SmaEngineTests`: `[10,12,9,7,8]` on Jan 1–5, 2000, windows `1/2`, capital `20000`, fee/slip `40/60`. BUY Jan 3 at 9, SELL Jan 4 at 7; `shares=20000/(9*1.01)`, `proceeds=shares*7*.99`, `costs=shares*(9+7)*.01`, `net_pnl=proceeds-20000`, `net_return=proceeds/20000-1`, `holding_days=1`, `mae=7/9-1`, `mfe=0`, `exposure=1/4`. `[10,12,13,16]` has one fill, no trip, null win rate and exposure `1/3`. With `[10,12,9,9.001,8]`, capital `1` and zero costs, rounded ending equity can be `1.00` while the actual trade is a win. Assert rejection of nonfinite costs, boolean/fractional windows, and out-of-range/boolean capital.
- [ ] Run `python -B sma_selfcheck.py SmaEngineTests`. Expected RED: missing capital/round trips or rejected-parameter assertion fails.
- [ ] Use prior completed SMA windows and execute at the next observed close. Track full entry cash debit (not pre-fee notional), exit proceeds and observed high/low closes during the position. Pass exact realized returns to `summarize_risk` with `match_sessions=True`. Keep existing price/equity/fill shapes and rebase buy-and-hold to selected capital.
- [ ] Run `python -B sma_selfcheck.py SmaEngineTests` again. Expected GREEN for accounting, exposure, open positions, precision and validation.

### D2 — Wire requests and keep offline paths offline

**Files:** `trading_sim.py`, `sma_selfcheck.py`, `selfcheck.py`. **Consumes:** D1 engines. **Produces:** request validation, benchmark selection, and `parameters` metadata.

- [ ] Write `SmaHttpTests` against the actual Handler and a temp DB. `test_primary_csv_saves_one_snapshot`: D1 fixture yields requested metadata, null reference and primary buy-and-hold ending at 16000; detail equals sent response. `test_invalid_inputs_are_rejected_before_fetch_or_save`: blank/null/bad CSV, bad benchmark CSV/ticker, fractional/boolean windows, nonfinite/out-of-bounds costs and string `include_grid` yield 400, zero provider calls and zero saves. `test_benchmarks`: same-ticker reuse, CSV priority, default provider SPY, and shared-date normalization. With every-other-date reference closes, beta/Treynor are null. For CSV `monte_carlo`, `markov_regimes`, `graham_strategy`, assert one comparison/no provider/no save and two comparisons with an explicit fixture reference.
- [ ] Run `python -B sma_selfcheck.py SmaHttpTests`. Expected RED for lookup, metadata, or validation failures.
- [ ] Validate scalar types, CSVs and dates before avoidable provider calls; reject too-short imported ranges before benchmark lookup. Adapt the existing price and comparison helpers; don't create a second loader stack. Use a primary curve without an external reference, preserve non-CSV defaults, and save only on successful calculation/serialization. Keep existing Monte Carlo/Markov two-comparison assertions by opting into SPY via a test stub; don't replace them with only single-comparison checks.
- [ ] Run `python -B sma_selfcheck.py` and `python -B selfcheck.py`. D1/D2 pass; distinguish any pending D3 assertions by name.

### D3 — Verify optional sensitivity and immutable replay

**Files:** `trading_sim.py`, `sma_selfcheck.py`. **Produces:** `result.sensitivity` and legacy verification.

- [ ] Add grid/replay checks: 221 closes with main 20/50 yield 23 cells and matching 20/50 `total_return`/`risk_metrics.sharpe`; flat 41 closes yield four slow-40 cells with null Sharpe; 5,001 closes or absent/false grid flag omit the field. No extra fetches and one save per explicit success. Seed a minimal old snapshot with an unknown field; replay must be field-for-field unchanged, with no new metadata, trips or grid. Unknown ID is 404. Run `python -B sma_selfcheck.py SmaHttpTests`; expect RED for missing grid (legacy replay may already pass).
- [ ] Generate feasible cells from the already-loaded prices via the same engine. Serialize only each cell's metrics. Keep the existing schema and reader; save the full run once.
- [ ] Run `python -B sma_selfcheck.py`. Expected GREEN for all SMA assertions.

### D4 — Implement and test the intraday analyzer

**Files:** New `intraday_map.py`, `intraday_map_selfcheck.py`; coordinator dispatches in `trading_sim.py` before daily ticker/date processing. **Produces:** `intraday_map.seasonality_from_csv(csv_text: str, interval_minutes: int) -> dict` returning the `result` above; API adds `kind` and `source`.

- [ ] Test Monday/Tuesday fixture, true 0% from three eligible zero-return intervals in one cell, negative mean, unsorted rows, missing intervals, overnight pairs, and offset changes. Duplicate UTC instants (even with different offsets), bad header, naive/sub-minute timestamps, nonpositive/nonfinite closes, no eligible pair, either size cap and interval `"15"`/`true`/`5` must fail. Test actual HTTP without ticker/dates; for valid and invalid requests, no provider/key reads or saved-row changes.
- [ ] Run `python -B intraday_map_selfcheck.py`; expect RED for missing analyzer or route.
- [ ] Implement strict parsing, sorted interval aggregation, and early dispatch. Reject out-of-range arithmetic instead of emitting nonfinite JSON. Use standard library only; no timezone database, resampling or persistence.
- [ ] Run `python -B intraday_map_selfcheck.py`. Expected GREEN for analyzer and HTTP cases.

### D5 — Verify both lanes together and hand back source

**Files:** `tests/northstar_fixture.py` (data-owned), `tests/northstar_browser.cjs` (UI-owned), scratch ledgers and captures.

1. Implement `python -B tests/northstar_fixture.py <scratch-source-root> <new-temp-db-dir> [--legacy]` using the real Handler and matching `frontend/dist`. With `--legacy`, seed one `LEGACY` CSV snapshot using the D1 closes and original fields only (including fills and price series, without `parameters`, `round_trips`, `sensitivity` or `metrics.exposure`). Otherwise start empty. Use a fresh temporary DB outside the source tree, listen on `127.0.0.1:0`, print just the port on stdout, and clean up only owned processes/files. Stub deterministic AAPL/MSFT/SPY prices and Yahoo results; fix Market Watch's IST clock and reject unexpected provider accesses. The runner launches the fixture, rejects port 8765, and blocks other origins.
2. Verify the Python lane and write `%TEMP%/Northstar-2026-12-09/data/handoff.md` with reviewed file list, scratch location, preimages and test results. Look for `%TEMP%/Northstar-2026-12-09/ui/handoff.md`. If UI is not ready, report “data lane verified; integration pending” and the exact resume point. Don't wait idly or claim a combined pass.
3. As the **only integrator**, once both handoffs exist, reconcile both diffs into a fresh copy of the current working sources in `%TEMP%/Northstar-2026-12-09/integration/`. Compare original bytes and absent targets. For drift, reconcile against the preimages in scratch so unrelated edits survive. Don't copy a conflicted or partially integrated UI/API. Review both diffs for contract fit, accounting, stale requests and offline/no-save behavior.
4. Verify from the integrated scratch root. Expect exit 0, no new lint warnings, no accidental persistence/provider traffic, and no page errors:

   ```text
   python -B selfcheck.py
   python -B risk_selfcheck.py
   python -B market_selfcheck.py
   python -B sma_selfcheck.py
   python -B intraday_map_selfcheck.py
   npm --prefix frontend run lint
   npm --prefix frontend run build
   node tests/northstar_browser.cjs
   ```

   Use the real Handler for browser success paths, not mock API responses. Exercise all 15 workspaces: both-source SMA, old/new History, grid Apply, ledger export, no-trade/no-fill strategies, Yahoo fixture, TradingView fallback, and positive/negative/sparse intraday with invalid-input recovery. Use injected delays/failures only for negative browser cases. Inspect 1440/768/390/320px captures for fidelity and overflow. Record commands/results; a skipped check isn't a pass.
5. With the user kickoff authorizing local copy-back, apply only the reviewed source/test changes after a clean combined check. Before overwriting, read/compare against reconciled preimages again, retain scratch backups and verify copied bytes. Do not copy the DB, keys, dependencies, captures or `frontend/dist/`. The running Python process would be out of sync with a new build: leave it and served assets unchanged. Report the tested scratch build and local source state separately from any later activation.
