"""Aligned NSE sector relative-strength and momentum frames for the Market Watch map.

This is a custom calculation, not Relative Rotation Graph (RRG) or any vendor's
proprietary formula.  A frame at date t only uses aligned closes on or before t.
"""
from __future__ import annotations

import datetime as dt
import math

# Ordered universe of NSE sector indices verified through the daily provider chain.
SECTORS = (
    ("NIFTYBANK", "Bank"),
    ("NIFTYFINANCIALSERVICES", "Financial Services"),
    ("NIFTYAUTO", "Auto"),
    ("NIFTYFMCG", "FMCG"),
    ("NIFTYIT", "IT"),
    ("NIFTYPHARMA", "Pharma"),
    ("NIFTYENERGY", "Energy"),
    ("NIFTYMETAL", "Metal"),
    ("NIFTYREALTY", "Realty"),
    ("NIFTYINFRA", "Infrastructure"),
    ("NIFTYPSUBANK", "PSU Bank"),
    ("NIFTYCONSUMERDURABLES", "Consumer Durables"),
)
BENCHMARKS = (
    ("NIFTY50", "Nifty 50"),
    ("NIFTY100", "Nifty 100"),
    ("NIFTY500", "Nifty 500"),
)
PALETTE = (
    "#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23",
    "#9887ef", "#eb6263", "#5bc8e8", "#b5cf4c", "#c58fe8", "#c2a17f",
)
DEFAULT_MOMENTUM = 20
MOMENTUM_MIN, MOMENTUM_MAX = 5, 60
LOOKBACK_DAYS = 400
MINIMUM_SESSIONS = 80


def parse_momentum(value):
    """Validate a whole-session momentum window from an integer or decimal text."""
    if isinstance(value, bool):
        raise ValueError("Momentum window must be a whole number between 5 and 60 sessions")
    if isinstance(value, int):
        parsed = value
    elif isinstance(value, str) and value.strip().isdecimal():
        parsed = int(value.strip())
    else:
        raise ValueError("Momentum window must be a whole number between 5 and 60 sessions")
    if not MOMENTUM_MIN <= parsed <= MOMENTUM_MAX:
        raise ValueError("Momentum window must be a whole number between 5 and 60 sessions")
    return parsed


def weekly_momentum_for(momentum_window):
    """Weekly momentum bars derived from the daily session window (default 20 -> 4)."""
    return max(2, round(momentum_window / 5))


def quadrant(rs, momentum):
    """Classify a point; ties stay on the right (RS >= 100) and top (momentum >= 0)."""
    if rs >= 100:
        return "leading" if momentum >= 0 else "weakening"
    return "improving" if momentum >= 0 else "lagging"


def align_sessions(series_by_symbol):
    """Intersect dated closes into one ascending session calendar with finite, unique rows."""
    if not isinstance(series_by_symbol, dict) or not series_by_symbol:
        raise ValueError("Sector rotation needs aligned daily closes")
    by_symbol = {}
    for symbol, rows in series_by_symbol.items():
        mapping = {}
        prior = None
        for item in rows:
            try:
                day, close = item
            except (TypeError, ValueError):
                raise ValueError("Each daily close needs a date and value") from None
            if type(day) is not dt.date:
                raise ValueError("Daily closes need calendar dates")
            if prior is not None and day <= prior:
                raise ValueError("Daily closes must be strictly ascending with unique dates")
            if isinstance(close, bool) or not isinstance(close, (int, float)) or not math.isfinite(close) or close <= 0:
                raise ValueError("Daily closes must be finite positive numbers")
            prior = day
            mapping[day] = float(close)
        by_symbol[symbol] = mapping
    common = sorted(set.intersection(*(set(mapping) for mapping in by_symbol.values())))
    if not common:
        raise ValueError("No common trading sessions across the sector universe")
    return common, {symbol: [mapping[day] for day in common] for symbol, mapping in by_symbol.items()}


def weekly_sessions(dates):
    """Return the last aligned session of each ISO week, in order."""
    weeks = []
    for day in dates:
        iso = day.isocalendar()[:2]
        if weeks and weeks[-1][0] == iso:
            weeks[-1] = (iso, day)
        else:
            weeks.append((iso, day))
    return [day for _, day in weeks]


def _relative_series(dates, sector_closes, benchmark_closes, symbols, momentum_window, baseline_ratios):
    frame_dates = []
    output = {symbol: {"rs": [], "momentum": []} for symbol in symbols}
    for index in range(momentum_window, len(dates)):
        frame_dates.append(dates[index].isoformat())
        for symbol in symbols:
            ratio = sector_closes[symbol][index] / benchmark_closes[index]
            prior = sector_closes[symbol][index - momentum_window] / benchmark_closes[index - momentum_window]
            rs = 100.0 * ratio / baseline_ratios[symbol]
            momentum = 100.0 * (ratio / prior - 1.0)
            if not (math.isfinite(rs) and math.isfinite(momentum)):
                raise ValueError("Sector closes produced a non-finite rotation value")
            output[symbol]["rs"].append(round(rs, 4))
            output[symbol]["momentum"].append(round(momentum, 4))
    return frame_dates, output


def build_payload(series_by_symbol, metadata=None, *, momentum_window=DEFAULT_MOMENTUM):
    """Build the complete rotation payload from dated close series for the fixed universe."""
    momentum_window = parse_momentum(momentum_window)
    metadata = dict(metadata or {})
    symbols = [key for key, _ in SECTORS]
    benchmark_keys = [key for key, _ in BENCHMARKS]
    required = symbols + benchmark_keys
    missing = [symbol for symbol in required if symbol not in series_by_symbol]
    if missing:
        raise ValueError("Missing sector rotation series: " + ", ".join(missing))
    selected = {symbol: series_by_symbol[symbol] for symbol in required}
    daily_dates, closes = align_sessions(selected)
    weekly_window = weekly_momentum_for(momentum_window)
    week_dates = weekly_sessions(daily_dates)
    if len(daily_dates) < momentum_window + 2:
        raise ValueError(f"Sector rotation needs at least {momentum_window + 2} aligned daily sessions")
    if len(week_dates) < weekly_window + 2:
        raise ValueError(f"Sector rotation needs at least {weekly_window + 2} aligned weeks")
    week_indexes = [daily_dates.index(day) for day in week_dates]

    benchmarks_payload = {key: {"key": key, "name": name} for key, name in BENCHMARKS}
    for key, name in BENCHMARKS:
        # The public index symbol is resolved through daily_prices.INDICES; keep names readable here.
        benchmarks_payload[key]["symbol"] = key

    sectors_payload = [
        {"key": key, "name": name, "color": PALETTE[index % len(PALETTE)]}
        for index, (key, name) in enumerate(SECTORS)
    ]

    timeframes = {}
    for timeframe, dates, indexes, window in (
        ("daily", daily_dates, list(range(len(daily_dates))), momentum_window),
        ("weekly", week_dates, week_indexes, weekly_window),
    ):
        timeframe_benchmarks = {}
        for benchmark_key, benchmark_name in BENCHMARKS:
            benchmark_closes = [closes[benchmark_key][index] for index in indexes]
            sector_closes = {
                symbol: [closes[symbol][index] for index in indexes] for symbol in symbols
            }
            # Each timeframe is normalized to 100 at its own first aligned session.
            first = indexes[0]
            baseline_ratios = {
                symbol: closes[symbol][first] / closes[benchmark_key][first] for symbol in symbols
            }
            frame_dates, relative = _relative_series(
                dates, sector_closes, benchmark_closes, symbols, window, baseline_ratios
            )
            timeframe_benchmarks[benchmark_key] = {
                "key": benchmark_key,
                "name": benchmark_name,
                "series": [
                    {
                        "key": symbol,
                        "rs": relative[symbol]["rs"],
                        "momentum": relative[symbol]["momentum"],
                    }
                    for symbol in symbols
                ],
            }
        timeframes[timeframe] = {
            "label": "Daily" if timeframe == "daily" else "Weekly",
            "momentum_window": window,
            "dates": frame_dates,
            "benchmarks": timeframe_benchmarks,
        }

    provider = metadata.get("provider") or ""
    if provider == "yfinance":
        source = "Yahoo Finance price-index close"
    elif provider == "twelve_data":
        source = "Twelve Data price-index close"
    else:
        source = metadata.get("source") or "Daily price provider"
    payload = {
        "kind": "sector_rotation",
        "demo": bool(metadata.get("demo", False)),
        "market": metadata.get("market") or "IN",
        "currency": metadata.get("currency") or "INR",
        "provider": provider,
        "provider_source": metadata.get("source"),
        "source": source,
        "fallback": bool(metadata.get("fallback", False)),
        "stale": bool(metadata.get("stale", False)),
        "fetched_at": metadata.get("fetched_at"),
        "as_of": metadata.get("as_of") or daily_dates[-1].isoformat(),
        "from": daily_dates[0].isoformat(),
        "to": daily_dates[-1].isoformat(),
        "baseline_date": daily_dates[0].isoformat(),
        "price_basis": "price_index_close",
        "provider_price_basis": metadata.get("price_basis"),
        "session_basis": metadata.get("session_basis") or "Aligned provider sessions",
        "momentum_window": momentum_window,
        "weekly_momentum_window": weekly_window,
        "normalization": "100 = sector to benchmark close ratio at the first aligned session",
        "method": "Custom aligned relative-strength and momentum calculation; not Relative Rotation Graph (RRG).",
        "benchmarks": list(benchmarks_payload.values()),
        "sectors": sectors_payload,
        "timeframes": timeframes,
    }
    if metadata.get("stale_since"):
        payload["stale_since"] = metadata["stale_since"]
    if "excluded_placeholder_rows" in metadata:
        payload["excluded_placeholder_rows"] = metadata["excluded_placeholder_rows"]
    return payload


def fetch_universe(symbols, start, end, *, fetch=None, minimum_rows=MINIMUM_SESSIONS, max_workers=4):
    """Fetch each verified NSE price index and intersect their valid session closes.

    Yahoo sometimes carries placeholder rows (NaN) on exchange holidays.  Those
    dates are excluded rather than filled, so every included date has a real close
    for every index in the universe.
    """
    from concurrent.futures import ThreadPoolExecutor

    from backend import daily_prices

    fetch = fetch or daily_prices.read_yfinance
    wires = {key: daily_prices.mapped_symbol(key, "IN", "yfinance") for key in symbols}
    rows_by_symbol = {}
    excluded = {}

    def load(key):
        wire = wires[key]
        rows = fetch(wire, start, end)
        meta = rows.metadata if isinstance(rows, daily_prices.DailySeries) else None
        if not meta:
            raise ValueError("Daily provider did not supply instrument metadata")
        if str(meta.get("symbol", "")).upper() != wire.partition(":")[0]:
            raise ValueError("Daily provider returned a different symbol")
        if meta.get("currency") != "INR":
            raise ValueError("Daily provider currency does not match the requested market")
        if meta.get("exchange_timezone") not in {"Asia/Kolkata", "Asia/Calcutta"}:
            raise ValueError("Daily provider exchange timezone does not match the market")
        if str(meta.get("exchange", "")).upper() not in {"NSI", "NSE", "XNSE"}:
            raise ValueError("Daily provider did not return the NSE instrument")
        if meta.get("price_basis") != daily_prices.INDEX:
            raise ValueError("Sector rotation requires price-index closes")
        if meta.get("interval") != "1day":
            raise ValueError("Daily provider returned a non-daily interval")
        if str(meta.get("instrument_type", "")).upper() != "INDEX":
            raise ValueError("Daily provider instrument type/basis does not match the requested index")
        clean, skipped, prior = [], 0, None
        for day, price in rows:
            if type(day) is not dt.date or not start <= day <= end:
                raise ValueError(f"Daily provider returned invalid session date for {wire}: {day!r}")
            if prior is not None and day <= prior:
                raise ValueError("Daily provider returned unsorted session dates")
            if price is None or isinstance(price, float) and math.isnan(price):
                skipped += 1
                prior = day
                continue
            if isinstance(price, bool) or not isinstance(price, (int, float)) or not math.isfinite(price) or price <= 0:
                raise ValueError(f"Daily provider returned invalid close for {wire} on {day}")
            prior = day
            clean.append((day, float(price)))
        if len(clean) < minimum_rows:
            raise ValueError(f"{key} has fewer than {minimum_rows} valid closes")
        return key, clean, skipped

    with ThreadPoolExecutor(max_workers=max_workers) as pool:
        for key, clean, skipped in pool.map(load, symbols):
            rows_by_symbol[key] = clean
            excluded[key] = skipped

    common_dates = sorted(set.intersection(*(set(day for day, _ in rows) for rows in rows_by_symbol.values())))
    if len(common_dates) < minimum_rows:
        raise ValueError(f"Sector rotation needs at least {minimum_rows} aligned sessions")
    if (common_dates[0] - start).days > 14 or (end - common_dates[-1]).days > 10:
        raise ValueError("Aligned sector history does not cover the requested date window")
    if any((b - a).days > 10 for a, b in zip(common_dates, common_dates[1:])):
        raise ValueError("Aligned sector history has a gap of more than ten calendar days")
    by_symbol_dates = {
        key: {day: close for day, close in rows} for key, rows in rows_by_symbol.items()
    }
    series = {
        key: [(day, by_symbol_dates[key][day]) for day in common_dates] for key in symbols
    }
    metadata = {
        "market": "IN",
        "currency": "INR",
        "provider": "yfinance",
        "source": "Yahoo Finance price-index close",
        "price_basis": daily_prices.INDEX,
        "as_of": common_dates[-1].isoformat(),
        "fetched_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "session_basis": "Intersection of valid NSE index closes",
        "excluded_placeholder_rows": sum(excluded.values()),
        "fallback": False,
        "stale": False,
    }
    return series, metadata


def snapshot(fetch=None, *, momentum=DEFAULT_MOMENTUM, today=None):
    """Fetch the verified NSE sector universe and return both timeframes."""
    momentum = parse_momentum(momentum)
    end = today or dt.date.today()
    start = end - dt.timedelta(days=LOOKBACK_DAYS)
    symbols = [key for key, _ in SECTORS] + [key for key, _ in BENCHMARKS]
    series, metadata = fetch_universe(symbols, start, end, fetch=fetch)
    return build_payload(series, metadata, momentum_window=momentum)


def demo_payload(*, momentum_window=DEFAULT_MOMENTUM, sessions=160, today=None):
    """Deterministic synthetic closes for an explicitly labelled offline demo."""
    import random

    momentum_window = parse_momentum(momentum_window)
    end = today or dt.date.today()
    days = []
    cursor = end
    while len(days) < sessions:
        if cursor.weekday() < 5:
            days.append(cursor)
        cursor -= dt.timedelta(days=1)
    days.reverse()
    rng = random.Random(20261222)
    benchmark = []
    level = 22000.0
    for day in days:
        level *= 1.0 + rng.gauss(0.0004, 0.007)
        benchmark.append((day, round(level, 2)))
    series = {"NIFTY50": benchmark, "NIFTY100": [(d, round(v * 1.08, 2)) for d, v in benchmark],
              "NIFTY500": [(d, round(v * 1.16, 2)) for d, v in benchmark]}
    phases = {key: rng.uniform(0, 6.28) for key, _ in SECTORS}
    cycles = {key: rng.uniform(30, 65) for key, _ in SECTORS}
    drifts = {key: rng.uniform(-0.0002, 0.0005) for key, _ in SECTORS}
    for key, _ in SECTORS:
        values, ratio = [], 1.0
        for index, (day, base) in enumerate(benchmark):
            cycle = 0.0028 * math.sin(index / cycles[key] + phases[key])
            ratio *= 1.0 + drifts[key] + cycle + rng.gauss(0, 0.0035)
            ratio = max(0.4, ratio)
            values.append((day, round(base * ratio * 0.42, 2)))
        series[key] = values
    metadata = {
        "demo": True, "provider": "synthetic",
        "source": "Synthetic demo series; not market data", "price_basis": "synthetic",
        "market": "IN", "currency": "INR", "as_of": benchmark[-1][0].isoformat(),
        "session_basis": "Weekday synthetic sessions",
    }
    return build_payload(series, metadata, momentum_window=momentum_window)
