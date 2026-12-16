# Daily provider migration — API proposal before implementation

Backend lane: `codex/daily-yfinance`, `.worktrees/daily-yfinance`.
Baseline preservation commit: `9471540`. No frontend edits, merges, pushes or deployments.

## Proposed additive contract

Affected endpoints: `POST /api/run`, daily-history branches of `POST /api/analyze`, and new SMA snapshot metadata returned by history. Intraday, manual options, live/source-link watch, and user-triggered fundamentals retain their existing paths. Existing saved snapshots are returned as stored, without backfilling metadata or recomputing results.

Requests optionally accept `market: "india" | "us"`; `"IN" | "US"` aliases are accepted for the existing frontend lane. Omission preserves legacy US symbol/default-benchmark interpretation. Optional `currency` must match the market; prices are never converted. Explicit India uses NSE symbols (`RELIANCE`, `TCS`, etc.) and `NIFTY50` as the default benchmark where the old API defaulted to SPY. Explicit US does not reinterpret `.NS` or Indian-index aliases.

Response fields are top-level, alongside unchanged `ticker`, `symbols`, `source`, `result` and `parameters`:

| Field | Type / meaning |
| --- | --- |
| `market` | `"IN"` or `"US"`, matching the existing frontend proposal |
| `currency` | Verified currency (`"INR"` / `"USD"`); mismatched provider data is rejected |
| `provider` | Actual provider: `"yfinance"` or `"twelve_data"` (`"csv"` for explicitly identified imported data) |
| `source` | Existing human-readable field, reflecting the actual provider; CSV keeps `"CSV import"` |
| `fallback` | Boolean: actual provider is Twelve Data after Yahoo failed locally; no inferred fresh/primary status |
| `as_of` | Last validated common daily session, ISO date |
| `stale` | Boolean: compatible last-good cached batch served after providers failed |
| `fetched_at` | UTC ISO timestamp of the successful provider fetch |
| `stale_since` | UTC ISO cache-expiry timestamp, only when stale |
| `price_basis` | Actual close basis; no dividend cash flows are added to adjusted prices |
| `price_basis_by_symbol` | Per-symbol basis where an index and adjusted equity/ETF differ |
| `provider_symbols` | Requested ticker → actual provider symbol, for auditability |

`parameters.benchmark_source` retains `csv`, `primary`, `twelve_data`, and null; new Yahoo-backed references use `yfinance`. New metadata is stored with new SMA snapshots. Legacy snapshots and their legacy source strings are not rewritten.

Illustrative shape, not a live quote or measured result:

```json
{
  "ticker": "RELIANCE",
  "source": "Yahoo Finance adjusted daily close",
  "market": "IN",
  "currency": "INR",
  "provider": "yfinance",
  "fallback": false,
  "as_of": "2024-03-28",
  "stale": false,
  "fetched_at": "2026-12-16T12:00:00+00:00",
  "price_basis": "split_and_dividend_adjusted_close",
  "provider_symbols": {"RELIANCE": "RELIANCE.NS"},
  "result": {"metrics": {}, "equity": []},
  "parameters": {"benchmark_source": null, "benchmark_ticker": null}
}
```

The sample elides existing result/parameter fields for readability. CSV without an explicit market cannot establish an exchange/currency: preserve legacy fields and label its basis as imported rather than inventing provider provenance.

## Provider rules

Local/private daily history tries Yahoo, then Twelve Data on provider/network/validation failure. A multi-series request, including its provider benchmark, is one atomic batch: discard a failed provider's entire batch and rerun on the other provider. Radar stays demo; a private provider-batch helper can validate candidate sector coverage without publishing prices.

Use bounded provider calls, source/market/symbol/date/basis-aware caches, bounded last-good retention, and explicit stale timestamps. Never use demo prices as fallback. Public Vercel does not call Yahoo daily history or serve a cached Yahoo batch: public-display rights are unconfirmed. Preserve existing Twelve Data hosting restrictions and credentials handling.

## Baseline

Passed: `selfcheck.py`, `risk_selfcheck.py`, `market_selfcheck.py`, `sma_selfcheck.py` (22), `intraday_map_selfcheck.py` (22), `radar_selfcheck.py` (5), `radar_snapshot_selfcheck.py` (4), `options_lab_selfcheck.py` (3), `vol_target_selfcheck.py` (7), `tests/vercel_selfcheck.py` (6).

Existing failure: `lab_selfcheck.py` (7 pass, 1 fail), `test_preloaded_snapshot_is_reproducible`; preserved backend changes produce `cost_bps` and revised assumptions absent from committed `frontend/public/five-v1.json`. Frontend snapshot is outside backend ownership.

Implementation, actual mappings, smoke measurements, final tests and limitations will be appended after validation. Until then this is a proposal, not verified integration.
