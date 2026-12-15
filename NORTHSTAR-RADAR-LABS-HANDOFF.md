# Northstar next release — handoff (2026-12-15)

Read `AGENTS.md`, this file, then `PLAN.md`. Work from the repo root. Do not deploy, publish, or post anything. Do not commit unless asked. Treat `trading_sim.sqlite3` as user data. Keep the server on 127.0.0.1. No live provider calls during verification.

## What shipped (all in the working tree, uncommitted)

1. **Northstar Radar** (dashboard card, first thing after the overview)
   - `radar.py` (existing engine, untouched): 3-month momentum from prior month-end closes, top two equal weight, next-session fill, per-side costs, equal-weight basket on identical dates/costs.
   - `radar_snapshot.py` + `radar_snapshot_selfcheck.py` + `frontend/public/radar.json`: deterministic **synthetic demo** snapshot (explicit DEMO DATA label); optional local CSV refresh validated through `rotate()`, rejected when missing/stale/invalid, atomic last-good write. Local CSV output into `frontend/public` is refused.
   - `frontend/src/components/Radar.tsx` + `radar.css`, mounted in `ResearchDashboard.tsx` between overview and featured workspaces. Static `/radar.json` fetch only (no API call), validated shape, demo/published + stale labels, net-return chart with cost-inclusive start, net returns + spread cards, replay slider with rank table (mobile-friendly, sticky headers), entered/exited/holdings, "What changed?" facts that focus the relevant region.
2. **Strategy Lab** (inside the SMA report, under the chart deck)
   - Backend `strategy_lab` kind in `trading_sim.py`: 85-cell fast×slow sweep (5–40 × 20–100, fast<slow), 100-close common warm-up, excess vs buy-and-hold on identical dates, chronological 70/30 train/holdout with selection on training only, plus a 5→25 bps slippage stress pair per period. Frozen `price_series` from the current run; no provider, no save. `backtest()` gained an additive `evaluation_start` kwarg (scoped early-return result; existing callers unchanged).
   - `frontend/src/components/StrategyLab.tsx` + `strategy-lab.css` + `SmaReport.tsx` mount (keyed by run to reset state). Train/holdout toggle, skip-bps comparison table, equity chart with hold and stress lines.
3. **3D surface + 2D heatmap** — `ResearchSurface.tsx` + `research-surface.css` (shared, SVG projected mesh, camera drag, reset, hover/click select, zero plane, zero-P&L contour, keyboard-accessible sticky heatmap; mobile and no-WebGL default to 2D).
4. **Options Lab** — `options_model.price_option(..., premium_paid=None)` adds `surface` (21×11 modeled P&L grid, expiry = intrinsic, premium default = model price; bool/non-finite/negative premium rejected). `trading_sim.analyze` rejects boolean option inputs and passes premium. App.tsx: optional "Premium paid" field and a "Modeled P&L · long call" panel with assumptions + surfheatmap. Labeled modeled, not market IV.
5. **Volatility targeting (phase 4, partially verified)** — `strategies.daily_close_strategy` gained `vol_target_percent`/`vol_lookback` (default 20): each entry scales to `min(1, target / lagged annualized realized vol)` computed from closes strictly before the fill, exposure capped at 100%, no intra-hold rebalance; exposure history returned; both cost sides charged. `analyze` validates and adds `vol_target.comparison` (unscaled run). UI: "Volatility target" field on the four daily strategies and `VolTargetCard` (scaled vs unscaled table + exposure chart). Smoke check: trend-following 300 closes, −58.9% → −38.4%, max exposure 0.62.

## Verified evidence

- `python -B selfcheck.py`, `risk_selfcheck.py`, `market_selfcheck.py`, `sma_selfcheck.py` (22), `intraday_map_selfcheck.py` (22), `radar_selfcheck.py` (5), `radar_snapshot_selfcheck.py` (4), `lab_selfcheck.py` (3), `options_lab_selfcheck.py` (3), `tests/vercel_selfcheck.py` (6) — all pass.
- `npm --prefix frontend run build` passes; `npm run lint` has only the two pre-existing button/badge refresh warnings.
- `node tests/northstar_browser.cjs` (full, real Handler, fixture data): 16/16 PASS — log `artifacts/browser-full.log`. **Caveat: this run finished before the vol-target UI edits**; rerun on the current build.
- Captures (inspect before handoff): `artifacts/research-dashboard-1440.png` / `-390.png` (Radar), `artifacts/strategy-3d.png` + `strategy-phone.png`, `artifacts/options-3d.png` + options heatmap/phone. Radar overlap issue (chart card height) was fixed and re-verified visually.
- New browser cases: `strategy_lab`, `options_surface` (real API); `dashboard_home` now exercises the Radar replay slider against `dist/radar.json`.
- Untracked `docs/images/northstar-sma.png` appeared; not created by this work — leave or verify.

## Remaining work, in order

1. **Vol targeting checks (required)**: add a small `vol_target_selfcheck.py` — lagged window excludes the fill close (construct a huge move on the fill day), cap at 100%, zero-vol → weight 1, costs only on the invested portion, API rejects boolean/NaN/out-of-range target, `comparison` present only when switched on. Then a browser case: run Trend Following with sample CSV, set Volatility target 15, assert table rows + exposure chart render, no page errors, 390px layout.
2. **Rerun everything** on the final build: all Python checks above, `npm run lint`, `npm run build`, `node tests/northstar_browser.cjs`, plus `npm --prefix frontend run build -- --mode vercel` and `node tests/northstar_browser.cjs --hosted`.
3. **Docs (required by the brief)**: add to `README.md` and `PLAN.md`: Radar basis (price-only index simulation), demo snapshot provenance, monthly refresh via `python radar_snapshot.py` (demo) or `--csv` to a non-public path then reviewed copy-in; **hosting blocker**: the Vercel Hobby static deployment has no market-close schedule or shared durable storage, so the snapshot is refreshed locally and shipped with the build; no paid dependency added. Add Strategy Lab, modeled options P&L, and vol-target limitations (entry-time scaling only, no intra-hold rebalance, not a risk guarantee). Optionally a line in `workspace-limits.ts` for daily strategies (vol target) — dashboard entry already updated.
4. **Sector names**: WebSearch returned 502 and Nifty Indices timed out, so the six Nifty sector names in `radar_snapshot.py` are commonly used names on synthetic data — verify against official docs when reachable. Never relabel the demo as live.
5. Final report: what shipped, what was verified, blockers. One Radar screenshot and one strongest 3D view are already in `artifacts/`.

## Constraints and budget

- Max 5 subagents total for the task; **3 used** (snapshot data, Radar UI, surface chart). Handoffs already integrated. No nested delegation. Remaining work is lead-sized; no new agents needed.
- No look-ahead: fills stay at the next observed close; Lab selection uses training rows only; vol target uses pre-fill closes.
- Do not touch the running server at 8765 or the user database; fixtures use `127.0.0.1:0`.
