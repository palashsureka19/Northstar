# Daily data providers

Local and hosted daily history use pinned `yfinance==1.8.0`, with automatic Twelve Data fallback. Install `requirements.txt`; session validation uses pinned `pandas-market-calendars==5.7.2`.

Configure `TWELVEDATA_API_KEY` only in ignored `.env` or the server environment. No key belongs in client requests or `VITE_*` variables.

## API contract

`POST /api/run` and daily `/api/analyze` branches accept optional `market: "india" | "us"` (`IN`/`US` aliases). Omission preserves US defaults. Optional currency must match INR/USD; no conversion occurs. India maps NSE equities to `.NS` and uses `NIFTY50` where the old default was SPY. Intraday, fundamentals and manual models retain their separate paths.

Existing fields remain; provider results add:

| Fields                                        | Meaning                                                |
| --------------------------------------------- | ------------------------------------------------------ |
| `market`, `currency`                          | Verified IN/US and INR/USD context                     |
| `provider`, `source`                          | Actual provider token and readable source              |
| `fallback`, `stale`                           | Explicit acquisition/cache status                      |
| `as_of`, `fetched_at`, optional `stale_since` | Last session and UTC fetch/cache-expiry timestamps     |
| `price_basis`, `price_basis_by_symbol`        | Adjusted close, price-index close, or per-symbol bases |
| `provider_symbols`, `session_basis`           | Symbol mappings and calendar/reference validation      |

`parameters.benchmark_source` accepts `yfinance`, `twelve_data`, `csv`, `primary`, or null. A remote benchmark for imported primary CSV has separate `benchmark_data`. CSV is labeled `as_imported`; its explicit currency is user-declared. Legacy snapshots are not backfilled.

The `correlation_galaxy` analysis requests one same-provider, calendar-validated batch for 3–8 selected stocks. It requires aligned completed closes and never substitutes synthetic history for a failed request. Yahoo volume, when present, supplies the optional median of up to 20 recent daily traded values (raw close × volume, at least five valid sessions); Twelve Data currently supplies no equivalent size metadata. This is provider-reported liquidity, not independently verified market capitalization. The response reports provenance, freshness and the last completed close; cached correlation frames are keyed by the batch fetch timestamp and requested settings. See [Correlation Galaxy methodology](methodology.md#correlation-galaxy).

The optional `sma_start_dates` analysis reuses a completed run's recorded closes through the existing `/api/analyze` route. It never calls this provider chain, changes its calendar policy, or silently refetches newer data. Its example is synthetic, not redistributed exchange history. See [window rules](methodology.md#start-date-surface).

## Sector rotation

`POST /api/analyze` with `kind: "sector_rotation"` (and optional `momentum_window`, 5–60) fetches a dedicated NSE universe through yfinance only: Nifty Bank, Financial Services, Auto, FMCG, IT, Pharma, Energy, Metal, Realty, Infrastructure, PSU Bank, Consumer Durables, plus Nifty 50, Nifty 100 and Nifty 500. Responses are accepted only with Yahoo index metadata (INR, NSE, index, daily, Asia/Kolkata). Yahoo rows with missing or zero placeholder closes are dropped, and only sessions present for every symbol are kept; no prices are filled. The route returns daily and weekly aligned frames, provenance (`provider: "yfinance"`, price-index close, excluded placeholder row count), and the baseline session. It does not use Twelve Data, the SMA cache, or a server-side demo fallback; if the fetch fails the API returns an error and the Market Watch client shows its labelled synthetic demo series. See [calculation rules](methodology.md#sector-rotation-map).

Equities/ETFs use split/dividend-adjusted closes once; no dividend cash flow is added again. Indices use price-index closes. A failed batch restarts entirely on one provider, including its remote benchmark. Missing tickers/dates are rejected.

## Timing and limits

HTTP timeout is 8 seconds; each provider batch has a 25-second caller budget. The bounded memory cache separates provider, context, symbols, dates and basis. Fresh lifetime is one hour; compatible last-good retention is at most 24 hours from fetch and is explicitly stale after expiry. No compatible batch means an error, never demo fallback.

Both providers must match the independent exchange calendar and same-provider market reference. Twelve Data uses an inclusive exchange-time end-of-day timestamp; Yahoo's exclusive end advances one day. Sessions are available after scheduled close plus 30 minutes.

The limit is 5,000 sessions. The pinned NSE calendar covers 1996–2026 and does not fully represent exceptional weekend sessions. Outside-year requests and unexpected dates fail closed. Review/update it before 2027.

## Observed coverage

For 2024-01-02 through 2024-03-28, Yahoo passed all 59 expected NSE sessions for `RELIANCE.NS`, `TCS.NS`, `^NSEI`, `^NSEBANK`, `^CNXIT` and `^CNXPHARMA`. AAPL passed all 61 NYSE sessions. Auto, Financial Services and FMCG contained invalid February 19 closes and were rejected. The configured Twelve Data NSE mappings returned 404. A forced-primary-failure AAPL/SPY batch passed all 61 sessions on Twelve Data alone.

Radar stays demo; no real market series is shipped in its snapshot.

## Hosting

Yahoo daily history is enabled locally and on Vercel, with automatic whole-batch Twelve Data fallback. The project owner explicitly authorized public Yahoo access on December 16, 2026; provider display rights have not been independently verified. CSV/manual workflows remain available; the user-triggered fundamentals route is unchanged. See [deployment](vercel.md).
