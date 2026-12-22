"""A small local paper-trading dashboard and daily SMA crossover backtest."""
from __future__ import annotations

import csv
import datetime as dt
import io
import json
import math
import os
import sqlite3
import statistics
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from contextlib import closing
from decimal import Decimal, InvalidOperation
from fractions import Fraction
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from backend import daily_prices
from strategies import intraday_map
import strategies
from backend import market_watch
from backend import yahoo_fundamentals
from strategies.options_model import price_option
from strategies.risk_metrics import summarize_risk

ROOT = Path(__file__).resolve().parents[1]
DB = ROOT / "trading_sim.sqlite3"
LOCK = threading.Lock()
DAILY_LOOKBACKS = {"momentum_trading": 20, "trend_following": 50, "mean_reversion": 20, "breakout_trading": 20}


def prices_from_csv(data: str) -> list[tuple[dt.date, float]]:
    if data.lstrip().lower().startswith("<!doctype html"):
        raise ValueError("Data provider returned an HTML browser-verification page; import CSV with date and close columns.")
    rows = csv.DictReader(io.StringIO(data), strict=True)
    result = []
    try:
        fieldnames = rows.fieldnames or ()
        names = {x.strip().lower(): x for x in fieldnames}
        if not {"date", "close"}.issubset(names) or len(names) != len(fieldnames):
            raise ValueError("CSV must contain date and close columns without duplicate headers")
        for row in rows:
            if None in row or not row[names["date"]] or not row[names["close"]]:
                raise ValueError("Each CSV row needs a date and close")
            day = dt.date.fromisoformat(row[names["date"]].strip())
            close = float(row[names["close"]])
            if close <= 0 or not math.isfinite(close):
                raise ValueError("Closing prices must be finite positive numbers")
            result.append((day, close))
    except csv.Error as exc:
        raise ValueError(f"Malformed CSV: {exc}") from None
    result.sort()
    if len(result) < 3 or len({d for d, _ in result}) != len(result):
        raise ValueError("Need at least three rows with unique dates")
    return result


def twelve_data_api_key() -> str:
    key = os.environ.get("TWELVEDATA_API_KEY", "")
    if key or os.environ.get("VERCEL") == "1":
        return key
    try:
        lines = (ROOT / ".env").read_text(encoding="utf-8-sig").splitlines()
    except FileNotFoundError:
        return ""
    for line in lines:
        name, separator, value = line.partition("=")
        if separator and name.strip() == "TWELVEDATA_API_KEY":
            return value.strip().strip("\"'")
    return ""


def fetch_twelve_data(symbol: str, start: dt.date, end: dt.date, api_key: str) -> list[tuple[dt.date, float]]:
    """Compatibility adapter; production batch validation also checks provider metadata."""
    rows = daily_prices.read_twelve_data(symbol, start, end, api_key)
    clipped = daily_prices.DailySeries(((day, close) for day, close in rows if start <= day <= end), rows.metadata)
    if len(clipped) < 3 or len({day for day, _ in clipped}) != len(clipped) or any(not math.isfinite(close) or close <= 0 for _, close in clipped):
        raise ValueError("Twelve Data returned invalid or fewer than three daily prices")
    return clipped


def daily_history(symbols, start, end, data, minimum_rows=3):
    return daily_prices.load(symbols, start, end, market=data.get("market"), currency=data.get("currency"),
                             api_key=twelve_data_api_key, minimum_rows=minimum_rows, twelve_fetch=fetch_twelve_data)


def imported_metadata(data, prices):
    metadata = {"provider": "csv", "price_basis": "as_imported", "as_of": prices[-1][0].isoformat(), "fallback": False, "stale": False}
    if "market" in data:
        market = daily_prices.market_code(data["market"])
        metadata.update(market=market, currency=daily_prices.validate_currency(data.get("currency"), market), currency_basis="user_declared")
    return metadata


def backtest(prices: list[tuple[dt.date, float]], fast: int, slow: int, fee_bps: float, slip_bps: float,
             benchmark: list[dict] | None = None, *, capital: float = 10000,
             evaluation_start: int | None = None, include_details: bool = False) -> dict:
    if type(fast) is not int or type(slow) is not int or not 1 <= fast < slow < len(prices):
        raise ValueError("Choose windows where 1 ≤ fast < slow < available price rows")
    if any(type(cost) not in (int, float) or not 0 <= cost <= 1000 for cost in (fee_bps, slip_bps)):
        raise ValueError("Costs must be between 0 and 1000 basis points")
    if type(capital) not in (int, float) or not 1 <= capital <= 1e9:
        raise ValueError("Capital must be between 1 and 1,000,000,000")
    exact_cost_rate = (Fraction(str(fee_bps)) + Fraction(str(slip_bps))) / 10000
    cost_rate = float(exact_cost_rate)
    closes = [price for _, price in prices]
    cash, shares = float(capital), 0.0
    equity, daily_returns, trades, price_series, round_trips = [], [], [], [], []
    previous_equity, peak, drawdown, held_intervals = cash, cash, 0.0, 0
    start = evaluation_start or 0
    for i in range(start, len(prices)):
        day, price = prices[i]
        date = day.isoformat()
        # Trade using completed windows, not the close that fills the order.
        fast_sma = statistics.fmean(closes[i-fast:i]) if i >= fast else None
        slow_sma = statistics.fmean(closes[i-slow:i]) if i >= slow else None
        price_series.append({"date": date, "value": price, "fast_sma": fast_sma, "slow_sma": slow_sma})
        invested = shares > 0
        if invested:
            low, high = min(low, price), max(high, price)
        if slow_sma is not None:
            target = fast_sma > slow_sma
            if target != invested:
                if target:
                    entry_day, entry_price, entry_cash = day, price, cash
                    low = high = price
                    shares, cash = (cash / price) / (1 + cost_rate), 0.0
                else:
                    # Settle from decimal quotes so mathematical break-even trades stay neutral.
                    exit_credit = Fraction(str(price)) * (1 - exact_cost_rate)
                    entry_debit = Fraction(str(entry_price)) * (1 + exact_cost_rate)
                    exit_multiple = exit_credit / entry_debit
                    net_return = float(exit_multiple - 1)
                    cash = entry_cash * float(exit_multiple)
                    entry_cost = shares * entry_price * cost_rate
                    exit_cost = shares * price * cost_rate
                    round_trips.append({
                        "entry_date": entry_day.isoformat(), "exit_date": date,
                        "entry_price": entry_price, "exit_price": price, "shares": shares,
                        "costs": entry_cost + exit_cost, "net_pnl": entry_cash * net_return,
                        "net_return": net_return, "holding_days": (day - entry_day).days,
                        "mae": low / entry_price - 1, "mfe": high / entry_price - 1,
                    })
                    shares = 0.0
                trades.append({"date": date, "side": "BUY" if target else "SELL", "price": round(price, 4)})
        if shares > 0 and i < len(prices) - 1:
            held_intervals += 1
        value = cash + shares * price
        if not math.isfinite(value) or value <= 0:
            raise ValueError("Closing prices make SMA equity go out of range")
        equity.append({"date": date, "value": value})
        if i:
            daily_returns.append(value / previous_equity - 1)
        previous_equity = value
        peak = max(peak, value)
        drawdown = min(drawdown, value / peak - 1)
    growth = value / capital
    if evaluation_start is not None:
        result = {'total_return': growth - 1, 'max_drawdown': drawdown, 'trades': len(trades),
                  'values': [point['value'] for point in equity], 'slippage': slip_bps}
        if include_details:
            result.update(fills=trades, round_trips=round_trips)
        return result
    years = max((prices[-1][0] - prices[0][0]).days / 365.25, 1 / 252)
    risk = summarize_risk(equity, [trip["net_return"] for trip in round_trips], benchmark, match_sessions=True)
    return {
        "metrics": {
            "total_return": round(growth - 1, 4), "annualized_return": round(growth ** (1 / years) - 1, 4),
            "volatility": round(statistics.stdev(daily_returns) * math.sqrt(252), 4),
            "sharpe": round(risk["sharpe"] or 0.0, 2), "max_drawdown": round(drawdown, 4),
            "trades": len(trades), "exposure": held_intervals / (len(prices) - 1),
        },
        "risk_metrics": risk, "equity": [{"date": p["date"], "value": round(p["value"], 2)} for p in equity],
        "price_series": price_series, "trades": trades, "round_trips": round_trips,
    }


def init_db() -> None:
    with closing(sqlite3.connect(DB)) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY, created TEXT NOT NULL, ticker TEXT NOT NULL, source TEXT NOT NULL, result TEXT NOT NULL)")


def save_run(ticker: str, source: str, result: dict) -> None:
    with LOCK, closing(sqlite3.connect(DB)) as db, db:
        db.execute("INSERT INTO runs(created,ticker,source,result) VALUES(?,?,?,?)", (dt.datetime.now().isoformat(timespec="seconds"), ticker, source, json.dumps(result)))


def recent_runs() -> list[dict]:
    with LOCK, closing(sqlite3.connect(DB)) as db:
        rows = []
        for row in db.execute("SELECT id,created,ticker,source,result FROM runs ORDER BY id DESC LIMIT 12"):
            snapshot = json.loads(row[4])
            item = {"id": row[0], "created": row[1], "ticker": row[2], "source": row[3], "metrics": snapshot["result"]["metrics"]}
            item.update({key: snapshot[key] for key in ("market", "currency", "provider", "fallback", "as_of", "stale", "fetched_at", "stale_since", "price_basis") if key in snapshot})
            rows.append(item)
        return rows

def saved_run(run_id: int) -> dict | None:
    with LOCK, closing(sqlite3.connect(DB)) as db:
        row = db.execute("SELECT result FROM runs WHERE id = ?", (run_id,)).fetchone()
        return json.loads(row[0]) if row else None


def ticker_symbol(raw: object, label: str, *, optional: bool = False) -> str:
    if isinstance(raw, str):
        symbol = raw.strip().upper()
        if (optional and not symbol) or (symbol.isascii() and symbol.replace(".", "").replace("-", "").isalnum()):
            return symbol
    raise ValueError(f"{label} may contain letters, numbers, dots, and dashes")


def date_range(data: dict) -> tuple[dt.date, dt.date]:
    start, end = dt.date.fromisoformat(data["start"]), dt.date.fromisoformat(data["end"])
    if start >= end or end > dt.date.today():
        raise ValueError("Choose a valid past date range")
    return start, end


def csv_series(data: dict, field: str, start: dt.date, end: dt.date) -> list[tuple[dt.date, float]] | None:
    if field not in data:
        return None
    raw = data[field]
    label = "Benchmark CSV" if field == "benchmark_csv" else "CSV"
    if not isinstance(raw, str) or not raw.strip():
        raise ValueError(f"{label} must contain daily date and close rows; omit it to use a provider")
    try:
        return [(day, close) for day, close in prices_from_csv(raw.strip()) if start <= day <= end]
    except ValueError as exc:
        raise ValueError(f"{label}: {exc}") from None


def benchmark_request(data: dict, start: dt.date, end: dt.date, default: str) -> tuple[str, list[tuple[dt.date, float]] | None]:
    imported = csv_series(data, "benchmark_csv", start, end)
    symbol = ticker_symbol(data.get("benchmark_ticker", "" if imported is not None else default), "Benchmark ticker", optional=True)
    if imported is not None and len(imported) < 4:
        raise ValueError("Benchmark needs at least four daily prices in this date range")
    return symbol, imported


def benchmark_points(symbol: str, imported: list[tuple[dt.date, float]] | None, start: dt.date, end: dt.date,
                     available: dict[str, list[tuple[dt.date, float]]] | None = None, *, metadata_out: dict | None = None, request_data: dict | None = None) -> tuple[list[dict] | None, str | None, str | None]:
    def points(prices):
        return [{"date": day.isoformat(), "value": price} for day, price in prices if start <= day <= end]

    if imported is not None:
        return points(imported), f"{symbol or 'Benchmark'} (CSV)", "csv"
    if not symbol:
        return None, None, None
    if available is not None and symbol in available:
        return points(available[symbol]), symbol, "primary"
    batch = daily_history([symbol], start, end, request_data or {}, 4)
    if metadata_out is not None:
        metadata_out.update(batch.metadata)
    return points(batch.series[symbol]), symbol, batch.metadata["provider"]


def buy_hold(prices: list[tuple[dt.date, float]], label: str, *, capital: float = 10000) -> dict:
    if len(prices) < 2:
        raise ValueError(f"{label} needs at least two shared daily prices for comparison")
    first = prices[0][1]
    equity = [{"date": day.isoformat(), "value": round(capital * (price / first), 2)} for day, price in prices]
    return {"label": label, "equity": equity, "total_return": round(prices[-1][1] / first - 1, 4)}


def comparisons(prices: list[tuple[dt.date, float]], benchmark: list[dict] | None, benchmark_symbol: str | None,
                target_label: str, *, capital: float = 10000, reference_label: str | None = None) -> list[dict]:
    if benchmark is None:
        return [buy_hold(prices, f"{target_label} buy-and-hold", capital=capital)]
    target_values = {day.isoformat(): value for day, value in prices}
    reference_values = {point["date"]: point["value"] for point in benchmark}
    shared_dates = sorted(set(target_values) & set(reference_values))
    if len(shared_dates) < 2:
        raise ValueError("Benchmark has fewer than two overlapping closes for this date range")
    shared_target = [(dt.date.fromisoformat(day), target_values[day]) for day in shared_dates]
    shared_reference = [(dt.date.fromisoformat(day), reference_values[day]) for day in shared_dates]
    target = buy_hold(shared_target, f"{target_label} buy-and-hold", capital=capital)
    reference = buy_hold(shared_reference, reference_label or f"{benchmark_symbol} buy-and-hold", capital=capital)
    return [target, reference]


def _analysis_number(data: dict, key: str, label: str, default: float | None, minimum: float, maximum: float,
                     *, whole: bool = False) -> float:
    raw = data.get(key, default)
    try:
        if isinstance(raw, (str, Decimal)):
            value = Decimal(raw)
            lower, upper = Decimal(str(minimum)), Decimal(str(maximum))
        elif type(raw) in (int, float):
            value = raw
            lower, upper = minimum, maximum
        else:
            raise ValueError
        if lower <= value <= upper and (not whole or value == int(value)):
            return float(value)
    except (InvalidOperation, ValueError, OverflowError):
        pass
    constraint = "a whole number" if whole else "a number"
    raise ValueError(f"{label} must be {constraint} between {minimum:g} and {maximum:g}")


def run_sma(data: dict) -> dict:
    if not isinstance(data, dict):
        raise ValueError("Expected a JSON object")
    if data.get("kind", "sma") != "sma":
        raise ValueError("Only SMA crossover runs are saved via /api/run")
    market = daily_prices.market_code(data.get("market"))
    daily_prices.validate_currency(data.get("currency"), market)
    ticker = ticker_symbol(data.get("ticker"), "Ticker")
    start, end = date_range(data)
    max_window = (end - start).days
    fast = int(_analysis_number(data, "fast", "Fast window", None, 1, max_window, whole=True))
    slow = int(_analysis_number(data, "slow", "Slow window", None, 2, max_window, whole=True))
    if fast >= slow:
        raise ValueError("Choose windows where fast is smaller than slow")
    fee = _analysis_number(data, "fee", "Commission", None, 0, 1000)
    slip = _analysis_number(data, "slippage", "Slippage", None, 0, 1000)
    capital = _analysis_number(data, "capital", "Capital", 10000, 1, 1e9)
    include_grid = data.get("include_grid", False)
    if type(include_grid) is not bool:
        raise ValueError("include_grid must be a JSON boolean")
    imported = csv_series(data, "csv", start, end)
    ref_ticker, ref_csv = benchmark_request(data, start, end, "" if imported is not None else ("NIFTY50" if market == "IN" else "SPY"))
    if ref_csv is None and ref_ticker not in ("", ticker) and max_window + 1 < 4:
        raise ValueError("Benchmark needs at least four daily prices in this date range")
    if imported is not None:
        prices, source = imported, "CSV import"
        metadata, available = imported_metadata(data, prices), {ticker: prices}
    else:
        names = list(dict.fromkeys([ticker] + ([ref_ticker] if ref_ticker and ref_csv is None else [])))
        batch = daily_history(names, start, end, data, max(slow + 1, 4 if ref_ticker and ref_ticker != ticker and ref_csv is None else 3))
        metadata, available = batch.metadata, batch.series
        prices, source = available[ticker], metadata["source"]
    if slow >= len(prices):
        raise ValueError("Choose windows where slow is smaller than available price rows")
    reference_metadata = {}
    benchmark, reference, ref_source = benchmark_points(ref_ticker, ref_csv, start, end, available, metadata_out=reference_metadata, request_data=data)
    if imported is None and ref_ticker and ref_ticker != ticker and ref_csv is None:
        ref_source = metadata["provider"]
    if reference_metadata:
        metadata["benchmark_data"] = reference_metadata
    result = backtest(prices, fast, slow, fee, slip, benchmark, capital=capital)
    result["benchmark"] = reference
    result["comparisons"] = comparisons(
        prices, None if ref_source == "primary" else benchmark, reference, ticker,
        capital=capital, reference_label=reference if ref_source == "csv" else None,
    )
    if include_grid and len(prices) <= 5000:
        fast_windows, slow_windows = [10, 15, 20, 30, 50], [40, 50, 100, 150, 200]
        cells = []
        for f in fast_windows:
            for s in slow_windows:
                if f < s < len(prices):
                    cell = result if (f, s) == (fast, slow) else backtest(prices, f, s, fee, slip, capital=capital)
                    cells.append({"fast": f, "slow": s, "total_return": cell["metrics"]["total_return"],
                                  "sharpe": cell["risk_metrics"]["sharpe"]})
        if cells:
            result["sensitivity"] = {"fast": fast_windows, "slow": slow_windows, "cells": cells}
    return {
        "ticker": ticker, "fast": fast, "slow": slow, "from": prices[0][0].isoformat(), "to": prices[-1][0].isoformat(),
        **metadata, "source": source, "result": result,
        "parameters": {"start": start.isoformat(), "end": end.isoformat(), "capital": capital, "fee": fee,
                       "slippage": slip, "benchmark_ticker": ref_ticker or None, "benchmark_source": ref_source},
    }


FIVE_V1_SESSIONS = 180


def _five_v1_prices() -> list[tuple[dt.date, float]]:
    start = dt.date(2024, 1, 1)
    return [(start + dt.timedelta(days=i), 100 + 12 * math.sin(i / 5.5) + 6 * math.sin(i / 2.1) + i * .08)
            for i in range(FIVE_V1_SESSIONS)]


def five_v1(data: dict) -> dict:
    """Synthetic five-strategy case. Slippage is the only interactive input."""
    slip = _analysis_number(data, 'slippage', 'Slippage', 5, 0, 100, whole=True)
    fee = 5
    prices = _five_v1_prices()
    dates = [day.isoformat() for day, _ in prices]

    def summary(label: str, equity: list[dict], fills: int, cost_bps: int) -> dict:
        values = [point['value'] for point in equity]
        peak, drawdown = 10000.0, 0.0
        for value in values:
            peak = max(peak, value)
            drawdown = min(drawdown, value / peak - 1)
        return {'label': label, 'values': values, 'total_return': values[-1] / 10000 - 1,
                'max_drawdown': drawdown, 'fills': fills, 'cost_bps': cost_bps}

    # The comparison baseline keeps its own fixed 5 bps per side so only the
    # strategies move when the slippage experiment changes.
    baseline_rate = (fee + 5) / 10000
    first = prices[0][1]
    benchmark = [{'date': day, 'value': round(10000 / (1 + baseline_rate) * price / first, 2)}
                 for day, price in prices]
    rows = [summary('Synthetic index buy & hold', benchmark, 1, int(fee + 5))]
    sma = backtest(prices, 5, 20, fee, slip, capital=10000)
    rows.append(summary('SMA crossover 5/20', sma['equity'], sma['metrics']['trades'], int(fee + slip)))
    for label, kind, lookback, threshold in (
            ('Momentum 5', 'momentum_trading', 5, 0),
            ('Trend following 10', 'trend_following', 10, 0),
            ('Mean reversion 10', 'mean_reversion', 10, 3),
            ('Breakout 10', 'breakout_trading', 10, 0)):
        result, _ = strategies.daily_close_strategy(prices, kind, lookback, threshold, fee, slip)
        rows.append(summary(label, result['equity'], len(result['trades']), int(fee + slip)))
    return {'synthetic': True, 'dates': dates, 'slippage': slip, 'fee_bps': fee, 'rows': rows,
            'source': 'Synthetic closing prices from a fixed formula; not market data.',
            'assumptions': ('Strategies start at $10,000 in cash on the first date and fill at the next '
                            'available close. The benchmark buys on the first close and pays 10 bps; '
                            'strategy commission stays 5 bps and only slippage follows the experiment. '
                            'Open positions are marked at the final close.')}


def strategy_lab(data: dict) -> dict:
    """Score a frozen primary price series. No provider access or persistence."""
    text = data.get('csv')
    if not isinstance(text, str) or not text.strip():
        raise ValueError('Strategy Lab needs the recorded daily prices')
    prices = prices_from_csv(text)
    if not 120 <= len(prices) <= 5000 or prices[-1][0] > dt.date.today():
        raise ValueError('Use 120–5,000 historical closes for Strategy Lab')
    fee = _analysis_number(data, 'fee', 'Commission', None, 0, 1000)
    slip = _analysis_number(data, 'slippage', 'Slippage', None, 0, 1000)
    capital = _analysis_number(data, 'capital', 'Capital', None, 1, 1e9)
    alternate = slip + 20 if slip <= 980 else slip - 20
    entry_rate = float((Fraction(str(fee)) + Fraction(str(slip))) / 10000)
    windows = [(f, s) for f in range(5, 41, 5) for s in range(20, 101, 10) if f < s]
    warmup = max(s for _, s in windows)
    split = warmup + (len(prices) - warmup) * 7 // 10
    training = prices[:split]
    cells = []
    if 'fast' in data or 'slow' in data:
        fast = int(_analysis_number(data, 'fast', 'Fast', None, 5, 40, whole=True))
        slow = int(_analysis_number(data, 'slow', 'Slow', None, 20, 100, whole=True))
        if (fast, slow) not in windows:
            raise ValueError('Select a valid fast/slow cell')
    else:
        passive = training[-1][1] / training[warmup][1] / (1 + entry_rate) - 1
        for f, s in windows:
            result = backtest(training, f, s, fee, slip, capital=capital, evaluation_start=warmup)
            del result['values']
            cells.append({'fast': f, 'slow': s, 'excess': result['total_return'] - passive, **result})
        leader = max(cells, key=lambda cell: cell['excess'])
        fast, slow = leader['fast'], leader['slow']

    def period(rows):
        evaluation = rows[warmup:]
        passive = [capital / (1 + entry_rate) * (price / evaluation[0][1]) for _, price in evaluation]
        peak, drawdown = capital, 0.0
        for value in passive:
            peak = max(peak, value)
            drawdown = min(drawdown, value / peak - 1)
        return {
            'dates': [day.isoformat() for day, _ in evaluation],
            'passive': passive,
            'passive_stats': {'total_return': passive[-1] / capital - 1,
                              'max_drawdown': drawdown, 'trades': 1},
            'base': backtest(rows, fast, slow, fee, slip, capital=capital, evaluation_start=warmup),
            'stress': backtest(rows, fast, slow, fee, alternate, capital=capital, evaluation_start=warmup),
        }

    return {'cells': cells, 'window_count': len(windows), 'selected': {'fast': fast, 'slow': slow},
            'train': period(training), 'holdout': period(prices[split-warmup:])}


def analyze(data: dict) -> dict:
    if not isinstance(data, dict):
        raise ValueError("Expected a JSON object")
    kind = data.get("kind")
    if not isinstance(kind, str):
        raise ValueError("Choose a supported analysis")
    if kind == 'correlation_galaxy':
        from backend.correlation_galaxy import analyze_galaxy
        return {'kind': kind, 'result': analyze_galaxy(data)}
    if kind == 'five_v1':
        return {'kind': kind, 'source': 'Synthetic daily closes', 'result': five_v1(data)}
    if kind == 'strategy_lab':
        return {'kind': kind, 'source': 'Recorded daily closes', 'result': strategy_lab(data)}
    if kind == 'sma_start_dates':
        from backend.start_dates import start_date_surface
        return {'kind': kind, 'source': 'Recorded SMA history', 'result': start_date_surface(data)}
    if kind == "sector_rotation":
        from backend import sector_rotation
        momentum = sector_rotation.parse_momentum(data.get("momentum_window", sector_rotation.DEFAULT_MOMENTUM))
        result = sector_rotation.snapshot(momentum=momentum)
        return {"kind": kind, "source": result["source"], "result": result}
    if kind == "intraday_seasonality":
        result = intraday_map.seasonality_from_csv(data.get("csv"), data.get("interval_minutes"))
        return {"kind": kind, "source": "Intraday CSV import", "result": result}
    if kind == "market_making":
        result = strategies.market_making(
            int(_analysis_number(data, "events", "Event count", 250, 10, 1000, whole=True)),
            int(_analysis_number(data, "seed", "Seed", 42, 0, 2**32 - 1, whole=True)),
            _analysis_number(data, "spread_bps", "Quoted spread", 20, 1, 500),
            int(_analysis_number(data, "max_inventory", "Inventory cap", 10, 1, 50, whole=True)),
            _analysis_number(data, "fee", "Commission", 5, 0, 100),
        )
        return {"kind": kind, "source": "Synthetic quote and trade events", "result": result}
    if kind == "option_pricing":
        days = float(data["days_to_expiry"])
        if not days.is_integer():
            raise ValueError("Days to expiry must be a whole number")
        if any(type(data.get(key)) is bool for key in ("spot", "strike", "days_to_expiry", "volatility_percent", "risk_free_rate_percent", "dividend_yield_percent", "premium_paid")):
            raise ValueError("Option inputs must be numbers")
        premium = data.get("premium_paid")
        result = price_option(
            float(data["spot"]), float(data["strike"]), int(days),
            float(data["volatility_percent"]), float(data["risk_free_rate_percent"]),
            str(data["option_type"]), float(data.get("dividend_yield_percent", 0)),
            premium_paid=None if premium in (None, "") else float(premium),
        )
        return {"kind": kind, "source": "User-entered assumptions", "result": result}
    if kind == "graham_valuation":
        result = strategies.graham_valuation(*(float(data[name]) for name in ("eps", "growth_percent", "aaa_yield_percent", "market_price")))
        return {"kind": kind, "source": "User-entered fundamentals", "result": result}

    default_lookback = DAILY_LOOKBACKS.get(kind)
    if default_lookback is not None:
        lookback = int(_analysis_number(data, "lookback", "Lookback", default_lookback, 2, 500, whole=True))
        threshold = _analysis_number(data, "threshold_percent", "Entry discount", 3, .01, 50) if kind == "mean_reversion" else 0.0
        fee = _analysis_number(data, "fee", "Commission", 5, 0, 1000)
        slippage = _analysis_number(data, "slippage", "Slippage", 5, 0, 1000)
    elif kind not in {"monte_carlo", "markov_regimes", "efficient_frontier", "pairs_trading", "graham_strategy"}:
        raise ValueError("Choose a supported analysis")
    market = daily_prices.market_code(data.get("market"))
    daily_prices.validate_currency(data.get("currency"), market)
    start, end = date_range(data)
    symbols = data.get("tickers") if kind in {"efficient_frontier", "pairs_trading"} else [data.get("ticker")]
    if not isinstance(symbols, list) or not symbols or len(symbols) > 5:
        raise ValueError("Choose one to five tickers")
    symbols = [ticker_symbol(symbol, "Ticker") for symbol in symbols]
    if len(set(symbols)) != len(symbols):
        raise ValueError("Tickers must be unique")
    if kind in {"pairs_trading", "efficient_frontier"} and len(symbols) != 2:
        raise ValueError("Pairs trading and frontier analysis need two tickers")
    imported = csv_series(data, "csv", start, end)
    if imported is not None and len(symbols) != 1:
        raise ValueError("CSV import supports one ticker per analysis")
    if imported is not None and len(imported) < 3:
        raise ValueError("CSV needs at least three daily closes in this date range")
    ref_request = benchmark_request(data, start, end, "" if imported is not None or default_lookback is not None else ("NIFTY50" if market == "IN" else "SPY"))
    if imported is not None:
        prices, source = [imported], "CSV import"
        metadata, available_prices = imported_metadata(data, imported), dict(zip(symbols, prices))
    else:
        ref_symbol, ref_csv = ref_request
        names = list(dict.fromkeys(symbols + ([ref_symbol] if ref_symbol and ref_csv is None else [])))
        batch = daily_history(names, start, end, data, max((lookback + 2) if default_lookback is not None else 3, 4 if ref_symbol else 3))
        metadata, available_prices = batch.metadata, batch.series
        prices, source = [available_prices[symbol] for symbol in symbols], metadata["source"]
    series = prices[0]
    reference_metadata = {}
    if default_lookback is not None:
        raw_target = data.get("vol_target_percent")
        vol_target = None
        vol_lookback = 20
        if raw_target not in (None, ""):
            if type(raw_target) is bool:
                raise ValueError("Volatility target must be a number")
            vol_target = _analysis_number(data, "vol_target_percent", "Volatility target", None, 1, 500)
            vol_lookback = int(_analysis_number(data, "vol_lookback", "Volatility lookback", 20, 5, 500, whole=True))
        result, closed_returns = strategies.daily_close_strategy(series, kind, lookback, threshold, fee, slippage, vol_target, vol_lookback)
        if vol_target is not None:
            plain, _ = strategies.daily_close_strategy(series, kind, lookback, threshold, fee, slippage)
            result["vol_target"] = {
                "target_percent": vol_target, "lookback": vol_lookback,
                "comparison": {"label": "Unscaled exposure", "metrics": plain["metrics"], "equity": plain["equity"]},
            }
        benchmark, benchmark_symbol, _ = benchmark_points(*ref_request, start, end, available_prices, metadata_out=reference_metadata, request_data=data)
        result["comparisons"] = [buy_hold(series, f"{symbols[0]} buy-and-hold")]
        if benchmark is not None and benchmark_symbol != symbols[0]:
            by_date = {point["date"]: point["value"] for point in benchmark}
            reference = [(day, by_date[day.isoformat()]) for day, _ in series if day.isoformat() in by_date]
            if not reference or reference[0][0] != series[0][0] or reference[-1][0] != series[-1][0]:
                raise ValueError("Benchmark must cover the first and last closes of the backtest. Change the date range or leave Benchmark blank.")
            result["comparisons"].append(buy_hold(reference, f"{benchmark_symbol} buy-and-hold"))
        result["benchmark"] = benchmark_symbol
        result["risk_metrics"] = summarize_risk(result["equity"], closed_returns, benchmark, match_sessions=True)
    elif kind in {"monte_carlo", "markov_regimes"}:
        if kind == "monte_carlo":
            paths, horizon = int(data.get("paths", 500)), int(data.get("horizon", 63))
            if not 100 <= paths <= 1000 or not 5 <= horizon <= 252:
                raise ValueError("Use 100–1000 paths and a 5–252 day horizon")
            result = strategies.monte_carlo(series, paths, horizon)
        else:
            result = strategies.markov_regimes(series)
        benchmark, benchmark_symbol, _ = benchmark_points(*ref_request, start, end, available_prices, metadata_out=reference_metadata, request_data=data)
        result["comparisons"] = comparisons(series, benchmark, benchmark_symbol, symbols[0])
        result["benchmark"] = benchmark_symbol
    elif kind == "graham_strategy":
        valuation = strategies.graham_valuation(*(float(data[name]) for name in ("eps", "growth_percent", "aaa_yield_percent")), series[-1][1])
        benchmark, benchmark_symbol, _ = benchmark_points(*ref_request, start, end, available_prices, metadata_out=reference_metadata, request_data=data)
        simulation = strategies.graham_strategy(
            series, valuation["estimated_value"], float(data.get("threshold_percent", 10)),
            float(data.get("fee", 5)), float(data.get("slippage", 5)), benchmark,
        )
        result = {"valuation": valuation, "strategy": simulation, "benchmark": benchmark_symbol,
                  "comparisons": comparisons(series, benchmark, benchmark_symbol, symbols[0])}
    else:
        benchmark, benchmark_symbol, _ = benchmark_points(*ref_request, start, end, available_prices, metadata_out=reference_metadata, request_data=data)
        if kind == "pairs_trading":
            result = strategies.pairs_trading(*prices, benchmark=benchmark)
        else:
            result = strategies.efficient_frontier(*prices)
        result["benchmark"] = benchmark_symbol
        result["comparisons"] = [buy_hold(prices[0], f"{symbols[0]} buy-and-hold"),
                                 buy_hold(prices[1], f"{symbols[1]} buy-and-hold"),
                                 *comparisons(series, benchmark, benchmark_symbol, symbols[0])[1:]]
    if reference_metadata:
        metadata["benchmark_data"] = reference_metadata
    return {"kind": kind, "symbols": symbols, **metadata, "source": source, "result": result}


PAGE = r'''<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Trading Sim — Research Desk</title><style>
:root{color-scheme:dark;--bg:#0b1017;--panel:#121a24;--line:#253342;--muted:#8d9bab;--text:#e6edf3;--green:#54d6a0;--blue:#72a9ff}*{box-sizing:border-box}body{margin:0;background:radial-gradient(ellipse at 80% -10%,#1b3345 0,transparent 36%),var(--bg);color:var(--text);font:14px/1.5 Inter,ui-sans-serif,system-ui,sans-serif}.wrap{max-width:1280px;margin:auto;padding:26px}.top{display:flex;justify-content:space-between;align-items:center;margin-bottom:30px}.brand{font-weight:700;letter-spacing:.12em}.tag{color:var(--green);font-size:11px;letter-spacing:.13em}.intro h1{font-size:32px;margin:3px 0}.muted{color:var(--muted)}.grid{display:grid;grid-template-columns:330px 1fr;gap:18px;margin-top:24px}.panel{background:linear-gradient(145deg,#151f2b,#101720);border:1px solid var(--line);border-radius:14px;padding:20px;box-shadow:0 16px 36px #0002}.panel h2{font-size:15px;margin:0 0 17px}.field{margin:13px 0}.field label{display:block;color:var(--muted);font-size:12px;margin-bottom:6px}input,select,textarea,button{font:inherit;color:var(--text);background:#0b121a;border:1px solid #304153;border-radius:8px;padding:10px;width:100%}input:focus,textarea:focus{outline:1px solid var(--blue)}textarea{height:86px;resize:vertical;font:12px ui-monospace,monospace}.row{display:grid;grid-template-columns:1fr 1fr;gap:10px}button{background:#55d7a0;color:#07130e;font-weight:700;border:0;cursor:pointer;margin-top:8px}button:hover{filter:brightness(1.08)}.stats{display:grid;grid-template-columns:repeat(5,1fr);gap:10px}.stat{padding:14px;background:#0b121a;border:1px solid var(--line);border-radius:10px}.stat small{color:var(--muted);display:block}.stat strong{font-size:20px;display:block;margin-top:3px}.chart{width:100%;height:250px;margin-top:18px}.chart svg{width:100%;height:100%;overflow:visible}.history{margin-top:18px}.item{display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:8px;padding:11px 0;border-top:1px solid var(--line);font-size:12px}.notice{font-size:11px;color:var(--muted);margin-top:14px}.error{color:#ff968d;margin:10px 0}.positive{color:var(--green)}.negative{color:#ff968d}@media(max-width:850px){.grid{grid-template-columns:1fr}.stats{grid-template-columns:repeat(2,1fr)}.wrap{padding:17px}.intro h1{font-size:25px}}
</style></head><body><div class="wrap"><header class="top"><div class="brand">◈ TRADING SIM</div><div class="tag">LOCAL RESEARCH DESK · PAPER ONLY</div></header><section class="intro"><div class="tag">STRATEGY LAB / 01</div><h1>Daily trend research</h1><div class="muted">Moving-average crossover · daily close · long-only simulation</div></section><main class="grid"><section class="panel"><h2>Configure backtest</h2><form id="run"><div class="field"><label for="ticker">Ticker</label><input id="ticker" name="ticker" value="AAPL" maxlength="12" required></div><div class="row"><div class="field"><label>From</label><input name="start" type="date" value="2020-01-01" required></div><div class="field"><label>To</label><input name="end" type="date" required></div></div><div class="row"><div class="field"><label>Fast window</label><input name="fast" type="number" min="1" value="20" required></div><div class="field"><label>Slow window</label><input name="slow" type="number" min="2" value="50" required></div></div><div class="row"><div class="field"><label>Commission (bps)</label><input name="fee" type="number" min="0" max="1000" value="5"></div><div class="field"><label>Slippage (bps)</label><input name="slippage" type="number" min="0" max="1000" value="5"></div></div><div class="field"><label>Or import CSV (date, close)</label><textarea name="csv" placeholder="date,close&#10;2024-01-02,185.64"></textarea></div><button>Run simulation</button><div id="error" class="error"></div><div class="notice">Starts with $10,000 cash. Long-only. Orders execute at next daily close after the signal. Twelve Data key must be in .env or process environment. Closes are adjusted for splits and dividends. Basic plan is for internal testing/evaluation only. CSV import is available. Not investment advice.</div></form></section><section><div class="panel"><h2 id="title">Run a simulation to see results</h2><div class="stats" id="stats"></div><div class="chart" id="chart"></div><div class="muted" id="meta"></div></div><div class="panel history"><h2>Recent saved runs</h2><div id="history" class="muted">Loading…</div></div></section></main></div><script>
const $=s=>document.querySelector(s), form=$('#run');form.end.value=new Date().toISOString().slice(0,10);function pct(v){return (v*100).toFixed(1)+'%'}function render(r){$('#title').textContent=r.ticker+' · SMA '+r.fast+'/'+r.slow;const labels=[['Return',pct(r.result.metrics.total_return)],['Annualized',pct(r.result.metrics.annualized_return)],['Volatility',pct(r.result.metrics.volatility)],['Sharpe',r.result.metrics.sharpe.toFixed(2)],['Max drawdown',pct(r.result.metrics.max_drawdown)]];$('#stats').innerHTML=labels.map(x=>`<div class="stat"><small>${x[0]}</small><strong>${x[1]}</strong></div>`).join('');let pts=r.result.equity,lo=Math.min(...pts.map(x=>x.value)),hi=Math.max(...pts.map(x=>x.value)),span=hi-lo||1,w=900,h=230;let coords=pts.map((p,i)=>`${i/(pts.length-1)*w},${h-(p.value-lo)/span*h}`).join(' ');$('#chart').innerHTML=`<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><defs><linearGradient id="g"><stop stop-color="#54d6a0" stop-opacity=".25"/><stop offset="1" stop-color="#54d6a0" stop-opacity="0"/></linearGradient></defs><polygon points="0,${h} ${coords} ${w},${h}" fill="url(#g)"/><polyline points="${coords}" fill="none" stroke="#54d6a0" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;$('#meta').textContent=`${r.source} · ${r.from} to ${r.to} · ${pts.length} daily bars · ${r.result.metrics.trades} trades · $10,000 starting cash`}
async function history(){try{let x=await fetch('/api/runs').then(r=>r.json());$('#history').innerHTML=x.length?x.map(r=>`<div class="item"><b>${r.ticker}</b><span>${new Date(r.created).toLocaleDateString()}</span><span>${pct(r.metrics.total_return)} return</span><span>Sharpe ${r.metrics.sharpe}</span></div>`).join(''):'No saved runs yet'}catch{$('#history').textContent='Could not load saved runs'}}history();form.onsubmit=async e=>{e.preventDefault();$('#error').textContent='Running…';let body=Object.fromEntries(new FormData(form));try{let res=await fetch('/api/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),data=await res.json();if(!res.ok)throw Error(data.error);render(data);$('#error').textContent='';history()}catch(err){$('#error').textContent=err.message}};
</script></body></html>'''


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args: object, **kwargs: object) -> None:
        super().__init__(*args, directory=str(ROOT / "frontend" / "dist"), **kwargs)

    def log_message(self, *_: object) -> None:
        pass

    def respond(self, status: int, body: bytes, content_type: str) -> None:
        self.send_response(status); self.send_header("Content-Type", content_type); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)

    def do_GET(self) -> None:
        if self.path == "/api/runs":
            self.respond(200, json.dumps(recent_runs()).encode(), "application/json")
        elif self.path.startswith("/api/runs/") and self.path.removeprefix("/api/runs/").isdigit():
            run = saved_run(int(self.path.removeprefix("/api/runs/")))
            self.respond(200 if run else 404, json.dumps(run if run else {"error": "Run not found"}).encode(), "application/json")
        elif self.path == "/api/market-watch":
            self.respond(200, json.dumps(market_watch.snapshot()).encode(), "application/json")
        elif (ROOT / "frontend" / "dist" / "index.html").is_file():
            if self.path.split("?", 1)[0].rstrip("/") == "/correlation-galaxy":
                self.path = "/index.html"
            super().do_GET()
        else:
            self.respond(404, b"Not found", "text/plain")

    def do_POST(self) -> None:
        if self.path == "/api/yahoo-fundamentals":
            try:
                data = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
                result = (yahoo_fundamentals.lookup(str(data.get("ticker", "")), mode="dcf")
                          if data.get("mode") == "dcf" else yahoo_fundamentals.lookup(str(data.get("ticker", ""))))
                self.respond(200, json.dumps(result).encode(), "application/json")
            except Exception as exc:
                self.respond(400, json.dumps({"error": str(exc)}).encode(), "application/json")
            return
        if self.path == "/api/analyze":
            try:
                data = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
                self.respond(200, json.dumps(analyze(data)).encode(), "application/json")
            except Exception as exc:
                self.respond(400, json.dumps({"error": str(exc)}).encode(), "application/json")
            return
        if self.path != "/api/run":
            return self.respond(404, b'{"error":"Not found"}', "application/json")
        try:
            data = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))), parse_float=Decimal)
            output = run_sma(data)
            body = json.dumps(output, allow_nan=False).encode()
            save_run(output["ticker"], output["source"], output)
            self.respond(200, body, "application/json")
        except Exception as exc:
            self.respond(400, json.dumps({"error": str(exc)}).encode(), "application/json")


def main():
    init_db()
    print("Trading Sim listening on http://127.0.0.1:8765")
    ThreadingHTTPServer(("127.0.0.1", 8765), Handler).serve_forever()


if __name__ == "__main__":
    main()
