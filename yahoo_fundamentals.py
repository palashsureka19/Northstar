"""User-triggered ticker fundamentals lookup through yfinance."""
from __future__ import annotations

import math
import re
from datetime import datetime, timezone


def lookup(symbol: str, mode: str = "graham") -> dict:
    symbol = symbol.strip().upper()
    if mode == "dcf" and re.fullmatch(r"[A-Z0-9-]{1,17}", symbol):
        symbol += ".NS"
    if not re.fullmatch(r"[A-Z0-9.^=-]{1,20}", symbol):
        raise ValueError("Enter a valid Yahoo Finance ticker, such as AAPL or RELIANCE.NS")
    try:
        import yfinance as yf
        ticker = yf.Ticker(symbol)
        info = ticker.info
    except Exception:
        raise ValueError("Yahoo Finance lookup failed. Check the ticker, connection, or try again later.") from None
    if not isinstance(info, dict) or not info:
        raise ValueError("Yahoo Finance returned no fundamentals for this ticker.")
    if mode == "dcf":
        return _dcf(symbol, ticker, info)
    if mode != "graham":
        raise ValueError("Unsupported fundamentals mode.")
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


def _dcf(symbol: str, ticker, info: dict) -> dict:
    """Annual statement fields stay on one period; never substitute TTM or EPS."""
    if not symbol.endswith(".NS"):
        raise ValueError("Reverse DCF lookup supports NSE (.NS) companies only.")
    sector = str(info.get("sector") or "").lower()
    industry = str(info.get("industry") or "").lower()
    if not sector:
        raise ValueError("Company sector is unavailable; confirm this is a non-financial company manually.")
    if sector in {"financial services", "financials"} or any(term in industry for term in ("bank", "insurance", "financial", "credit", "capital markets")):
        raise ValueError("Financial companies are unsupported by this enterprise DCF model.")
    if info.get("currency") != "INR" or info.get("financialCurrency") != "INR":
        raise ValueError("Reverse DCF requires confirmed INR quote and financial statement currencies.")
    try:
        income = ticker.get_income_stmt(freq="yearly", pretty=True)
        balance = ticker.get_balance_sheet(freq="yearly", pretty=True)
        common = sorted(set(income.columns) & set(balance.columns), reverse=True)
        if not common:
            raise ValueError("No matching annual income statement and balance sheet period.")
        period = common[0]
        def field(frame, label):
            try:
                value = float(frame.loc[label, period])
            except (KeyError, TypeError, ValueError):
                raise ValueError(f"Annual {label} is unavailable; enter verified filing inputs manually.") from None
            if not math.isfinite(value):
                raise ValueError(f"Annual {label} is unavailable; enter verified filing inputs manually.")
            return value
        revenue_label = "Total Revenue" if "Total Revenue" in income.index else "Operating Revenue"
        revenue = field(income, revenue_label)
        ebit = field(income, "EBIT")
        debt = field(balance, "Total Debt")
        cash = field(balance, "Cash And Cash Equivalents")
        shares = field(balance, "Ordinary Shares Number")
    except ValueError:
        raise
    except Exception:
        raise ValueError("Yahoo annual statements could not be loaded; try again or use manual inputs.") from None
    if revenue <= 0 or shares <= 0 or debt < 0 or cash < 0:
        raise ValueError("Annual revenue/shares must be positive and debt/cash nonnegative.")
    price = info.get("regularMarketPrice")
    stamp = info.get("regularMarketTime")
    if not isinstance(price, (int, float)) or not math.isfinite(price) or price <= 0 or not isinstance(stamp, (int, float)) or not math.isfinite(stamp):
        raise ValueError("A positive dated reference quote is unavailable.")
    try:
        quote_date = datetime.fromtimestamp(stamp, timezone.utc).isoformat()
    except (ValueError, OverflowError, OSError):
        raise ValueError("Reference quote timestamp is invalid.") from None
    return {
        "ticker": symbol,
        "name": info.get("shortName") or symbol,
        "dcf": {"revenue": revenue, "ebit": ebit, "base_margin": ebit / revenue,
                "debt": debt, "cash": cash, "net_debt": debt - cash, "shares": shares,
                "annual_date": str(period.date()), "balance_sheet_date": str(period.date()),
                "reference_price": float(price), "reference_date": quote_date, "currency": "INR"},
        "source": f"Yahoo Finance via yfinance; annual {revenue_label} and EBIT; vendor statements, not a verified filing",
        "warnings": ["Verify consolidated scope and split/bonus share basis against the filing before relying on this scenario.",
                     "Vendor EBIT can include non-operating items; verify or edit it to match the operating EBIT definition.",
                     "Shares are annual period-end shares; quote is dated separately. Cash means cash and equivalents only; debt uses vendor Total Debt including its lease treatment."],
    }
