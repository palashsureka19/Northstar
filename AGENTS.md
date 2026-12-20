# Repository Guidelines

## Project Structure

`backend/trading_sim.py` owns the loopback HTTP API, Twelve Data and CSV loading, SMA backtest, and SQLite storage; root `trading_sim.py` remains a compatible launcher. `backend/` holds data adapters and ticker lookup (`daily_prices.py`, `market_watch.py`, `yahoo_fundamentals.py`). `strategies/` holds research models (`__init__.py`, `options_model.py`, `risk_metrics.py`, `intraday_map.py`, `radar.py`, `radar_snapshot.py`). The React dashboard lives in `frontend/src/`; Vite writes served assets to `frontend/dist/`. Offline checks live in `tests/`; `tests/selfcheck.py` contains deterministic assertions, and `docs/methodology.md` records model assumptions and limitations. Treat `trading_sim.sqlite3` as user data.

## Development Commands

Run these from the repository root:

- `python -B -m tests.selfcheck` checks parsing, backtests, analysis routing, and saved-run reads without network access.
- `python -m pip install -r requirements.txt` installs yfinance for the user-triggered Yahoo Finance fundamentals lookup.
- `python trading_sim.py` serves the built dashboard and API at `http://127.0.0.1:8765` (launcher for `backend/trading_sim.py`).
- `cd frontend; npm install; npm run build` installs UI packages and builds assets for Python to serve.
- `cd frontend; npm run dev` starts Vite for UI development; `npm run lint` checks TypeScript and React code.

The backend otherwise uses Python's standard library. Remote prices require network access and a Twelve Data key; Yahoo lookup requires network access; single-series CSV import works offline.

## Code Style

Use four spaces in Python, descriptive `snake_case` names, and `UPPER_CASE` constants. Follow the existing TypeScript, React, Tailwind, and shadcn patterns in `frontend/src/`; name components in `PascalCase`. Validate API and imported data before analysis. Keep SQLite access local and close connections.

## Testing

There is no coverage threshold. Run `python -B -m tests.selfcheck` after backend changes and `npm run build` after UI changes. For UI work, exercise the affected flow with sample CSV data and inspect desktop and mobile layouts. Keep checks deterministic and avoid modifying existing saved runs during tests.

## Commits and Pull Requests

No Git history is accessible here, so no existing commit convention can be confirmed. Use a short imperative subject, such as `Validate imported price dates`. Pull requests should describe the visible change, list checks run, link relevant issues, and include screenshots for layout changes.

## Security and Configuration

Keep the server bound to `127.0.0.1`. Store `TWELVEDATA_API_KEY` in ignored `.env`; never commit keys, private CSV files, or SQLite data. Do not expose the server to a network without authentication and request protections.

## Agent Skills

Use graphify after verifying the selected repository. Apply `engineering-suite-ponytail:ponytail` and `caveman` at the requested level. Prefer Astryx or shadcn for UI components; use Figma when design work needs it. Apply `impeccable` and `design-taste-frontend` for dashboard polish, and `superpowers:using-superpowers` when its workflow fits. Use `caveman-compress` only on an explicitly named prose file, preserving commands, paths, links, and its readable backup.
