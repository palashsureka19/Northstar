# Northstar

A private quantitative research terminal for Indian and US markets. Compare strategies, inspect trades, explore portfolios and price European options in one dark workspace.

## Run locally

Requires Python 3.11+ and Node.js 22.12+.

```sh
python -m pip install -r requirements.txt
npm --prefix frontend ci
npm --prefix frontend run build
python trading_sim.py
```

Open **http://127.0.0.1:8765**. The server stays on loopback. Restart an existing server after backend changes.

## Start a study

Choose a workspace, select the market, set the sample and parameters, then run the analysis. New sessions default to India; the market choice is remembered. Switching markets keeps entered tickers until you confirm them or select a preset. Results keep their recorded currency and provenance.

Daily prices use Yahoo Finance locally with automatic Twelve Data fallback. Configure `TWELVEDATA_API_KEY` in ignored `.env` for the fallback. CSV studies and manual models work without a provider key. [Provider contract and coverage](docs/data-providers.md).

To try SMA offline, choose **Paste CSV**, apply this sample, set January 1–5, 2024 and SMA windows 1/2, then run:

```csv
date,close
2024-01-01,10
2024-01-02,12
2024-01-03,9
2024-01-04,7
2024-01-05,8
```

This is a synthetic example, not a market series.

## Workspaces

| Area           | Tools                                                                            |
| -------------- | -------------------------------------------------------------------------------- |
| Dashboard      | Nifty-sector Radar demo/replay, synthetic strategy comparison, recent SMA result |
| Strategies     | SMA, momentum, trend following, mean reversion, breakouts, Graham paper strategy |
| Portfolios     | Efficient Frontier, Pairs Trading, Monte Carlo, Market Regimes                   |
| Models         | Graham valuation, European options and long-call P&L, seeded Market Making       |
| Market context | India Market Watch sector rotation map, NSE clock and links, Correlation Galaxy, intraday CSV seasonality |

SMA history restores results without rerunning them. Local history uses SQLite; Vercel keeps the latest 12 snapshots in the current browser. Workspace links contain no private inputs or results; use the downloaded summary to share analysis.

India Market Watch includes an animated sector rotation map on aligned NSE price-index closes: play or scrub daily and weekly history, adjust the trail and momentum window, switch benchmarks, inspect a sector's trail and history, and zoom or expand the map. It is a custom relative-strength and momentum calculation, not Relative Rotation Graph (RRG). If live history cannot be loaded, a synthetic demo series is shown and labelled as not market data. [Calculation rules](docs/methodology.md#sector-rotation-map).

The separate **Correlation Galaxy** page maps historical relationships among 3–8 stocks from aligned daily-close returns. Run a dated study, replay computed windows, scrub history, inspect exact Pearson correlations in the matrix, and review emerging or breaking links. The 2D map approximates correlation distances; the matrix is exact, and sector labels or node sizes are only as good as their stated provenance. [Calculation rules](docs/methodology.md#correlation-galaxy).

After an SMA run, choose **Test start dates** to compare fixed settings across start months and 3/6/12/24-month horizons. The sweep and exact cell replays reuse the recorded closes; neither fetches prices nor saves another run. **Run synthetic example** works inside SMA even before a run and is explicitly not market history. The Start-Date surface, Strategy Lab sweep and other 3D surfaces open in 3D on desktop and mobile; switch to the keyboard-accessible 2D heatmap when preferred. [Window and accounting rules](docs/methodology.md#start-date-surface).

To compare saved runs, open **History**, choose **Compare runs**, select 2–4 snapshots, then **Compare selected**. The table uses saved snapshots without fetching new prices and lists mismatch notices for settings, dates and legacy records missing metadata.

Assumptions and data requirements are under **Method & limits** and in the [methodology reference](docs/methodology.md). Radar stays labeled **Demo Data** until its series and publication requirements are validated.

## Verification

```sh
python -B -m tests.selfcheck
python -B -m tests.daily_prices_selfcheck
python -B -m tests.sma_selfcheck
python -B -m tests.lab_selfcheck
python -B -m tests.start_dates_selfcheck
python -B -m tests.sector_rotation_selfcheck
python -B -m tests.correlation_galaxy_selfcheck
python -B -m tests.vercel_selfcheck
npm --prefix frontend run lint
npm --prefix frontend run build
node tests/northstar_browser.cjs --capture
```

Browser checks use deterministic providers, an ephemeral server and a disposable database. Install Playwright locally if needed: `npm --prefix frontend install --no-save --package-lock=false playwright`. Captures go to ignored `frontend/test-results/`.

## Repository and deployment

`backend/trading_sim.py` owns the local API and persistence; `backend/daily_prices.py` owns the provider chain. Models live in `strategies/`; the React terminal is in `frontend/src/`. Root `trading_sim.py` remains a compatible launcher.

Keep `.env`, private CSVs, SQLite files, caches and credentials out of Git. Agent plans, handoffs and review logs belong in ignored `docs/local/`; maintained references stay in `docs/`. Do not blanket-ignore all Markdown.

Vercel uses the reviewed source-only export and existing Vercel project. Yahoo daily history is enabled on the host, with automatic Twelve Data fallback. [Deployment and protection](docs/vercel.md).
