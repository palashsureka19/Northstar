"""Descriptive intraday returns from timestamped CSV closes."""
from __future__ import annotations

import csv
import datetime as dt
import io
import math
import re
from collections import defaultdict
from decimal import Decimal, InvalidOperation
from fractions import Fraction
from itertools import pairwise

MAX_CSV_BYTES = 2 * 1024 * 1024
MAX_ROWS = 20_000
MIN_COUNT = 3
# fromisoformat can normalize out-of-range clock or offset components.
CLOCK_TIME = r"(?:[01][0-9]|2[0-3]):[0-5][0-9]"
TIMESTAMP = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T" rf"{CLOCK_TIME}(?::00)?(?:Z|[+-]{CLOCK_TIME})")


def _return_as_float(value: Fraction) -> float:
    try:
        rounded = float(value)
    except OverflowError:
        raise ValueError("Intraday return is too large to represent.") from None
    if rounded == 0.0 and value:
        raise ValueError("Intraday return is too small to represent.")
    return rounded


def _mean_return(returns: list[Fraction]) -> float:
    count = len(returns)
    # Pair small ratios first instead of repeatedly rescaling a growing denominator.
    while len(returns) > 1:
        sums = [left + right for left, right in zip(returns[::2], returns[1::2])]
        if len(returns) % 2:
            sums.append(returns[-1])
        returns = sums
    return _return_as_float(returns[0] / count)


def seasonality_from_csv(csv_text: str, interval_minutes: int) -> dict:
    """Summarize adjacent intraday returns by supplied local weekday and bar end."""
    if type(interval_minutes) is not int or interval_minutes not in (15, 30, 60):
        raise ValueError("Interval must be an integer of 15, 30, or 60 minutes.")
    if not isinstance(csv_text, str):
        raise ValueError("Intraday CSV must be text with timestamp and close columns.")
    try:
        if len(csv_text) > MAX_CSV_BYTES or len(csv_text.encode("utf-8")) > MAX_CSV_BYTES:
            raise ValueError("Intraday CSV must be at most 2 MiB of UTF-8 text.")
    except UnicodeEncodeError:
        raise ValueError("Intraday CSV must be valid UTF-8 text.") from None

    bars = []
    lines = io.StringIO(csv_text.removeprefix("\ufeff"), newline="")
    # Blank physical lines are not data rows, but quoted empty records are malformed.
    rows = csv.reader((line if line.strip() else "\n" for line in lines), strict=True)
    try:
        names = [name.strip().lower() for name in next(rows, [])]
        if names.count("timestamp") != 1 or names.count("close") != 1:
            raise ValueError("Intraday CSV must have one timestamp and one close column.")
        timestamp_index, close_index = names.index("timestamp"), names.index("close")
        for row in rows:
            if not row:
                continue
            if len(bars) >= MAX_ROWS:
                raise ValueError("Intraday CSV must have at most 20,000 nonblank data rows.")
            if len(row) != len(names):
                raise ValueError(f"CSV line {rows.line_num} has the wrong number of columns.")
            timestamp = row[timestamp_index].strip()
            try:
                if not TIMESTAMP.fullmatch(timestamp):
                    raise ValueError
                bar_end = dt.datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
            except ValueError:
                raise ValueError(
                    f"Invalid timestamp on CSV line {rows.line_num}; use YYYY-MM-DDTHH:MM or "
                    "YYYY-MM-DDTHH:MM:00 followed by Z or a signed HH:MM offset."
                ) from None
            close_text = row[close_index]
            try:
                # Check range before expanding decimal exponents into integer ratios.
                if not 0.0 < float(close_text) < math.inf:
                    raise ValueError
                close = Fraction(Decimal(close_text))
            except (ValueError, InvalidOperation):
                raise ValueError(f"Close on CSV line {rows.line_num} must be a finite positive number.") from None
            bars.append((bar_end, close))
    except csv.Error as exc:
        if str(exc).startswith("field larger than field limit"):
            raise ValueError(
                f"Intraday CSV line {rows.line_num} has a field over the {csv.field_size_limit():,}-character limit."
            ) from None
        raise ValueError(f"Malformed intraday CSV near line {rows.line_num}.") from None

    # Aware fixed-offset datetimes sort by UTC instant without changing the local clock.
    bars.sort(key=lambda bar: bar[0])
    interval = dt.timedelta(minutes=interval_minutes)
    buckets = defaultdict(list)
    for (prior_end, prior_close), (bar_end, close) in pairwise(bars):
        if prior_end == bar_end:
            raise ValueError("Duplicate UTC timestamps in intraday CSV.")
        if (bar_end.date() != prior_end.date() or bar_end.utcoffset() != prior_end.utcoffset()
                or bar_end - prior_end != interval):
            continue
        bar_return = (close - prior_close) / prior_close
        _return_as_float(bar_return)  # Validate even if the cell is sparse; group the exact return.
        slot = f"{bar_end.hour:02d}:{bar_end.minute:02d}"
        buckets[bar_end.weekday(), slot].append(bar_return)
    if not buckets:
        raise ValueError("No eligible bar pairs match the selected interval on the same date and offset.")

    cells = [
        {"weekday": weekday, "time": slot, "count": len(returns),
         "mean_return": _mean_return(returns) if len(returns) >= MIN_COUNT else None}
        for (weekday, slot), returns in sorted(buckets.items())
    ]
    local_dates = [bar_end.date() for bar_end, _ in bars]
    return {
        "interval_minutes": interval_minutes,
        "min_count": MIN_COUNT,
        "bar_count": len(bars),
        "observation_count": sum(cell["count"] for cell in cells),
        "from": min(local_dates).isoformat(),
        "to": max(local_dates).isoformat(),
        "slots": sorted({slot for _, slot in buckets}),
        "cells": cells,
    }
