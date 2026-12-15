# Trading Sim handoff

**Resume here:** The five strategies are wired into the API and dashboard. The three Python self-checks, frontend build, and offline Chromium test passed. Chromium exercised the four daily-close backtests with sample CSV, the Twelve Data path with a fixture, and Market Making with seeded fills and a no-fill case. No page-level horizontal overflow at 1440, 390, or 320px. The disposable History stayed empty; the lint run had four existing warnings and no errors.

**Local restart verified (2026-12-08):** The dashboard is running on `http://127.0.0.1:8765`. The served build matches disk and passed the offline Chromium checks again using a disposable database. The running `/api/analyze` returned HTTP 200 with 11 equity points for 10 synthetic Market Making events. The four CSV strategies and the Graham cash-only fixture also passed against the running server. The smoke tests did not call live providers or save runs. The live database passed a read-only SQLite integrity check.

## Original implementation scope

1. Re-read `trading_sim.py:219` (`analyze`), `strategies.py`, `risk_metrics.py`, `selfcheck.py`, and `frontend/src/App.tsx:20`. Preserve independent edits in the current checkout, especially the mobile workspace menu and Twelve Data / Paste CSV selector. There is no committed Git `HEAD`; do not make a baseline commit or reset/stage files to get one.
2. Add **Momentum Trading, Trend Following, Mean Reversion, and Breakout Trading** as single-symbol daily-close backtests. Suggested rules: trailing return, moving-average trend filter, deviation from a rolling mean, and breakout above a prior closing range, respectively. Share long/cash execution, trade on the next available close after a signal, account for costs, and validate parameters and warmup length. Reuse the validated `date,close` CSV and Twelve Data paths.
3. Add **Market Making** as a separate, clearly labeled **synthetic simulation, not a historical backtest**. Daily closes cannot establish bid/ask fills. Use seeded synthetic quote and trade events, an explicit fill rule, bounded inventory, fees, and mark-to-mid equity. Report fills and inventory; document what the model omits (e.g. queue position). It should run without a key, CSV, or network.
4. Register all five in `/api/analyze` and the workspace navigation and forms. Reuse the existing equity, metrics, and trade views. Keep `/api/run` and saved-run History SMA-only; no schema migration. An omitted benchmark can default to `SPY` and trigger a provider request; pass a blank benchmark for offline tests unless supplying benchmark CSV.
5. Add deterministic assertions for signal warmup, next-session fills, fees, validation, and API routing. Check reproducibility, fill accounting, and inventory caps for market making. Run `python selfcheck.py`, `python risk_selfcheck.py`, and `python market_selfcheck.py`; run `npm run lint` and `npm run build` in `frontend/`. Smoke-test the new forms and results on desktop and phone using sample CSV and the synthetic simulator. Use a temporary database for HTTP/browser tests.

## Boundaries

Treat `trading_sim.sqlite3` as user data. Leave the original file, existing saved runs, and Git index untouched. Keep the server on `127.0.0.1`. Local implementation only: no live market-data requests during verification, staging, commits, publication, or deployment without separate approval.

## Parked: Pairs showcase and design

The approved Pairs plan is `C:\Users\rajes\.claude\plans\yeah-just-tell-me-misty-riddle.md`. The labeled synthetic fixture, chart-first view, regression checks, and captures were implemented and tested **only** in `C:\Users\rajes\AppData\Local\Temp\northstar-pairs.JliXVn`. The guarded copy-back stopped before writing source or build files to this checkout because the working sources changed independently. Do not copy the scratch tree over the current app.

If the Pairs work resumes, start with the scratch `progress.md` and reconcile against the then-current sources. Latest desktop and phone captures are `captures/pairs-1440.png` and `captures/pairs-375.png`; the latest clip is `captures/merged/pairs-showcase.mp4`, all relative to that scratch directory. `DESIGN.md` was read but not edited, and no design review was delivered.
