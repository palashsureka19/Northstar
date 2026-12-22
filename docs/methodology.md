# Models and data

Northstar records research simulations, not broker orders. Results depend on supplied history and assumptions.

## Daily strategies

SMA, momentum, trend following, mean reversion and breakouts use completed closing prices and execute at the next available close. Commission and slippage apply on entry and exit. Positions are long-only with fractional shares; open positions are marked at the final close. Liquidity, market impact, taxes and borrowing are not modeled.

Volatility targeting changes entry exposure using lagged realized volatility, capped at 100%; it does not rebalance an existing position. SMA sensitivity and Strategy Lab use recorded prices. Strategy Lab selects on training data and keeps holdout results separate.

### Start-Date Surface

This optional study belongs to the completed SMA run. It freezes that run's ticker, declared market/currency, fast/slow windows, requested start/end, capital, commission, slippage, source and recorded closes. It makes one sweep request using those closes, never a provider request per cell. A replay sends the same frozen series and settings; it does not edit, recalculate or save the original run. Old snapshots without their settings, prices or market identity must be rerun before they can be swept.

Each X coordinate is a calendar start month. Y is 3, 6, 12 or 24 calendar months. For month M and horizon H, evaluate the half-open interval `[first day of M, first day of M + H months)`. Actual start is the first expected session in that month; actual end is the last expected session strictly before the ending boundary. For example, February 2020 / 3 months on NYSE maps to **2020-02-03 through 2020-04-30**, with boundary **2020-05-01**. The entire calendar interval must fit in the original requested date range, including its calendar end day. A sample ending before a weekend month-end is conservatively incomplete even if its last observed price is the month's final trading close.

Only the slow-window count of preceding recorded sessions supplies indicator warmup. Each evaluation starts flat with fresh capital, including a fresh entry charge when the lagged signal is long on its first close. Signals use prior closes and fill at the current close exactly as in the existing engine. No pre-window position, returns or cash are carried in. Future closes cannot change earlier cells.

Buy-and-hold uses the identical actual first/last dates and capital. Both portfolios pay `(commission + slippage) / 10,000` on purchases; strategy sales pay the same rate on exits. Buy-and-hold buys `capital / (1 + cost rate) / first close` shares at the first close. Both mark any open position at the last close without an invented liquidation charge. Z is **100 × (strategy net total return − same-ticker buy-and-hold net total return)**, in percentage points. Strategy max drawdown includes entry costs against fresh capital; fills count buys plus sells, not round trips. Replay retains full-precision equity values; the existing fill ledger rounds displayed execution prices to four decimals.

The independent pinned regular-session calendar is evaluated once over the frozen requested sample. It is not inferred from the provider reference or today's completion cutoff. Missing warmup or in-window sessions, a partial first month, or an unfinished horizon yields a blank cell with a reason. No history or horizon is shortened. CSV market identity remains user-declared: off-calendar rows are rejected rather than silently dropped. The India policy excludes special sessions as described in the [data contract](data-providers.md); the pipeline itself is unchanged. No live or redistributed Reliance series is bundled. The click-to-run example generates deterministic synthetic prices on the NYSE calendar for 2020–2025 and keeps USD/source/sample dates visible.

At most the **most recent 72 start months × 4 horizons (288 cells)** are displayed, with any truncation disclosed. Blank months/horizons remain on both axes. Mesh facets and the visible zero contour require four complete adjacent corners, so no surface bridges a blank cell. The surface opens in 3D on desktop and mobile; the keyboard-accessible 2D heatmap remains available. Arrow keys inspect heatmap cells and Enter opens exact replay. Zero lines shown between sampled points are piecewise-linear visual guides, not additional observations.

The summary denominator counts only complete 12-month cells in the displayed grid. Wins require positive net excess after rounding to ten decimal places in percentage points to suppress floating-point ties. With no complete annual windows, the UI explicitly reports zero supported windows. Windows overlap; this count is historical, **not a success probability** or an out-of-sample result. Settings are fixed during the sweep, but choosing them after viewing other studies remains a selection bias.

Independent hand checks use a 20-bps combined purchase cost: a rising-price cell buys fresh at its first close and ends at `capital × last / first / 1.002`, with one fill and initial drawdown `1 / 1.002 − 1`. A falling-price cell stays flat, earns zero and has zero fills/drawdown while passive return is `last / first / 1.002 − 1`. The fixture suite checks these on distinct 3-month and 12-month cells, plus equality with standalone engine evaluations and exact replay boundaries.

## Portfolio research

- Efficient Frontier uses two assets, long-only allocations and a zero risk-free rate.
- Pairs Trading uses an exploratory equal-dollar spread simulation with lagged signals, without cointegration testing or daily rebalance costs.
- Monte Carlo resamples observed returns; its paths are scenarios. Market Regimes describes historical realized-volatility states.
- Graham valuation uses entered EPS, growth and bond-yield assumptions. The paper strategy applies one fixed estimate to past prices with hindsight.
- Market Making uses seeded synthetic events, not historical quotes or an order book.

## Options

Black–Scholes–Merton prices European calls and puts under entered assumptions. The P&L surface is one long call measured from its premium; expiry uses intrinsic value. The Greeks selector changes sensitivities, not the P&L chart. Contract examples use 100 shares. American exercise and option-chain quotes are not modeled.

## Sector rotation map

India Market Watch shows a custom sector rotation map using daily price-index closes for 12 NSE sector indices against Nifty 50, Nifty 100, or Nifty 500. History is built only from sessions valid across the whole universe; Yahoo holiday placeholder rows are removed rather than filled forward. The first aligned session is the baseline.

For sector `s` and benchmark `b` at session `t`, relative strength is **100 × (close_s(t) / close_b(t)) ÷ (close_s(baseline) / close_b(baseline))**. Momentum is **100 × ((close_s(t) / close_b(t)) ÷ (close_s(t − w) / close_b(t − w)) − 1)**, a percent change over window `w`. Daily defaults to 20 sessions; weekly uses the last aligned session of each week and `round(daily / 5)` weeks (4 by default). The Advanced control accepts 5–60 daily sessions. Every frame uses only closes on or before its date, so adding later sessions cannot change earlier frames.

The horizontal axis is relative strength and the vertical axis is momentum of relative strength. Quadrant boundaries are RS = 100 and momentum = 0: Leading (RS ≥ 100, momentum ≥ 0), Weakening (RS ≥ 100, momentum < 0), Lagging (RS < 100, momentum < 0), Improving (RS < 100, momentum ≥ 0). Playback animates observed frames; trails connect earlier frames of the same series. This is a custom calculation, **not** Relative Rotation Graph (RRG) or a proprietary screen. Price indices exclude dividends, sector classifications follow the provider, and overlapping windows are descriptive history rather than a forecast. When live history cannot be loaded, the UI displays a seeded synthetic series explicitly labelled as demo data, not market data.

## Correlation Galaxy

The separate Correlation Galaxy page aligns 3–8 completed daily-close histories on common dates before calculating simple close-to-close returns. Each rolling window uses 5–252 aligned returns (the UI offers 20, 40 or 60); Pearson correlations are exact in the linked matrix. Constant returns, missing common sessions and invalid prices fail rather than inventing a relationship. Frames advance by a fixed number of completed sessions; at most the latest 120 are kept. Adjacent windows overlap.

The 2D map uses classical multidimensional scaling of squared distances `2 × (1 − correlation)`, followed by deterministic initial orientation and alignment of each frame to its predecessor to remove arbitrary rotation/reflection. Two dimensions cannot preserve every pairwise distance, especially for opposing stocks: read the matrix for exact correlations. Strong links use absolute correlation at the selected threshold; dashed links are negative. Similarity groups use *positive* above-threshold links only; they are not industry classifications. Changes and trails describe historical samples, not causal relationships, predictions or live movement. Playback reuses the computed frames and does not fetch per frame. Sector labels for the default US basket are declared by Northstar, not verified by the daily-price provider; other stocks are Unknown. Node sizing uses provider-reported recent median daily traded value where available, not verified market cap; otherwise nodes have neutral size. No 3D view is offered because it does not add reliable analytical information here.

## Radar and fixtures

Radar remains a labeled synthetic Nifty-sector demo. It uses lagged momentum, the next supplied close and matched comparison costs. It is not a total-return fund or an exchange-verified calendar. Replay reads the shipped snapshot without fetching new prices.

The dashboard experiment uses deterministic synthetic closes. No fixture is presented as NSE market data. See [data providers](data-providers.md) for coverage and known gaps.

## Saved and shared results

Only successful SMA runs are saved. Local history uses SQLite; hosted history keeps the latest 12 snapshots in that browser. Replay returns stored results without provider requests. Legacy snapshots retain their labels; explicit market/currency metadata owns new-result formatting. Shared links contain workspace context, not private inputs or results.
