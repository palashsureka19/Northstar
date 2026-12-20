# Models and data

Northstar records research simulations, not broker orders. Results depend on supplied history and assumptions.

## Daily strategies

SMA, momentum, trend following, mean reversion and breakouts use completed closing prices and execute at the next available close. Commission and slippage apply on entry and exit. Positions are long-only with fractional shares; open positions are marked at the final close. Liquidity, market impact, taxes and borrowing are not modeled.

Volatility targeting changes entry exposure using lagged realized volatility, capped at 100%; it does not rebalance an existing position. SMA sensitivity and Strategy Lab use recorded prices. Strategy Lab selects on training data and keeps holdout results separate.

## Portfolio research

- Efficient Frontier uses two assets, long-only allocations and a zero risk-free rate.
- Pairs Trading uses an exploratory equal-dollar spread simulation with lagged signals, without cointegration testing or daily rebalance costs.
- Monte Carlo resamples observed returns; its paths are scenarios. Market Regimes describes historical realized-volatility states.
- Graham valuation uses entered EPS, growth and bond-yield assumptions. The paper strategy applies one fixed estimate to past prices with hindsight.
- Market Making uses seeded synthetic events, not historical quotes or an order book.

## Options

Black–Scholes–Merton prices European calls and puts under entered assumptions. The P&L surface is one long call measured from its premium; expiry uses intrinsic value. The Greeks selector changes sensitivities, not the P&L chart. Contract examples use 100 shares. American exercise and option-chain quotes are not modeled.

## Radar and fixtures

Radar remains a labeled synthetic Nifty-sector demo. It uses lagged momentum, the next supplied close and matched comparison costs. It is not a total-return fund or an exchange-verified calendar. Replay reads the shipped snapshot without fetching new prices.

The dashboard experiment uses deterministic synthetic closes. No fixture is presented as NSE market data. See [data providers](data-providers.md) for coverage and known gaps.

## Saved and shared results

Only successful SMA runs are saved. Local history uses SQLite; hosted history keeps the latest 12 snapshots in that browser. Replay returns stored results without provider requests. Legacy snapshots retain their labels; explicit market/currency metadata owns new-result formatting. Shared links contain workspace context, not private inputs or results.
