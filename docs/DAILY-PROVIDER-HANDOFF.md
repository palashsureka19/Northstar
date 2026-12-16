# Daily provider migration — contract and verification

Backend lane: `codex/daily-yfinance`, `.worktrees/daily-yfinance`.
Baseline preservation commit: `9471540`. No frontend edits, merges, pushes or deployments.

The proposal below was committed as `f59922d` before implementation. Implementation is `e3a3eff`; the final verified behavior and smoke measurements follow the original proposal.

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

## Final implemented behavior

The optional request market is accepted on `/api/run` and these daily `/api/analyze` kinds: `monte_carlo`, `markov_regimes`, `efficient_frontier`, `pairs_trading`, `graham_strategy`, `momentum_trading`, `trend_following`, `mean_reversion`, and `breakout_trading`. There is no new HTTP endpoint. Radar has no live-provider route: `daily_prices.load([...sector names...], start, end, market="india")` is the private atomic validation helper; the existing demo/CSV snapshot generator is unchanged.

Return tokens and behavior:

- `market` is exactly `IN` or `US`; `provider` is `yfinance`, `twelve_data`, or `csv` for imported primary data. `source` retains its old CSV/Twelve Data strings; Yahoo is `Yahoo Finance adjusted daily close`.
- `price_basis` is `split_and_dividend_adjusted_close`, `price_index_close`, `per_symbol` for a mixed equity/index batch, or `as_imported` for CSV. `price_basis_by_symbol` and `provider_symbols` are always supplied for provider batches and include an explicitly requested provider benchmark.
- `session_basis` identifies `NSE calendar 5.7.2 and provider reference` or `NYSE calendar 5.7.2 and provider reference`. The pinned independent calendar prevents a common missing day in both the instrument and provider reference from passing validation.
- `fetched_at` is a successful-fetch UTC timestamp. Fresh cache lifetime is 1 hour; maximum last-good retention is 24 hours **from that successful fetch**. `stale_since` is its 1-hour expiry timestamp and appears only with `stale: true`. Fresh cache hits do not refetch either provider. `fallback` describes the acquisition of the cached/provider batch, not an invented attempt on every cache hit.
- `benchmark_data` carries separate provider metadata when primary prices were explicitly imported CSV and a remote benchmark was explicitly requested. No CSV source/currency is presented as verified provider data. Explicit CSV market/currency is marked `currency_basis: "user_declared"`; omitted context does not invent either field.

`GET /api/runs/{id}` returns the stored snapshot exactly. `GET /api/runs` keeps its original summary fields and copies only stored `market`, `currency`, `provider`, `fallback`, `as_of`, `stale`, `fetched_at`, `stale_since`, and `price_basis`, if present. No migration/backfill is performed.

Existing numeric inputs, date parameters, result shapes, calculations, cost accounting and snapshot storage are unchanged. `parameters.start/end` remain the requested inclusive window; `from/to` and `as_of` identify observed completed sessions. The actual fallback request now sends Twelve Data's end date at **23:59:59 exchange time**; date-only end timestamps omitted the last requested session in the live smoke test. Yahoo's exclusive end argument is advanced by one day. Both paths are regression-tested.

### Time and data limits

HTTP timeout is 8 seconds. Caller budget is 25 seconds per whole provider batch (50 seconds for a local two-provider chain); each provider is limited to two daemon workers. An abandoned call cannot populate the cache, and no further symbol request begins after its batch deadline. A running third-party HTTP call cannot be forcibly interrupted, but its worker count is bounded.

The memory-only cache holds at most 24 complete batches, separated by actual provider, market, currency, symbols/order, date window, price basis and calendar version. It is not written to disk and does not survive a restart. No compatible cache means a normal HTTP 400 `{"error":"Daily history unavailable; no compatible last-good batch. ..."}`. Invalid caller inputs can fail earlier with the existing 400 error shape. Invalid CSV never invokes the chain.

Daily rows must be finite, positive, unique, ordered, exchange-local, and complete against both the pinned calendar and the same-provider reference (`NIFTY50` or `SPY`). Each batch also fetches that reference if it was not already requested, so budget one extra provider-symbol credit where necessary. No ticker/date is silently removed. At most 5,000 sessions are accepted; shorten longer ranges.

Calendar boundaries are explicit: the pinned NSE implementation documents **1996–2026** coverage and does not fully represent special weekend sessions. Requests outside its year coverage fail closed; unexpected supplied session dates also fail closed rather than being dropped. Weekend-session coverage cannot be certified when both the package and feed omit an exceptional session. Update/review the calendar before 2027 or before treating exceptional-session coverage as complete. This is a known dependency limitation, not a claim of an authoritative exchange schedule.

`yfinance==1.8.0` is retained and checked at the daily adapter. `pandas-market-calendars==5.7.2` is additionally pinned and checked: the live test demonstrated that provider-reference comparison alone missed a common truncated tail. CSV/manual workflows remain available without importing either package. Daily provider workflows require the calendar even when Yahoo is unavailable and Twelve Data is used.

### Observed response metadata

A real private `run_sma` call for RELIANCE, 2024-01-02 through 2024-03-28, fast 5/slow 20, with the benchmark explicitly disabled, returned a computed 59-close result without saving a run. The following is the observed metadata subset; no quote values or result price series are committed:

```json
{
  "ticker": "RELIANCE",
  "fast": 5,
  "slow": 20,
  "from": "2024-01-02",
  "to": "2024-03-28",
  "market": "IN",
  "currency": "INR",
  "provider": "yfinance",
  "source": "Yahoo Finance adjusted daily close",
  "fallback": false,
  "stale": false,
  "fetched_at": "2026-12-16T11:48:59+00:00",
  "as_of": "2024-03-28",
  "price_basis": "split_and_dividend_adjusted_close",
  "price_basis_by_symbol": {"RELIANCE": "split_and_dividend_adjusted_close"},
  "provider_symbols": {"RELIANCE": "RELIANCE.NS"}
}
```

The final response additionally has `session_basis` as above, unchanged `result` contents and unchanged `parameters` (including benchmark nulls for this request). An equity with the default Nifty benchmark returns `price_basis: "per_symbol"` because the index is a price index, not a dividend-total-return index. The frontend should display/map these basis tokens rather than relabel old results using its dropdown.

## Live smoke, 2026-12-16

Requested historical window: **2024-01-02 through 2024-03-28, inclusive**. No prices, API keys, downloaded series or live snapshots are committed. The existing key was read in memory from the original local workspace for explicitly requested fallback smoke checks; no `.env` was copied.

| Instrument | Yahoo mapping | Coverage / outcome | Basis |
| --- | --- | --- | --- |
| Reliance | `RELIANCE.NS` | 59/59 expected NSE sessions, INR; no regular-session gaps | split/dividend-adjusted close |
| TCS | `TCS.NS` | 59/59, INR; no regular-session gaps | split/dividend-adjusted close |
| Nifty 50 | `^NSEI` | 59/59, INR | price-index close |
| Nifty Bank | `^NSEBANK` | 59/59, INR | price-index close |
| Nifty Auto | `^CNXAUTO` | 59 rows received; invalid close on **2024-02-19**, rejected | price-index close candidate |
| Nifty Financial Services | `NIFTY_FIN_SERVICE.NS` | 59 rows received; invalid close on **2024-02-19**, rejected | price-index close candidate |
| Nifty FMCG | `^CNXFMCG` | 59 rows received; invalid close on **2024-02-19**, rejected | price-index close candidate |
| Nifty IT | `^CNXIT` | 59/59, INR | price-index close |
| Nifty Pharma | `^CNXPHARMA` | 59/59, INR | price-index close |
| Apple | `AAPL` | 61/61 expected NYSE sessions, USD | split/dividend-adjusted close |

Twelve Data candidate mappings are `RELIANCE:NSE`, `TCS:NSE`, `NSEI:NSE`, `NSEBANK:NSE`, `CNXAUTO:NSE`, `CNXFINANCE:NSE`, `CNXFMCG:NSE`, `CNXIT:NSE`, and `CNXPHARMA:NSE`. `:NSE` is sent as the separate `exchange=NSE` parameter, not a Yahoo suffix. The corrected inclusive-end requests for Reliance, TCS, Nifty 50 and Bank still returned **HTTP 404** with the configured key/mappings. Other NSE fallback mappings are candidates, not confirmed provider coverage; the failed whole batch is not partially published. One repeated smoke run also reached HTTP 429, which correctly remained a provider failure.

The initial date-only US fallback query returned 60 closes, missing March 28; the independent calendar caught this. After correcting the end timestamp, a **live forced-primary-failure check for AAPL + SPY passed with 61 sessions for each**, `provider: "twelve_data"`, `fallback: true`, `as_of: "2024-03-28"`, and no Yahoo price series mixed in. The primary failure was deliberately injected to exercise the real secondary provider; the Twelve Data requests and validation were live.

**Radar remains demo.** Three Yahoo sector series failed and NSE fallback coverage is unverified/unavailable for this key/mapping. No snapshot file or frontend file was changed. Even complete price coverage would not establish redistribution rights or deploy scheduling/storage.

Opt-in reproduction (prints metadata only; consumes provider requests):

```powershell
.venv\Scripts\python.exe -B scripts/smoke_daily_prices.py --credentials-root "C:\Users\rajes\OneDrive\Desktop\Trading Sim"
```

## Final offline verification and review

All ten baseline-passing commands still pass in the pinned dependency environment; the original lab snapshot mismatch remains the sole baseline failure. `daily_prices_selfcheck.py` adds **24 passing tests** covering whole-batch/referenced fallback, invalid/incomplete data, independent holiday/session and shared-gap detection, inclusive end boundaries, early/evening session closes and DST, source-aware cache isolation/capacity, stale age limits, late-worker cache safety, public Vercel restrictions, adjustment-once behavior, key redaction, market aliases, HTTP metadata, and exact new/legacy saved-run roundtrips against temporary databases.

The existing accounting/API tests use a deterministic model-only boundary adapter instead of invoking the new network policy. The actual provider broker has separate offline coverage plus the live smoke above. No external provider request occurs in the offline checks.

`git diff --check` passes. Reviewed production changes are confined to the shared daily provider module, its existing SMA/research/benchmark callers, additive JSON metadata, pinned dependencies, and the safe-export allowlist. Intraday, fundamentals, options, strategy mathematics, SQLite schema, server binding, public snapshot assets and frontend/browser code are unchanged. Frontend integration with its separate worktree still requires review; it has not been merged or claimed verified.

Provider references: [yfinance 1.8.0 and usage rights](https://pypi.org/project/yfinance/1.8.0/), [Twelve Data daily parameters and adjustment modes](https://twelvedata.com/docs/market-data/time-series), [calendar package pin](https://pypi.org/project/pandas_market_calendars/5.7.2/), [calendar update/limitations documentation](https://pandas-market-calendars.readthedocs.io/en/latest/change_log.html).
