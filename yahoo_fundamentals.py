"""User-triggered ticker fundamentals lookup through yfinance."""
from __future__ import annotations

import math
import re


def lookup(symbol: str) -> dict:
    symbol = symbol.strip().upper()
    if not re.fullmatch(r"[A-Z0-9.^=-]{1,20}", symbol):
        raise ValueError("Enter a valid Yahoo Finance ticker, such as AAPL or RELIANCE.NS")
    try:
        import yfinance as yf
        info = yf.Ticker(symbol).info
    except Exception:
        raise ValueError("Yahoo Finance lookup failed. Check the ticker, connection, or try again later.") from None
    if not isinstance(info, dict) or not info:
        raise ValueError("Yahoo Finance returned no fundamentals for this ticker.")
    def number(key: str) -> float | None:
        value = info.get(key)
        return float(value) if isinstance(value, (int, float)) and math.isfinite(value) else None
    trailing, forward = number("trailingEps"), number("forwardEps")
    growth = (forward / trailing - 1) * 100 if trailing and forward and trailing > 0 else None
    return {
        "ticker": symbol,
        "name": info.get("shortName") or info.get("longName") or symbol,
        "currency": info.get("currency"),
        "trailing_eps": trailing,
        "forward_eps": forward,
        "forward_eps_growth_percent": growth if growth is not None and math.isfinite(growth) else None,
        "market_price": number("currentPrice") or number("regularMarketPrice"),
        "source": "Yahoo Finance via yfinance; values may be unavailable or delayed",
    }
