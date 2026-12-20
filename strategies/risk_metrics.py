"""Risk measures for daily paper equity curves and realized round trips."""

from __future__ import annotations

import math
import statistics


def closed_returns_from_orders(
    equity: list[dict], trades: list[dict], entry_sides: set[str], exit_sides: set[str]
) -> list[float]:
    """Derive round-trip returns for flat→entry→exit logs without direct reversals."""
    _daily_returns(equity)
    values = [float(point["value"]) for point in equity]
    day_index = {point["date"]: index for index, point in enumerate(equity)}
    entry_value = None
    closed = []
    previous_trade_day = -1
    for trade in trades:
        if trade["date"] not in day_index:
            raise ValueError("Trades must occur on equity dates")
        index = day_index[trade["date"]]
        if index <= previous_trade_day:
            raise ValueError("Trade dates must increase and occur on equity dates")
        previous_trade_day = index
        if trade["side"] in entry_sides:
            if entry_value is not None or index == 0 or values[index - 1] <= 0:
                raise ValueError("Direct reversals or first-day entries need engine-recorded trade returns")
            entry_value = values[index - 1]
        elif trade["side"] in exit_sides:
            if entry_value is None:
                raise ValueError("Exit has no matching entry")
            closed.append(values[index] / entry_value - 1)
            entry_value = None
        else:
            raise ValueError("Unknown trade side")
    return closed


def _daily_returns(points: list[dict]) -> dict[str, float]:
    values: dict[str, float] = {}
    previous = None
    previous_date = None
    for point in points:
        date, value = point["date"], float(point["value"])
        if not math.isfinite(value) or value < 0 or previous_date is not None and date <= previous_date:
            raise ValueError("Equity points need ordered unique dates and finite nonnegative values")
        if previous is not None and previous > 0:
            values[date] = value / previous - 1
        previous, previous_date = value, date
    return values


def summarize_risk(
    equity: list[dict],
    closed_trade_returns: list[float] | None = None,
    benchmark: list[dict] | None = None,
    risk_free_rate: float = 0.0,
    *,
    match_sessions: bool = False,
) -> dict:
    """Return decimal ratios. Trades are realized entry-to-exit returns, not order counts.

    Sharpe and Sortino annualize daily excess returns using 252 trading days.
    Treynor uses arithmetic annual excess return divided by aligned benchmark beta.
    With match_sessions, benchmark metrics use only intervals with the same
    consecutive close dates in both series. Undefined ratios are None.
    """
    if not math.isfinite(risk_free_rate) or risk_free_rate <= -1:
        raise ValueError("Risk-free rate must be finite and greater than -100%")
    daily = _daily_returns(equity)
    if not daily:
        raise ValueError("Risk metrics need at least two equity points")
    rf_daily = (1 + risk_free_rate) ** (1 / 252) - 1
    excess = [value - rf_daily for value in daily.values()]
    annual_excess = statistics.fmean(excess) * 252
    volatility = statistics.stdev(excess) * math.sqrt(252) if len(excess) > 1 else 0
    downside = math.sqrt(statistics.fmean(min(value, 0) ** 2 for value in excess)) * math.sqrt(252)
    sharpe = annual_excess / volatility if volatility > 1e-12 else None
    sortino = annual_excess / downside if downside > 1e-12 else None

    beta = treynor = None
    if benchmark is not None:
        reference_daily = _daily_returns(benchmark)
        if match_sessions:
            prior_reference = {point["date"]: prior["date"] for prior, point in zip(benchmark, benchmark[1:])}
            dates = [point["date"] for point in equity]
            matched = [day for prior, day in zip(dates, dates[1:])
                       if prior_reference.get(day) == prior and day in daily and day in reference_daily]
            portfolio_returns = [daily[day] for day in matched]
            benchmark_returns = [reference_daily[day] for day in matched]
        else:
            portfolio_values = {point["date"]: float(point["value"]) for point in equity}
            reference_values = {point["date"]: float(point["value"]) for point in benchmark}
            shared = sorted(set(portfolio_values) & set(reference_values))
            if len(shared) >= 4:
                portfolio_returns = [portfolio_values[day] / portfolio_values[prior] - 1 for prior, day in zip(shared, shared[1:]) if portfolio_values[prior] > 0 and reference_values[prior] > 0]
                benchmark_returns = [reference_values[day] / reference_values[prior] - 1 for prior, day in zip(shared, shared[1:]) if portfolio_values[prior] > 0 and reference_values[prior] > 0]
            else:
                portfolio_returns = benchmark_returns = []
        if len(benchmark_returns) >= 3:
            variance = statistics.variance(benchmark_returns)
            if variance > 1e-12:
                beta = statistics.covariance(portfolio_returns, benchmark_returns) / variance
                if abs(beta) > 1e-9:
                    aligned_excess = statistics.fmean(value - rf_daily for value in portfolio_returns) * 252
                    treynor = aligned_excess / beta

    trades = [] if closed_trade_returns is None else closed_trade_returns
    if any(not math.isfinite(value) or value < -1 for value in trades):
        raise ValueError("Closed trade returns must be finite decimal returns of at least -100%")
    gains = [value for value in trades if value > 0]
    losses = [value for value in trades if value < 0]
    risk_reward = statistics.fmean(gains) / abs(statistics.fmean(losses)) if gains and losses else None
    return {
        "closed_trades": len(trades),
        "win_rate": round(len(gains) / len(trades), 4) if trades else None,
        "risk_reward": round(risk_reward, 4) if risk_reward is not None else None,
        "sharpe": round(sharpe, 4) if sharpe is not None else None,
        "sortino": round(sortino, 4) if sortino is not None else None,
        "beta": round(beta, 4) if beta is not None else None,
        "treynor": round(treynor, 4) if treynor is not None else None,
    }
