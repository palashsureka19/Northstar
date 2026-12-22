import { isHosted } from "../hosting";

export type WorkspaceLimit = { method: string; limits: readonly string[] };

const dailySource =
  "Use one symbol: a date,close CSV with unique dates and finite positive closes, or provider daily history (up to 5,000 validated sessions; internet required). Start must precede end; end cannot be after today.";
const csvReference =
  "Leave the benchmark blank to avoid a provider lookup with CSV. A separate benchmark ticker uses the daily provider.";
const twoAssetSource =
  "Two distinct tickers on the same daily provider and at least 91 shared daily closes. No CSV import; requires internet; up to 5,000 validated daily sessions per symbol.";
const dailyExecution =
  "Starts at $10,000, long or cash only. Fills at the next available close; commission and slippage each allow 0–1,000 bps per side. Open positions are not liquidated at the end.";
const dailyComparison =
  "A separate benchmark must cover the first and last closes. Beta and Treynor need at least three matched intervals and sufficient variation; trade ratios use closed trades only.";
const volTarget =
  "Optional volatility target of 1–500% annualized scales each entry to min(1, target ÷ realized volatility) using 5–500 closes strictly before the fill. Exposure is capped at 100% and is not rebalanced within a holding, so it is not a risk guarantee.";
const recentTrades =
  "The table shows up to six recent fills. Runs are not saved to History or exported as CSV.";
const grahamLookup =
  "Optional Yahoo Finance lookup requires internet. Data may be delayed or missing; forward versus trailing EPS is a growth proxy, not a five-year forecast.";

export const workspaceLimits = {
  dcf: {
    method:
      "Explore five-year revenue growth and EBIT margin against a reference share price using discounted cash flow to the firm.",
    limits: [
      "Annual revenue and EBIT share one reporting period. Yahoo Finance inputs may be delayed or unavailable; review imported values.",
      "Tax, WACC, sales-to-capital, terminal growth and ROIC are scenario assumptions. This is not a price target or trading signal.",
      "Financial companies are unsupported. Net debt uses debt less cash; other equity claims and dilution are excluded.",
      "Workspace links contain no ticker inputs or results.",
    ],
  },
  dashboard: {
    method:
      "Review sector rotation in Northstar Radar, open research workspaces or revisit the latest saved SMA backtest.",
    limits: [
      `History shows the 12 newest SMA snapshots ${isHosted ? "saved in this browser on this site" : "from this computer’s database"}. Loading one does not recalculate results or fetch prices.`,
      "Only successful SMA runs are saved to History. Other results are temporary. Use Share to download a text summary, or open the SMA trade ledger to export its rows as CSV.",
      "Radar ranks sectors by three-month returns through the prior month-end. Both portfolios rebalance at the next session close and pay costs on buys and sells. Demo data is synthetic, not market history.",
      "This is a research workbench, not a broker or live quote feed. It does not place orders.",
    ],
  },
  market_watch: {
    method:
      "Track a custom sector rotation map on aligned NSE sector and benchmark price-index closes, alongside the regular session clock and off-site TradingView links.",
    limits: [
      "The clock checks Monday–Friday, 09:15–15:30 IST. It does not verify exchange holidays or special sessions.",
      "Refresh status checks the server clock, not quotes. TradingView links open off-site, need internet, and may show delayed data.",
      "Sector rotation fetches Yahoo Finance price-index closes for 12 NSE sector indices and Nifty 50, Nifty 100, and Nifty 500, keeps only sessions valid across the whole universe, and drops Yahoo holiday placeholder rows. No prices are filled forward.",
      "Relative strength is 100 × the sector/benchmark close ratio divided by that ratio at the first aligned session; momentum is the percentage change in the ratio over the selected window (default 20 sessions for daily, 4 weeks for weekly). Frames use only closes on or before their date. This is a custom calculation, not Relative Rotation Graph (RRG).",
      "When live history cannot be loaded, the map falls back to an explicitly labelled synthetic demo series that is not market data. The index watchlist remains a static list with no native quotes, and no FII/DII cash-flow data are supplied.",
    ],
  },
  correlation_galaxy: {
    method:
      "Map historical relationships between 3–8 stocks from aligned daily-close returns, with exact Pearson correlations in the matrix and a 2D approximation on the map.",
    limits: [
      "Uses one same-provider batch of completed daily closes on common dates; no synthetic history substitutes for a failed request. Constant returns, invalid prices and sparse overlap fail explicitly.",
      "Windows use 5–252 aligned returns (20, 40 or 60 in the UI) and advance by five completed sessions; at most the latest 120 frames are kept. Adjacent windows overlap and describe the sample, not causes or forecasts.",
      "Map distances approximate correlations; read the matrix for exact values. Solid links are positive and dashed links are negative. Similarity groups use positive above-threshold links only and are not industry classifications.",
      "Node size uses provider-reported recent median daily traded value where available, not verified market cap. Default US sector labels are Northstar-declared, not provider-verified; other stocks are Unknown.",
    ],
  },
  intraday_seasonality: {
    method:
      "Average adjacent close-to-close returns by the ending bar’s local weekday and clock time.",
    limits: [
      "Single-instrument timestamp,close CSV; up to 2 MiB of UTF-8 and 20,000 data rows. Use finite positive closes and unique ISO bar-end timestamps with Z or a UTC offset.",
      "Choose 15, 30, or 60 minutes. Only adjacent bars exactly that far apart on the same supplied date and offset count; no timezone is inferred or bars filled in.",
      "At least one eligible pair is required. Means need three observations per cell; a dash is not a zero return.",
      `Edits automatically send CSV to the ${isHosted ? "hosted API" : "local server"} for a preview. No price provider, key, saved run, or raw CSV export. The matrix describes the sample, not future returns.`,
    ],
  },
  markov: {
    method:
      "Count transitions between low and high 20-session volatility states using the sample median as the cutoff.",
    limits: [
      dailySource,
      "At least 61 daily closes. Volatility is annualized over 252 sessions; only readings strictly above the median are high.",
      "A state with no observed outgoing transitions has no displayed rates. The sample frequencies are descriptive, not forecasts.",
      csvReference,
    ],
  },
  sma: {
    method:
      "Use the prior completed fast and slow moving averages to switch between a long position and cash at the next observed close.",
    limits: [
      dailySource,
      "Use whole windows with 1 ≤ fast < slow < available closes and capital from $1 to $1 billion. Commission and slippage each allow 0–1,000 bps per side.",
      "Open positions are not forced closed; the ledger and trade statistics use closed round trips. Trade excursions use closes, not intraday highs and lows.",
      "No price provider is needed when using a primary CSV with no benchmark or a benchmark CSV. A separate reference needs at least four closes and two shared dates for comparison; beta and Treynor require at least three matched intervals.",
      "Rolling Sharpe needs 126 returns with nonzero volatility. The optional fixed sensitivity grid runs only with 5,000 closes or fewer; its results are in-sample.",
      "Completed runs save a snapshot in History. Export downloads the filtered trade ledger, not the whole run. Replaying needs no data fetch; rerunning a saved CSV benchmark requires repasting it or clearing the reference.",
    ],
  },
  monte_carlo: {
    method:
      "Resample historical daily returns independently with a fixed seed to build illustrative paths from $10,000.",
    limits: [
      dailySource,
      "At least 31 daily closes; 100–1,000 paths over 5–252 trading sessions. Day 0 is the last observed close, not today.",
      "At most 40 individual paths are drawn; percentiles and the loss share use all paths. Resampling does not preserve the order of historical returns or estimate real-world loss odds.",
      csvReference,
    ],
  },
  efficient_frontier: {
    method:
      "Compare annualized historical return and volatility for 101 long-only weights of two assets.",
    limits: [
      twoAssetSource,
      "Weights run from 0% to 100% in one-point steps, with no shorting or leverage. Return and volatility use 252 sessions per year; Sharpe assumes a 0% risk-free rate.",
      "The model uses in-sample averages and covariance, without trading or rebalancing costs. The best historical weights are not a forecast or an allocation recommendation.",
    ],
  },
  pairs: {
    method:
      "Use a 20-close z-score of the log price ratio to take equal-dollar long or short spread positions.",
    limits: [
      twoAssetSource,
      "Enter below −2 or above +2 standard deviations; exit inside ±0.5. Signals use the previous shared close; paper equity starts at $10,000.",
      "A 10 bps charge applies on entry or exit. The daily equity multiplier is floored at 0.01 before costs; no cointegration test, daily rebalancing costs, or borrow fees are modeled.",
      "The signal table shows up to 12 matching events. Results are not saved to History.",
    ],
  },
  momentum_trading: {
    method:
      "Hold the asset when its trailing return is positive and otherwise hold cash.",
    limits: [
      dailySource,
      "Lookback: 2–500 sessions. Needs at least the lookback plus two daily closes, including the first possible fill.",
      dailyExecution,
      volTarget,
      csvReference,
      dailyComparison,
      recentTrades,
    ],
  },
  trend_following: {
    method:
      "Hold the asset when the signal close is above its rolling average and otherwise hold cash.",
    limits: [
      dailySource,
      "Lookback: 2–500 closes, including the signal close. Needs at least the lookback plus one close for the first possible fill.",
      dailyExecution,
      volTarget,
      csvReference,
      dailyComparison,
      recentTrades,
    ],
  },
  mean_reversion: {
    method:
      "Buy when the close has fallen far enough below its rolling mean and exit when it recovers to the mean or higher.",
    limits: [
      dailySource,
      "Lookback: 2–500 closes, including the signal close. Entry discount: 0.01–50%. Needs at least the lookback plus one daily close.",
      dailyExecution,
      volTarget,
      csvReference,
      dailyComparison,
      recentTrades,
    ],
  },
  breakout_trading: {
    method: "Buy above the previous range of closes and exit below that range.",
    limits: [
      dailySource,
      "Lookback: 2–500 closes before the signal close. Needs at least the lookback plus two daily closes, including the first possible fill.",
      dailyExecution,
      volTarget,
      csvReference,
      dailyComparison,
      recentTrades,
    ],
  },
  market_making: {
    method:
      "Generate repeatable synthetic market events and fill one share when a simulated trade crosses or touches a quote.",
    limits: [
      "Synthetic, not a historical backtest. No market feed, CSV, or key; starts at $10,000 cash.",
      "10–1,000 events; seed 0–4,294,967,295; 1–500 bps full spread; inventory cap of 1–50 shares in either direction; 0–100 bps commission per fill.",
      "Quotes use the previous midpoint. Buys need enough cash; final inventory is valued at the final midpoint, not liquidated.",
      "No queue position, latency, partial fills, market impact, or short-borrow costs are modeled.",
      recentTrades,
    ],
  },
  graham: {
    method:
      "Use the modified Graham formula to estimate per-share value and compare it with the submitted market price.",
    limits: [
      "Enter EPS, AAA bond yield, and reference price of at least 0.01 in the form; growth is limited to 0–30%. Yield is supplied manually.",
      grahamLookup,
      "Manual inputs need no market data provider. The sensitivity matrix varies growth and yield at fixed EPS; the estimate is for screening, not a price forecast.",
    ],
  },
  graham_strategy: {
    method:
      "Apply one fixed Graham estimate to historical closes, buying at a discount and exiting when price reaches that estimate.",
    limits: [
      dailySource,
      "At least three closes; positive EPS and AAA yield, 0–30% growth, and a 0–50% entry discount. The last observed close is the reference price.",
      "This applies current assumptions to earlier dates, with hindsight. It is a hypothetical test, not a point-in-time historical backtest.",
      dailyExecution,
      grahamLookup,
      csvReference,
    ],
  },
  option_pricing: {
    method:
      "Price European calls and puts per share with Black–Scholes–Merton and show sensitivities to the entered assumptions.",
    limits: [
      "Manual inputs need no market data provider. Spot and strike: $0.01–$1 billion; expiry: 1–3,650 calendar days; volatility: 0.01–500%; risk-free rate: −20% to 100%.",
      "The workspace holds dividend yield at 0%. The model assumes constant volatility and rates, a 365-day year, no fees, and exercise only at expiry.",
      "The chart samples spot prices from 70% to 130% of the strike. Theoretical prices hold time and volatility fixed; expiry payoffs exclude premium.",
      "These are model values, not market quotes. Prices and Greeks are per share; contract figures assume 100 shares.",
    ],
  },
} satisfies Record<string, WorkspaceLimit>;
