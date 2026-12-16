# Northstar Trading Sim

**A local workbench for testing trading ideas against historical prices.** Run paper backtests with execution costs, compare them with buy-and-hold, and inspect every recorded trade. Northstar never connects to a broker or places orders.

[Run locally](#run-locally) · [Try sample data](#try-a-backtest-without-an-api-key) · [Explore the workspaces](#workspaces) · [Verify changes](#verify-changes)

![Northstar’s SMA report showing backtest inputs, performance metrics, an equity comparison and drawdown](docs/images/northstar-sma.png)

*Illustrative SMA backtest using synthetic CSV prices, not live or historical market quotes.*

## Run locally

Requires Python 3.11+ and Node.js 22.12+. From the repository root:

```sh
npm --prefix frontend ci
npm --prefix frontend run build
python trading_sim.py
```

Open [127.0.0.1:8765](http://127.0.0.1:8765/). If the port is already in use, open the existing instance or stop it before starting another. The Python server binds to loopback and serves both the React dashboard and the API.

## Try a backtest without an API key

1. On the dashboard, choose **Open SMA backtest**, then **Paste CSV**. Apply this sample:

   ```csv
   date,close
   2024-01-01,10
   2024-01-02,12
   2024-01-03,9
   2024-01-04,7
   2024-01-05,8
   ```

2. Set January 1–5, 2024 as the date window. Set **Fast SMA** to `1` and **Slow SMA** to `2`, then choose **Run analysis**.
3. Review equity and drawdown first. Open **Trade ledger** to inspect the round trip or export its rows as CSV. **History** restores the saved snapshot without rerunning it.

## Workspaces

| Start here for | What you can inspect |
| --- | --- |
| **Research dashboard** | Northstar Radar: sector-rotation replay over a demo snapshot, plus the latest saved backtest |
| **SMA crossover** | Equity, price and moving averages, rolling Sharpe, benchmark attribution, monthly returns, window sensitivity, the trade ledger, and the Strategy Lab sweep |
| **India market watch** | Nifty 50, Sensex and Nifty Bank source links, Indian sectors and movers, and the regular NSE session clock |
| **Intraday Seasonality** | Mean return and observation count by weekday and ending bar time |
| **Risk and portfolio research** | Monte Carlo paths, volatility regimes, two-asset efficient frontier, and pairs trading |
| **Trading and valuation models** | Momentum, trend following, mean reversion, breakouts (each with optional volatility targeting), synthetic market making, Graham valuation and its paper strategy, and European options pricing with a modeled P&L surface |

Open **Method & limits** in any workspace for its inputs, assumptions, and data requirements. **Share** copies a workspace link or downloads a readable result summary. Local links only open on the computer running the app. The link carries no inputs or results; send the text file when sharing analysis with someone else.

<details>
<summary>Try Intraday Seasonality with sample data</summary>

Paste one instrument’s `timestamp,close` CSV. Use bar-close timestamps with `Z` or a UTC offset and select 15, 30, or 60 minutes.

```csv
timestamp,close
2024-01-08T09:15:00+05:30,100
2024-01-08T09:30:00+05:30,101
2024-01-15T09:15:00+05:30,100
2024-01-15T09:30:00+05:30,99
2024-01-22T09:15:00+05:30,100
2024-01-22T09:30:00+05:30,101
```

The preview updates after edits; **Analyze** retries it. At 15 minutes, Monday 09:30 shows **+0.33%** across three observations. The analysis keeps the supplied date and offset and skips gaps, overnights, and offset changes. Cells need three eligible returns to show a mean. Intraday results are not saved to History.

</details>

## Data, benchmarks, and limits

- **Offline:** CSV-only backtests, manual valuation and option models, and the seeded market-making simulation need no data provider. Only successful SMA runs save to SQLite in the local app.
- **Private daily history:** Install `requirements.txt` for pinned `yfinance==1.8.0` and independent session validation with `pandas-market-calendars==5.7.2`. Local daily requests try Yahoo first, then Twelve Data automatically if Yahoo times out, is rate-limited, or returns invalid/incomplete history. Configure the fallback with `TWELVEDATA_API_KEY` in ignored `.env` or the server environment; never put keys in frontend configuration. Both providers require the pinned calendar; a missing/wrong Yahoo version can fall back to configured Twelve Data.
- **Daily validation:** A request and its provider benchmark stay on one provider. Responses identify the actual provider, market, currency, adjustment basis, last session, fallback and stale status. Equities/ETFs use split/dividend-adjusted closes once; indices remain price-index closes. Missing or invalid data is rejected, not filled. A compatible memory-cached batch can be served as explicitly stale for up to 24 hours; otherwise the API reports an error. See the [daily-provider contract and smoke report](docs/DAILY-PROVIDER-HANDOFF.md).
- **Benchmarks:** Omitting `market` preserves the US/SPY defaults. Explicit `market: "india"` (or `"IN"`) uses NSE mappings and `NIFTY50` where the old API defaulted to SPY; `"us"`/`"US"` selects US/USD. Replace or disable the benchmark as before. Pasted SMA prices can compare against a second CSV offline; a separately requested provider benchmark uses the daily-provider chain and carries its own provenance. CSV without an explicit market does not invent a currency or exchange.
- **External sources:** Yahoo fundamentals lookup is optional (`python -m pip install -r requirements.txt`) and runs only on request. India Watch opens TradingView links on click. Its local clock does not check holidays or special sessions, and Northstar does not provide live quotes or institutional flows.

### Radar and the research labs

- **Northstar Radar is a price-only index simulation.** It ranks the six Nifty sector names by three-month momentum through the prior month-end, holds the top two equal weight, fills at the next session close, and charges per-side costs. A second equal-weight basket on identical dates and costs is the comparison. It is not a live quote feed.
- **The shipped snapshot is synthetic demo data**, labeled DEMO DATA in the dashboard, generated deterministically by `radar_snapshot.py`. Regenerate it with `python radar_snapshot.py` (demo) or `python radar_snapshot.py --csv path/to/sectors.csv` from a fresh local CSV (date plus six to eight sector closes, latest within ten calendar days). The CSV path writes to a non-public location; a local CSV cannot be written into `frontend/public`, so review it and copy it in yourself. Never relabel demo data as live.
- **Hosting blocker:** the Vercel Hobby static deployment has no market-close schedule and no shared durable storage, so the snapshot cannot refresh on the host. It is regenerated locally and shipped with each build; no paid dependency was added.
- **Strategy Lab** sweeps 63 fast×slow SMA window pairs after a common 100-close warm-up, selecting on the first 70% of remaining dates only. Each period compares the selected SMA against buy-and-hold with the same base commission and slippage; only the SMA slippage changes by +20 bps in the stress curve (−20 bps when base slippage exceeds 980). The comparison table and equity chart come first; the optional training surface lets you inspect other pairs. The holdout is a single out-of-sample window, not a forecast.
- **Options P&L surface** is a modeled grid: it uses the entered assumptions, the expiry column is intrinsic value, and the default premium is the model price. It is not market implied volatility.
- **Volatility targeting** (daily strategies) scales each entry to `min(1, target ÷ lagged realized vol)`, capped at 100% exposure. It acts only at entry and does not rebalance within a holding, so it reduces but does not remove risk.

Historical or simulated results do not predict future returns. See [PLAN.md](PLAN.md) for model and provider caveats. Keep `.env`, private CSVs, and `trading_sim.sqlite3` out of Git.

## Verify changes

Run these checks from the repository root:

```sh
python -B selfcheck.py
python -B daily_prices_selfcheck.py
python -B risk_selfcheck.py
python -B market_selfcheck.py
python -B sma_selfcheck.py
python -B intraday_map_selfcheck.py
python -B radar_selfcheck.py
python -B radar_snapshot_selfcheck.py
python -B lab_selfcheck.py
python -B options_lab_selfcheck.py
python -B vol_target_selfcheck.py
python -B tests/vercel_selfcheck.py
npm --prefix frontend run lint
npm --prefix frontend run build
```

For browser checks, install Chrome and run `npm --prefix frontend install --no-save --package-lock=false playwright`, then `node tests/northstar_browser.cjs`. The runner uses deterministic provider fixtures, a disposable database and an ephemeral loopback port. It never connects to the running app or uses real saved runs. Add `--mock-api` to exercise the mock mode.

## Project layout

- [`trading_sim.py`](trading_sim.py) — local API, daily data, SMA accounting and History
- [`frontend/src/`](frontend/src/) — React workspaces, visual reports and exports
- [`tests/`](tests/) — browser runner, disposable fixtures and hosted-mode checks

The app does not need a hosting account. If you want a protected preview, see the [private Vercel setup and verification guide](docs/vercel.md). Do not expose the local server to the network.
