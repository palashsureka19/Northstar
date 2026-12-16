# Private Vercel deployment

Use a **personal [Vercel Hobby](https://vercel.com/docs/plans/hobby) project** and its included `vercel.app` URL. No paid service, domain, database, scheduled job or keep-alive ping is needed. The dashboard is static and doesn't wait for Python to start. The first analysis after inactivity can still have a function cold start. Keep the account on Hobby; if you exhaust included usage, the affected feature can pause.

**History:** Hosted SMA runs retain the latest 12 snapshots in the current browser at that URL. They don't sync across devices, profiles or different preview URLs. Clearing site data can remove them. Your local app still uses SQLite. Pasted data is sent to the protected Vercel API for analysis, not stored in a server database. Intraday sends it automatically after edits.

1. **Protect the project first.** Create or select a Hobby project. In **Settings → Deployment Protection**, choose **Vercel Authentication → All Deployments**. Keep bypasses and exceptions off. In **Firewall**, add the included [Hobby rate limit](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting) for paths beginning with `/api/` (for example 30 per minute per IP). Verify the preview and API require authentication while signed out before enabling analysis.
2. **Export app source only.** Run `python -B scripts/prepare_vercel.py`. It prints a new upload folder outside this repo. Review its files before uploading. Do not deploy or push the checkout as-is: local saved runs may already be staged. Ignore rules do not remove staged files. The export excludes SQLite, `.env`, CSVs, Git data, agent settings and generated files.
3. **Deploy a preview.** Link the printed folder to the protected Hobby project with `vercel link "<upload-folder>" --scope <hobby-scope>`, then use `vercel deploy "<upload-folder>" --scope <hobby-scope>` without `--prod`. Choose the repo root of the export (not `frontend`); `vercel.json` supplies the frontend build and the Python function. The first preview has analysis disabled by default. After checking protection, set `NORTHSTAR_ENABLE_API=1` in the Vercel project's **Preview** environment and redeploy. This switch does not replace authentication. Try the CSV examples before using real data.

`TWELVEDATA_API_KEY` is optional: leave it unset for CSV and manual workflows. Only add it as a **server-side** Vercel environment variable after checking that your provider plan covers the data and use case. Never prefix it with `VITE_`. Yahoo lookup and TradingView links contact their respective providers only when requested. Hosted requests have a 3 MiB body limit, up to 5,000 rows per daily CSV, a 4 MiB response limit, and a 60-second function limit.

**Daily Yahoo history is disabled whenever `VERCEL=1`.** Public-display rights are unconfirmed; no environment switch enables it. Hosted daily history uses only appropriately licensed/configured Twelve Data, and cannot reuse a private Yahoo cache entry. This restriction does not change the existing user-triggered fundamentals route. CSV/manual models and the labeled synthetic Radar snapshot remain available. The safe export includes `daily_prices.py`, not caches, smoke output, or market data.

## Verify the hosted build locally

```sh
python -B tests/vercel_selfcheck.py
npm --prefix frontend run build -- --mode vercel
node tests/northstar_browser.cjs --hosted
```

Run the hosted checks in a scratch copy if a local dashboard is already serving this checkout. `--hosted` uses the real Vercel function adapter and rewrite configuration with offline fixtures on an ephemeral loopback port, and no SQLite writes or live deployment.

[Return to the project README](../README.md) · [Model assumptions and limits](../PLAN.md)
