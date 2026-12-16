# Trading Sim — First Build Plan

## Summary

Build a professional local web app, starting with one end-to-end example: a daily, long-only moving-average crossover backtest. The first version proves the core workflow—get or import prices, run a simulation, calculate results, and save them—before adding the other strategies.

## Architecture

- **React dashboard:** portfolio and date inputs, strategy settings, saved runs, and shadcn charts; Vite builds static assets served by Python.
- **Local Python backend:** validates inputs, fetches free daily prices or accepts CSV, runs the backtest, and returns results.
- **Shared daily backtest engine:** tracks cash and positions, applies configurable costs, and calculates performance metrics.
- **Local SQLite database:** stores saved runs and portfolios on the user's computer.

The first release runs locally. No MCP is required; verify a free data provider during implementation.

## Build order

1. Confirm the free daily-data provider and document its history, access, and price-adjustment limits.
2. Build and check shared portfolio calculations and metric definitions.
3. Build the moving-average crossover model on that engine.
4. Connect the dashboard and charts to the model.
5. Save SMA runs locally.
6. Add exploratory Markov volatility states, two-asset efficient frontier, Monte Carlo scenarios, pairs trading, and Graham valuation. Historical Graham signals still need dated fundamental data.
7. Add a manual-input European option pricing view with Greeks and spot scenarios.
8. Add four single-symbol daily-close strategies and a separate offline market-making simulator.

## Scope and assumptions

- First release: local, single-user, US tickers, daily bars.
- CSV import is the fallback when free online data is unavailable.
- Historical backtests are long-only except for pairs trading.
- Include return, annualized return, volatility, Sharpe ratio, maximum drawdown, and trade count.
- Defer historical intraday and order-book replay.
- Choose the framework and provider during implementation, after confirming the simplest workable options.

## Provider verification status

The app uses Twelve Data `/time_series` with `interval=1day`, date bounds, `outputsize=5000`, and `adjust=all`; this returns split- and dividend-adjusted daily closes. Each single-symbol call costs one credit. The Individual Basic plan currently lists 8 credits/minute and 800/day, for personal/internal testing and evaluation only; do not use it for production, public display, or redistribution. Responses cap at 5,000 bars; longer ranges may need pagination or another plan. Store `TWELVEDATA_API_KEY` in ignored `.env`; never commit or log it. CSV import remains the offline fallback. Sources: [API docs](https://twelvedata.com/docs/market-data/time-series), [pricing](https://twelvedata.com/pricing), [terms](https://twelvedata.com/terms).

`yfinance` was checked as a possible replacement. Yahoo's chart endpoint returned daily prices, but [Yahoo's terms](https://legal.yahoo.com/us/en/yahoo/terms/otos/index.html) require express permission for automated collection, and [yfinance](https://github.com/ranaroussi/yfinance) is unofficial. Keep Twelve Data unless Yahoo permission is established.

## Strategy implementation limits

`strategies.py` uses historical closes for scenario and allocation research. Monte Carlo bootstraps observed returns, and the Markov view describes transitions between realized-volatility states; neither predicts future prices. The two-asset frontier assumes long-only weights and a zero risk-free rate. Pairs trading is an exploratory equal-dollar, lagged-signal simulation without cointegration testing or daily rebalance costs. Graham valuation uses manually entered EPS, growth, bond yield, and market price; it is a screening estimate, not a historical signal. The Graham paper strategy uses that fixed estimate with hindsight, buying below the discount threshold and selling to cash at or above the estimate. It does not short. Only SMA runs are persisted.

`options_model.py` uses Black–Scholes–Merton for European calls and puts with continuous dividend yield. Enter spot, strike, calendar days to expiry, implied volatility, annual risk-free rate, and optional dividend yield. For example: spot $100, strike $100, 30 days, 25% volatility, 4% rate, 0% dividend yield. The scenario chart varies spot while holding remaining time and volatility fixed; its expiry payoff lines exclude the paid premium. It does not price American exercise or forecast market prices. [Options Industry Council background](https://www.optionseducation.org/advancedconcepts/black-scholes-formula).

### Single-symbol daily-close strategies

All four start with $10,000 and hold either cash or an all-in long position with fractional shares. Signals use completed daily closes. Orders fill at the next available close in the selected period, not the signal close. Commission and slippage each default to 5 bps (0–1,000 bps per side), charged on entry and exit. An open position is marked at the final close and does not count toward closed-trade statistics. These models assume fills at the close plus the specified costs; they do not model liquidity, market impact, or tax.

| Strategy | Rule | Minimum closes for lookback N |
| --- | --- | --- |
| Momentum Trading | Go long if the close exceeds the close N observations earlier; otherwise hold cash. | N + 2 |
| Trend Following | Go long above the trailing N-close SMA, including the signal close; otherwise hold cash. | N + 1 |
| Mean Reversion | Buy at least the entry discount below that SMA; sell at or above the SMA. The discount defaults to 3% (0.01–50%). | N + 1 |
| Breakout Trading | Buy strictly above the high of the prior N closes; sell strictly below their low. The range excludes the signal close. | N + 2 |

Lookback is 2–500 closes, defaulting to 50 for Trend Following and 20 for the others. Choose Twelve Data adjusted closes or paste a single `date,close` CSV. The four backtests compare with primary-ticker buy-and-hold; a separate benchmark is optional and must cover the first and last closes of the backtest. Beta and Treynor use returns over matching consecutive-close intervals only. Leave the optional benchmark blank to run offline with CSV. These results are not saved to History.

These four strategies also accept an optional **volatility target** (1–500% annualized, blank = off). Each entry is sized to `min(1, target ÷ realized annualized volatility)`, where realized volatility is computed from 5–500 closes (default 20) strictly before the fill close. Exposure is capped at 100%, there is no leverage, no intra-hold rebalance, and both cost sides are charged on the invested portion only. The result adds an unscaled comparison run. This is entry-time position sizing, not a risk guarantee.

### Strategy Lab

Inside an SMA run, **Strategy Lab** sweeps 63 fast×slow window pairs (fast 5–40 in steps of 5, slow 20–100 in steps of 10, fast < slow) after a common 100-close warm-up. It splits the remaining dates chronologically 70/30 and selects the highest training excess return only. Each period starts in cash with fresh capital; buy-and-hold enters on its first evaluated close with the same base commission + slippage as the SMA. Open positions are marked at the final close without a forced exit. The stress curve changes only SMA slippage by +20 bps (−20 bps when base slippage exceeds 980); commission and the base-cost passive reference stay fixed. The comparison table and equity chart appear first, with the training surface available in an optional disclosure for selecting another pair. The holdout is a single out-of-sample window, not a forecast. It freezes the current run's price series: no provider call, no save.

### Radar and the demo snapshot

Northstar Radar ranks six Nifty sector names by three-month momentum through the prior month-end, holds the top two equal weight, and fills at the next session close with per-side costs; a second equal-weight basket on the same dates and costs is the comparison. It is a **price-only index simulation**, not a live feed. The shipped `frontend/public/radar.json` is deterministic **synthetic demo data** (labeled DEMO DATA) from `radar_snapshot.py`; a local CSV can refresh it via `python radar_snapshot.py --csv` to a non-public path, then reviewed copy-in. A CSV cannot be written directly into `frontend/public`.

**Hosting blocker:** the Vercel Hobby static deployment has no market-close schedule and no shared durable storage, so the snapshot cannot refresh on the host. It is regenerated locally and shipped with each build; no paid dependency was added.

### Options P&L surface

The options workspace adds a modeled 21×11 P&L surface: the expiry column is intrinsic value, and the default premium is the model price (an entered premium is honored). Values use the entered assumptions, not market implied volatility.

### Market Making — synthetic simulation only

Daily closes cannot tell whether a bid or ask would have filled. This offline model starts with $10,000 and a synthetic midpoint of $100. It posts a bid and ask around the previous event’s midpoint, then generates a new midpoint and a synthetic buyer or seller's trade price. A buyer at or above the ask triggers a one-share sale at the ask; a seller at or below the bid triggers a one-share buy at the bid. Absolute inventory is capped in both directions, and buys must be funded including fees. Equity is cash plus signed inventory valued at the new midpoint. The final inventory is not liquidated.

Default settings are 250 events, seed 42, a full spread of 20 bps, an absolute cap of 10 shares, and 5 bps commission per fill. The result reports simulated fills and inventory by event number, without historical comparisons or annualized risk metrics. The model omits queue position, latency, partial fills, market impact, and margin or short-borrow mechanics. It is not evidence of how a strategy would fill or perform in a real market.
