"""Source and session metadata for the India market watch dashboard."""

from __future__ import annotations

import datetime as dt

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
HEATMAP_DOCS = "https://www.tradingview.com/widget-docs/widgets/heatmaps/legacy-stock-heatmap/"
NEWS_DOCS = "https://www.tradingview.com/widget-docs/widgets/news/news-feed/"
SECTORS_URL = "https://www.tradingview.com/markets/stocks-india/sectorandindustry-sector/"


def snapshot(now: dt.datetime | None = None) -> dict:
    """Return widget configuration and the regular NSE time window, not market quotes."""
    moment = (now or dt.datetime.now(dt.timezone.utc)).astimezone(IST)
    regular_window = moment.weekday() < 5 and dt.time(9, 15) <= moment.time() < dt.time(15, 30)
    return {
        "region": "India",
        "as_of_ist": moment.isoformat(timespec="seconds"),
        "regular_session_window": regular_window,
        "session_note": "Regular NSE hours are Monday–Friday, 09:15–15:30 IST; this clock does not check exchange holidays or special sessions.",
        "source": "TradingView embedded widgets; TradingView attribution must remain visible",
        "indices": [
            {"name": "Nifty 50", "symbol": "NSE:NIFTY"},
            {"name": "Sensex", "symbol": "BSE:SENSEX"},
            {"name": "Nifty Bank", "symbol": "NSE:BANKNIFTY"},
        ],
        "heatmap": {"data_source": "NIFTY50", "grouping": "sector", "source_url": HEATMAP_DOCS},
        "sectors_url": SECTORS_URL,
        "news": {"mode": "TradingView embedded news widget", "symbol": "NSE:NIFTY", "source_url": NEWS_DOCS},
        "native_quote_note": "Native Indian quotes and sector rankings are unavailable with the current data plan. Embedded widget data may be delayed; consult its own timestamps.",
    }
