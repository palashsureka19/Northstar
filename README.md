# Northstar Trading Sim

Northstar is a local workbench for researching trading strategies. Run paper backtests, inspect trades and risk, and compare strategies against buy-and-hold. It never connects to a broker or places orders.

## Run locally

Use Python 3.11+ and Node.js 22.12+. From the repository root:

```sh
npm --prefix frontend ci
npm --prefix frontend run build
python trading_sim.py
```

Open [http://127.0.0.1:8765](http://127.0.0.1:8765). The Python server serves the built React dashboard and API together. If port 8765 is already in use, use the existing instance or stop it before starting another.

- **Offline:** Use CSV import, manual valuation or option inputs, or the seeded market-making simulator. No API key is needed.
- **Twelve Data:** For provider prices, set `TWELVEDATA_API_KEY` in a local, ignored `.env` or in the server process environment. Check your plan for history and display limits. Keep the key on the Python side, never in frontend configuration.
- **Yahoo Finance:** Install the optional adapter with `python -m pip install -r requirements.txt`. Lookup runs only when requested and requires network access. Market Watch also uses third-party TradingView embeds and provides fallback links.

## Try an offline SMA backtest

Open **SMA crossover**, choose **Paste CSV**, and paste this illustrative price series:

```csv
date,close
2024-01-01,10
2024-01-02,12
2024-01-03,9
2024-01-04,7
2024-01-05,8
```

Set the date window to January 1–5, 2024 and the fast/slow windows to `1` and `2`. Select **Run analysis**. A successful SMA run is saved in local History; reopening it restores the snapshot without recomputing it.

## Choose a benchmark

**Use benchmark** starts checked in workspaces that support a separate comparison. For Twelve Data runs the default ticker is `SPY`; replace it before selecting **Run analysis**, or uncheck **Use benchmark** to skip the separate comparison. Primary buy-and-hold remains where applicable. In SMA, find the controls under **Advanced settings**.

- **SMA with pasted prices:** Paste a separate benchmark CSV to compare two series offline. The benchmark ticker field labels that CSV. If you reopen a saved comparison and want to recalculate it, paste the comparison CSV again or turn the benchmark off.
- **Other research with pasted prices:** The benchmark ticker starts blank to keep analysis offline. Enter a ticker only if you want to fetch that comparison from Twelve Data when you run the analysis.

## Intraday Seasonality

Paste one instrument's `timestamp,close` CSV and choose the bar interval (15, 30, or 60 minutes). The matrix updates automatically after you paste, edit, or change the interval. Use **Analyze** to retry. This workflow does not fetch prices by ticker. Use bar-end timestamps with `Z` or a UTC offset:

```csv
timestamp,close
2024-01-08T09:15:00+05:30,100
2024-01-08T09:30:00+05:30,101
2024-01-15T09:15:00+05:30,100
2024-01-15T09:30:00+05:30,99
2024-01-22T09:15:00+05:30,100
2024-01-22T09:30:00+05:30,101
```

At 15 minutes this shows Monday 09:30 at **+0.33%** over three observations. The matrix preserves the clock supplied in the file; it skips gaps and overnight intervals. A cell needs at least three eligible observations to show a return. Intraday analysis does not save to History.

## Verify changes

```sh
python -B selfcheck.py
python -B risk_selfcheck.py
python -B market_selfcheck.py
python -B sma_selfcheck.py
python -B intraday_map_selfcheck.py
npm --prefix frontend run lint
npm --prefix frontend run build
```

For browser tests, install Playwright locally so it is resolvable from `frontend` and have Chrome installed. Run `node tests/northstar_browser.cjs` against the built app. The runner uses an ephemeral loopback port, deterministic providers, and a disposable SQLite database; it does not touch the running dashboard or saved runs.

## Deploy privately on Vercel Hobby

Use a **personal [Vercel Hobby](https://vercel.com/docs/plans/hobby) project** and its included `vercel.app` URL. No paid service, domain, database, scheduled job or keep-alive ping is needed. The dashboard is static and doesn't wait for Python to start. The first analysis after inactivity can still have a function cold start. Keep the account on Hobby; if you exhaust included usage, the affected feature can pause.

**History:** Hosted SMA runs retain the latest 12 snapshots in the current browser at that URL. They don't sync across devices, profiles or different preview URLs. Clearing site data can remove them. Your local app still uses SQLite. Pasted data is sent to the protected Vercel API for analysis, not stored in a server database. Intraday sends it automatically after edits.

1. **Protect the project first.** Create or select a Hobby project. In **Settings → Deployment Protection**, choose **Vercel Authentication → All Deployments**. Keep bypasses and exceptions off. In **Firewall**, add the included [Hobby rate limit](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting) for paths beginning with `/api/` (for example 30 per minute per IP). Verify the preview and API require authentication while signed out before enabling analysis.
2. **Publish only a clean Git repository.** Use a private repository in a personal GitHub account for Hobby. Check the files you stage: do not include saved runs, `.env`, private CSVs, Git data, agent settings or generated files. Ignore rules do not unstage existing files. For a CLI upload, `python -B scripts/prepare_vercel.py` exports the allowlisted runtime sources to a new folder outside the checkout.
3. **Connect and deploy.** Connect that private repo in the protected Vercel project's **Settings → Git**. Use the repository root, not `frontend`; `vercel.json` supplies the frontend build and Python function. Vercel deploys the production branch to Production and other branches to Preview. For a new CLI-only project, Vercel can require the first deployment to target Production; do this only after enabling protection for every URL. With protection verified, set `NORTHSTAR_ENABLE_API=1` in the Vercel project's Production and Preview environments, and deploy. This switch does not replace authentication. Try the CSV examples before using real data.

`TWELVEDATA_API_KEY` is optional: leave it unset for CSV and manual workflows. Only add it as a **server-side** Vercel environment variable after checking that your provider plan covers the data and use case. Never prefix it with `VITE_`. Yahoo lookup and TradingView widgets still contact their providers only when requested. Hosted requests have a 3 MiB body limit, up to 5,000 rows per daily CSV, a 4 MiB response limit, and a 60-second function limit.

### Verify the hosted build locally

```sh
python -B tests/vercel_selfcheck.py
npm --prefix frontend run build -- --mode vercel
node tests/northstar_browser.cjs --hosted
```

Run the hosted checks in a scratch copy if a local dashboard is already serving this checkout. `--hosted` uses the real Vercel function adapter and rewrite configuration with offline fixtures on an ephemeral loopback port, and no SQLite writes or live deployment.

See [PLAN.md](PLAN.md) for model assumptions and data-source limitations. Backtests and simulations are research tools, not forecasts or investment advice.
