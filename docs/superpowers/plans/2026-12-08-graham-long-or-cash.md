# Graham Long-or-Cash Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove naked shorts from the Graham paper strategy without changing trades on its long side.

**Architecture:** Keep `graham_strategy` and `/api/analyze` unchanged at their boundaries. Replace short targets with flat targets and align the dashboard's discount description with the existing long rules.

**Tech Stack:** Python, React, Vite, deterministic `selfcheck.py`.

**Spec:** `docs/superpowers/specs/2026-12-08-graham-long-or-cash-design.md`

## Global Constraints

Keep costs, valuation, and the API shape unchanged. Do not floor returns or imply that long positions cannot lose money. Use the existing loopback dashboard and offline CSV fixtures. Do not change saved runs or provider configuration.

## Review Focus

- A $120 to $360 overvalued rally stays at $10,000 with no trades.
- Price at the valuation exits a long at the next close.
- Price at exactly the buy discount does not enter; a later price below it can enter.
- The benchmark still produces risk metrics when the strategy has nonzero returns.
- Commissions and slippage still reduce round-trip long proceeds.

### Task 1: Use long-or-cash targets

**Files:** `selfcheck.py`, `strategies.py`, `frontend/src/App.tsx`, `PLAN.md`, and the restart handoff.

**Interfaces:** Preserve `graham_strategy(prices, estimated_value, threshold_percent=10, fee_bps=5, slippage_bps=5, benchmark=None) -> dict` and its API response structure.

- [x] Update the Graham assertions: the overvalued rally has `ending_value == 10000`, `trades == []`, and `next_signal == "FLAT"`; the mixed path has signals `LONG`, `FLAT`, `LONG` on Jan 2, 5, and 10. Check the long exit with fees and an active benchmarked case.
- [x] Run `python selfcheck.py`; expect the rally assertion to fail on the short-cap code.
- [x] Remove negative targets and short execution. Keep prior-close signals, next-close fills, and existing costs. Describe buy discount and exit-to-cash in UI and docs.
- [x] Run `python selfcheck.py` and `npm run build` in `frontend`. Restart the verified loopback process if needed and check the offline rally and long cases through `/api/analyze`. Exercise the form with synthetic CSV on desktop and mobile.
