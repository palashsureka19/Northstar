"""Research models for validated daily closes and synthetic market events."""
from __future__ import annotations

import datetime as dt
import math
import random
import statistics

from strategies.risk_metrics import summarize_risk

Prices = list[tuple[dt.date, float]]


def _returns(prices: Prices) -> list[float]:
    if len(prices) < 31 or any(p <= 0 or not math.isfinite(p) for _, p in prices):
        raise ValueError("Analysis needs at least 31 finite positive daily closes")
    returns = [prices[i][1] / prices[i - 1][1] - 1 for i in range(1, len(prices))]
    if any(not math.isfinite(value) for value in returns):
        raise ValueError("Daily returns must be finite")
    return returns


def _percentile(values: list[float], fraction: float) -> float:
    ordered = sorted(values)
    position = fraction * (len(ordered) - 1)
    low = int(position)
    return ordered[low] + (ordered[min(low + 1, len(ordered) - 1)] - ordered[low]) * (position - low)


def monte_carlo(prices: Prices, paths: int = 500, horizon: int = 252) -> dict:
    """Bootstrap historical daily returns; results are scenarios, not forecasts."""
    returns = _returns(prices)
    if not 100 <= paths <= 2000 or not 5 <= horizon <= 504:
        raise ValueError("Choose 100–2000 paths and a 5–504 trading-day horizon")
    rng = random.Random(42)
    checkpoints = sorted({0, 1, horizon // 4, horizon // 2, 3 * horizon // 4, horizon})
    samples = {day: [] for day in checkpoints}
    trajectories = []
    for _ in range(paths):
        value = 10000.0
        trajectory = [value]
        samples[0].append(value)
        for day in range(1, horizon + 1):
            value *= 1 + rng.choice(returns)
            trajectory.append(round(value, 2))
            if day in samples:
                samples[day].append(value)
        trajectories.append(trajectory)
    fan = [{"day": day, "p5": round(_percentile(samples[day], .05), 2), "p50": round(_percentile(samples[day], .5), 2), "p95": round(_percentile(samples[day], .95), 2)} for day in checkpoints]
    terminal = samples[horizon]
    history = [{"date": day.isoformat(), "value": round(10000 * price / prices[-1][1], 2)} for day, price in prices]
    return {"method": "Historical daily-return bootstrap; illustrative, not a probability forecast", "paths": paths, "horizon": horizon, "starting_value": 10000, "history": history, "fan": fan, "trajectories": trajectories, "probability_of_loss": round(sum(value < 10000 for value in terminal) / paths, 4)}


def markov_regimes(prices: Prices) -> dict:
    """Estimate observed transitions between low/high 20-day volatility states."""
    returns = _returns(prices)
    if len(returns) < 60:
        raise ValueError("Regime analysis needs at least 61 daily closes")
    volatility = [statistics.stdev(returns[i - 20:i]) * math.sqrt(252) for i in range(20, len(returns) + 1)]
    threshold = statistics.median(volatility)
    states = [int(value > threshold) for value in volatility]
    counts = [[0, 0], [0, 0]]
    for previous, current in zip(states, states[1:]):
        counts[previous][current] += 1
    transitions = [[round(count / sum(row), 4) if sum(row) else 0 for count in row] for row in counts]
    regime_series = [{"date": prices[index + 20][0].isoformat(), "value": round(value, 4), "regime": "high" if states[index] else "low"} for index, value in enumerate(volatility)]
    return {"method": "Observed 20-day realized-volatility states; descriptive two-state Markov chain", "current_regime": "high volatility" if states[-1] else "low volatility", "current_volatility": round(volatility[-1], 4), "median_volatility": round(threshold, 4), "regime_series": regime_series, "state_days": {"low": states.count(0), "high": states.count(1)}, "transition_matrix": transitions, "state_order": ["low volatility", "high volatility"]}


def _aligned(first: Prices, second: Prices) -> list[tuple[dt.date, float, float]]:
    other = dict(second)
    aligned = [(day, price, other[day]) for day, price in first if day in other]
    if len(aligned) < 91:
        raise ValueError("Two-asset analysis needs at least 91 shared daily closes")
    if any(a <= 0 or b <= 0 or not math.isfinite(a * b) for _, a, b in aligned):
        raise ValueError("Two-asset prices must be finite positive numbers")
    return aligned


def efficient_frontier(first: Prices, second: Prices) -> dict:
    """Long-only two-asset allocation grid, with zero risk-free rate."""
    aligned = _aligned(first, second)
    a = [aligned[i][1] / aligned[i - 1][1] - 1 for i in range(1, len(aligned))]
    b = [aligned[i][2] / aligned[i - 1][2] - 1 for i in range(1, len(aligned))]
    mean_a, mean_b = statistics.fmean(a) * 252, statistics.fmean(b) * 252
    var_a, var_b = statistics.variance(a) * 252, statistics.variance(b) * 252
    cov = statistics.covariance(a, b) * 252
    curve = []
    for step in range(101):
        weight = step / 100
        ret = weight * mean_a + (1 - weight) * mean_b
        risk = math.sqrt(max(0, weight * weight * var_a + (1 - weight) ** 2 * var_b + 2 * weight * (1 - weight) * cov))
        curve.append({"weight_first": weight, "annual_return": round(ret, 4), "annual_volatility": round(risk, 4), "sharpe": round(ret / risk, 4) if risk else 0})
    return {"method": "Historical two-asset long-only allocation; 0% risk-free rate", "shared_bars": len(aligned), "from": aligned[0][0].isoformat(), "to": aligned[-1][0].isoformat(), "curve": curve, "minimum_volatility": min(curve, key=lambda point: point["annual_volatility"]), "maximum_sharpe": max(curve, key=lambda point: point["sharpe"])}


def pairs_trading(first: Prices, second: Prices, benchmark: list[dict] | None = None) -> dict:
    """Daily-close equal-dollar pair test using a past 20-day log-ratio z-score."""
    aligned = _aligned(first, second)
    spread = [math.log(a / aligned[0][1]) - math.log(b / aligned[0][2]) for _, a, b in aligned]
    position, value, peak, drawdown = 0, 10000.0, 10000.0, 0.0
    bankrupt = False
    equity, trades, closed_trade_returns, z_score_series = [{"date": aligned[0][0].isoformat(), "value": value}], [], [], []
    entry_value = 0.0
    for i in range(1, len(aligned)):
        a_return = aligned[i][1] / aligned[i - 1][1] - 1
        b_return = aligned[i][2] / aligned[i - 1][2] - 1
        # Floor gross to prevent account collapse to $0; the .5 leverage factor is
        # arbitrary and can cause gross ≤ 0 when return differences are large, which
        # triggers an irreversible bankruptcy state (value = 0 forever, −100% return).
        gross = max(1 + position * .5 * (a_return - b_return), 0.01)
        if gross <= 0 or not math.isfinite(gross):
            if position:
                closed_trade_returns.append(-1.0)
            value, position, bankrupt = 0.0, 0, True
        else:
            value *= gross
        if bankrupt:
            drawdown = -1.0
            equity.append({"date": aligned[i][0].isoformat(), "value": 0.0})
            continue
        if i >= 21:
            history = spread[i - 21:i - 1]
            stdev = statistics.stdev(history)
            z = (spread[i - 1] - statistics.fmean(history)) / stdev if stdev else 0
            z_score_series.append({"date": aligned[i][0].isoformat(), "value": round(z, 4)})
            target = position
            if position == 0:
                target = 1 if z < -2 else -1 if z > 2 else 0
            elif abs(z) < .5:
                target = 0
            if target != position:
                # shortcut: charge entry/exit costs without daily rebalance costs; upgrade before live use.
                value *= 1 - .001 * abs(target - position)
                if position:
                    closed_trade_returns.append(value / entry_value - 1)
                if target:
                    entry_value = value
                trades.append({"date": aligned[i][0].isoformat(), "side": "LONG SPREAD" if target == 1 else "SHORT SPREAD" if target == -1 else "EXIT", "z_score": round(z, 2), "spread_value": round(spread[i - 1], 4)})
                position = target
        peak = max(peak, value)
        drawdown = min(drawdown, value / peak - 1)
        equity.append({"date": aligned[i][0].isoformat(), "value": round(value, 2)})
    return {"method": "Equal-dollar log-ratio mean reversion, 20-day z-score, one-day signal lag, 10 bps per leg transition; no cointegration test", "shared_bars": len(aligned), "equity": equity, "z_score_series": z_score_series, "trades": trades, "metrics": {"total_return": round(value / 10000 - 1, 4), "max_drawdown": round(drawdown, 4), "trades": len(trades), "bankrupt": bankrupt}, "risk_metrics": summarize_risk(equity, closed_trade_returns, benchmark)}


def graham_valuation(eps: float, growth_percent: float, aaa_yield_percent: float, market_price: float) -> dict:
    """Modified Graham formula from explicit, current user-provided inputs."""
    values = (eps, growth_percent, aaa_yield_percent, market_price)
    if any(not math.isfinite(x) for x in values) or eps <= 0 or not 0 <= growth_percent <= 30 or aaa_yield_percent <= 0 or market_price <= 0:
        raise ValueError("Enter positive EPS, bond yield and market price; growth must be 0–30%")
    estimate = eps * (8.5 + 2 * growth_percent) * 4.4 / aaa_yield_percent
    if not math.isfinite(estimate):
        raise ValueError("Graham estimate exceeds the supported numeric range")
    return {"method": "Modified Graham formula using manually supplied EPS, growth, and AAA bond yield; screening estimate only", "estimated_value": round(estimate, 2), "market_price": market_price, "margin_of_safety": round(1 - market_price / estimate, 4)}


def graham_strategy(prices: Prices, estimated_value: float, threshold_percent: float = 10,
                    fee_bps: float = 5, slippage_bps: float = 5, benchmark: list[dict] | None = None) -> dict:
    """Explore a fixed valuation threshold with paper long positions or cash."""
    if len(prices) < 3 or any(not math.isfinite(price) or price <= 0 for _, price in prices) or any(prices[i][0] >= prices[i + 1][0] for i in range(len(prices) - 1)):
        raise ValueError("Strategy needs at least three ordered, unique dates with positive closes")
    if not math.isfinite(estimated_value) or estimated_value <= 0 or not math.isfinite(threshold_percent) or not 0 <= threshold_percent <= 50:
        raise ValueError("Use a positive estimated value and a 0–50% threshold")
    if any(not math.isfinite(cost) or not 0 <= cost <= 1000 for cost in (fee_bps, slippage_bps)):
        raise ValueError("Costs must be between 0 and 1000 basis points")

    buy_below = estimated_value * (1 - threshold_percent / 100)
    cost_rate = (fee_bps + slippage_bps) / 10000
    cash, shares, peak, drawdown = 10000.0, 0.0, 10000.0, 0.0
    bankrupt, equity, trades, closed_trade_returns = False, [], [], []
    entry_value = 0.0

    def target(signal_price: float, invested: bool) -> bool:
        return signal_price < (estimated_value if invested else buy_below)

    for i, (day, price) in enumerate(prices):
        value = cash + shares * price
        if value <= 0:
            if shares:
                closed_trade_returns.append(-1.0)
            bankrupt, cash, shares = True, 0.0, 0.0
        if not bankrupt and i:
            signal_price = prices[i - 1][1]
            invested = shares > 0
            desired = target(signal_price, invested)
            if desired != invested:
                cash += shares * price - shares * price * cost_rate
                shares = 0.0
                if invested:
                    closed_trade_returns.append(max(-1.0, cash / entry_value - 1))
                if cash <= 0:
                    bankrupt, cash = True, 0.0
                elif desired:
                    shares = cash / (price * (1 + cost_rate))
                    cash = 0.0
                entry_value = cash + shares * price if shares else 0.0
                trades.append({"date": day.isoformat(), "side": "LONG" if desired else "FLAT", "signal_price": round(signal_price, 4), "price": round(price, 4)})
        value = 0.0 if bankrupt else cash + shares * price
        peak = max(peak, value)
        drawdown = min(drawdown, value / peak - 1)
        equity.append({"date": day.isoformat(), "value": round(value, 2)})

    next_position = not bankrupt and target(prices[-1][1], shares > 0)
    return {
        "method": "Fixed Graham estimate; long or cash; prior-close signal, next-close paper execution",
        "assumptions": "Today's manually entered valuation is applied to every past date, so this is a hypothetical sandbox with hindsight, not a valid historical backtest. Buy below the discount threshold and sell to cash at or above the estimated value. Long positions can use all available equity; no shorting or leverage. No real orders are placed.",
        "estimated_value": round(estimated_value, 2),
        "threshold_percent": threshold_percent,
        "equity": equity,
        "trades": trades,
        "metrics": {"total_return": round(value / 10000 - 1, 4), "max_drawdown": round(drawdown, 4), "trades": len(trades), "bankrupt": bankrupt, "ending_value": round(value, 2)},
        "risk_metrics": summarize_risk(equity, closed_trade_returns, benchmark),
        "next_signal": "BANKRUPT" if bankrupt else "LONG" if next_position else "FLAT",
    }


def _execution_metrics(equity: list[dict], trades: list[dict]) -> dict:
    peak, drawdown = 10000.0, 0.0
    for point in equity:
        value = point["value"]
        peak = max(peak, value)
        drawdown = min(drawdown, value / peak - 1)
    ending = equity[-1]["value"]
    return {"total_return": round(ending / 10000 - 1, 4), "max_drawdown": round(drawdown, 4),
            "ending_value": ending, "trades": len(trades)}


def _above_computed_level(price: float, level: float) -> bool:
    # A mean or discount can round to either side of an exactly equal close.
    return price > level and not math.isclose(price, level, rel_tol=1e-15)


def daily_close_strategy(prices: Prices, kind: str, lookback: int, threshold_percent: float,
                         fee_bps: float, slippage_bps: float, vol_target_percent: float | None = None,
                         vol_lookback: int = 20) -> tuple[dict, list[float]]:
    """Execute long/cash targets from completed signals at the next available close."""
    if vol_target_percent is not None and (not math.isfinite(vol_target_percent) or not 1 <= vol_target_percent <= 500):
        raise ValueError("Volatility target must be 1–500% annualized")
    if type(vol_lookback) is not int or not 5 <= vol_lookback <= 500:
        raise ValueError("Volatility lookback must be a whole number from 5 to 500 closes")
    methods = {
        "momentum_trading": f"Long when the {lookback}-session trailing return is positive, otherwise cash.",
        "trend_following": f"Long above the {lookback}-close moving average, otherwise cash.",
        "mean_reversion": f"Buy at least {threshold_percent:g}% below the {lookback}-close mean; sell at or above the mean.",
        "breakout_trading": f"Buy above the prior {lookback}-close high; sell below the prior {lookback}-close low.",
    }
    uses_prior_window = kind in {"momentum_trading", "breakout_trading"}
    minimum = lookback + (2 if uses_prior_window else 1)
    if len(prices) < minimum:
        raise ValueError(f"Need at least {minimum} daily closes in this date range, including a close after the first possible signal.")
    if vol_target_percent is not None:
        minimum = max(minimum, vol_lookback + 2)
        if len(prices) < minimum:
            raise ValueError(f"Volatility targeting needs at least {minimum} daily closes before the first possible fill")

    closes = [price for _, price in prices]
    cost_rate = (fee_bps + slippage_bps) / 10000
    cash, shares, entry_cash = 10000.0, 0.0, 0.0
    equity, trades, closed_returns, exposure = [], [], [], []
    for i, (day, price) in enumerate(prices):
        if i >= minimum - 1:
            invested = shares > 0
            signal = closes[i - 1]
            if kind == "momentum_trading":
                target = signal > closes[i - lookback - 1]
            elif kind == "breakout_trading":
                prior = closes[i - lookback - 1:i - 1]
                target = signal >= min(prior) if invested else signal > max(prior)
            else:
                mean = statistics.fmean(closes[i - lookback:i])
                if kind == "trend_following":
                    target = _above_computed_level(signal, mean)
                elif invested:
                    target = _above_computed_level(mean, signal)
                else:
                    target = not _above_computed_level(signal, mean * (1 - threshold_percent / 100))
            if target != invested:
                if target:
                    weight = 1.0
                    if vol_target_percent is not None:
                        window = closes[max(0, i - vol_lookback - 1):i]
                        if i - vol_lookback - 1 < 0 or len(window) < vol_lookback + 1:
                            raise ValueError("Volatility targeting needs more closes before the first fill; raise the start date or shorten the lookback")
                        realized = statistics.stdev([window[n] / window[n - 1] - 1 for n in range(1, len(window))]) * math.sqrt(252) * 100
                        weight = 1.0 if realized == 0 else min(1.0, vol_target_percent / realized)
                    entry_cash = cash
                    spent = cash * weight
                    shares, cash = spent / (1 + cost_rate) / price, cash - spent
                else:
                    cash, shares = cash + shares * price * (1 - cost_rate), 0.0
                    closed_returns.append(0.0 if math.isclose(cash, entry_cash, rel_tol=1e-15) else cash / entry_cash - 1)
                trades.append({"date": day.isoformat(), "signal_date": prices[i - 1][0].isoformat(),
                               "side": "BUY" if target else "SELL", "price": price})
        value = cash + shares * price
        if not math.isfinite(value) or value <= 0:
            raise ValueError("Prices produce an equity value outside the supported numeric range")
        equity.append({"date": day.isoformat(), "value": round(value, 2)})
        exposure.append({"date": day.isoformat(), "value": round(shares * price / value, 4) if value else 0.0})

    return {
        "method": f"{methods[kind]} Long or cash only. Fills at the next available close, with "
                  f"{fee_bps:g} bps commission and {slippage_bps:g} bps slippage per side. Open positions are not liquidated at the end."
                  + (f" Volatility targeting scales each entry to a {vol_target_percent:g}% annualized target from the lagged {vol_lookback}-close realized volatility, capped at 100% exposure; it does not rebalance within a holding." if vol_target_percent is not None else ""),
        "equity": equity, "trades": trades, "metrics": _execution_metrics(equity, trades), "exposure": exposure,
    }, closed_returns


def market_making(events: int, seed: int, spread_bps: float, max_inventory: int, fee_bps: float) -> dict:
    """Post one-unit quotes around the previous synthetic mid; fill on a crossing print."""
    rng = random.Random(seed)
    cash, mid, inventory, total_fees = 10000.0, 100.0, 0, 0.0
    half_spread, fee_rate = spread_bps / 20000, fee_bps / 10000
    equity = [{"event": 0, "value": cash, "mid": mid, "inventory": inventory}]
    trades = []
    for event in range(1, events + 1):
        bid, ask = mid * (1 - half_spread), mid * (1 + half_spread)
        mid = 100 + (mid - 100) * .98 + rng.uniform(-.10, .10)
        buyer = rng.random() < .5
        offset = rng.uniform(0, .003)
        trade_price = mid * (1 + offset if buyer else 1 - offset)
        units, price = 0, 0.0
        if buyer and trade_price >= ask and inventory > -max_inventory:
            units, price = -1, ask
        elif not buyer and trade_price <= bid and inventory < max_inventory and cash >= bid * (1 + fee_rate):
            units, price = 1, bid
        if units:
            fee = price * fee_rate
            inventory += units
            cash -= units * price + fee
            total_fees += fee
            trades.append({"event": event, "side": "BUY" if units > 0 else "SELL",
                           "price": price, "trade_price": trade_price, "fee": fee, "inventory": inventory})
        equity.append({"event": event, "value": round(cash + inventory * mid, 2), "mid": mid, "inventory": inventory})

    return {
        "synthetic": True, "seed": seed, "max_inventory": max_inventory, "ending_inventory": inventory,
        "total_fees": total_fees, "equity": equity, "trades": trades, "metrics": _execution_metrics(equity, trades),
        "method": "Synthetic simulation — not a historical backtest. Quotes use the previous event’s midpoint. "
                  "A seller at or below the bid triggers a buy; a buyer at or above the ask triggers a sell. "
                  "At most one share fills at the quoted price, subject to the inventory cap and available cash for buys. "
                  "Equity is cash plus signed inventory at the new midpoint. The model omits queue position, latency, "
                  "partial fills, market impact, and short-borrow costs.",
    }
