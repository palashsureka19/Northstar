"""Validated, atomic daily-history batches. No quote, intraday or fundamental API."""
from __future__ import annotations

from collections import OrderedDict
from copy import deepcopy
from dataclasses import dataclass
import datetime as dt
import json
import math
import statistics
from queue import Empty, Queue
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

HTTP_TIMEOUT = 8
BATCH_TIMEOUT = 25
CACHE_TTL = 3600
STALE_TTL = 86400
CACHE_LIMIT = 24
MAX_BATCH_SYMBOLS = 16
ADJUSTED = "split_and_dividend_adjusted_close"
INDEX = "price_index_close"
MARKETS = {"IN": ("INR", "Asia/Kolkata", "NIFTY50"), "US": ("USD", "America/New_York", "SPY")}
# Candidate index mappings are verified like equities; an unsupported mapping fails closed.
INDICES = {
    "NIFTY50": ("^NSEI", "NSEI"),
    "NIFTY100": ("^CNX100", "CNX100"),
    "NIFTY500": ("^CRSLDX", "CRSLDX"),
    "NIFTYBANK": ("^NSEBANK", "NSEBANK"),
    "NIFTYAUTO": ("^CNXAUTO", "CNXAUTO"),
    "NIFTYFINANCIALSERVICES": ("NIFTY_FIN_SERVICE.NS", "CNXFINANCE"),
    "NIFTYFMCG": ("^CNXFMCG", "CNXFMCG"),
    "NIFTYIT": ("^CNXIT", "CNXIT"),
    "NIFTYPHARMA": ("^CNXPHARMA", "CNXPHARMA"),
    "NIFTYENERGY": ("^CNXENERGY", "CNXENERGY"),
    "NIFTYMETAL": ("^CNXMETAL", "CNXMETAL"),
    "NIFTYREALTY": ("^CNXREALTY", "CNXREALTY"),
    "NIFTYINFRA": ("^CNXINFRA", "CNXINFRA"),
    "NIFTYPSUBANK": ("^CNXPSUBANK", "CNXPSUBANK"),
    "NIFTYCONSUMERDURABLES": ("^CNXCONSUM", "CNXCONSUM"),
}
_CACHE = OrderedDict()
_LOCK = threading.Lock()
_GATES = {name: threading.BoundedSemaphore(2) for name in ("yfinance", "twelve_data")}


class DailySeries(list):
    def __init__(self, rows=(), metadata=None):
        super().__init__(rows)
        self.metadata = metadata or {}


@dataclass
class Batch:
    series: dict[str, DailySeries]
    metadata: dict


def market_code(value=None):
    if value is None:
        return "US"
    if isinstance(value, str) and value.lower() in {"india", "in", "us"}:
        return "IN" if value.lower() in {"india", "in"} else "US"
    raise ValueError("Market must be india or us")


def validate_currency(value, market):
    expected = MARKETS[market][0]
    if value is not None and value != expected:
        raise ValueError(f"Market {market} requires {expected}; currency conversion is not supported")
    return expected


def mapped_symbol(symbol, market, provider):
    if not isinstance(symbol, str) or not symbol.strip() or len(symbol) > 40:
        raise ValueError("Choose a valid daily ticker")
    symbol = symbol.strip().upper()
    compact = symbol.replace(" ", "")
    for name, (yahoo, twelve) in INDICES.items():
        if compact == name or symbol in {yahoo, twelve}:
            if market != "IN":
                raise ValueError("Indian index requires market india")
            return yahoo if provider == "yfinance" else twelve + ":NSE"
    if not re.fullmatch(r"[A-Z0-9][A-Z0-9.\-&]{0,19}", symbol):
        raise ValueError("Ticker must contain letters, numbers, dots, dashes or ampersands")
    if market == "IN":
        base = symbol.removesuffix(".NS")
        if "." in base:
            raise ValueError("India daily prices support NSE tickers only")
        return base + (".NS" if provider == "yfinance" else ":NSE")
    if symbol.endswith((".NS", ".BO")):
        raise ValueError("NSE tickers require market india")
    return symbol.replace(".", "-") if provider == "yfinance" else symbol


def market_sessions(start, end, market, now=None):
    if (end - start).days > 8000:
        raise ValueError("Daily history supports at most 5000 sessions; shorten the date window")
    if market == "IN" and (start.year < 1996 or end.year > 2026):
        raise ValueError("Pinned NSE calendar covers 1996–2026; update the calendar before using other years")
    try:
        import pandas_market_calendars as calendars
    except ImportError:
        raise ValueError("Install the pinned pandas-market-calendars requirement for daily session validation") from None
    if calendars.__version__ != "5.7.2":
        raise ValueError("Daily validation requires pandas-market-calendars==5.7.2")
    schedule = calendars.get_calendar("NSE" if market == "IN" else "NYSE").schedule(start, end)
    now = now or dt.datetime.now(dt.timezone.utc)
    completed = schedule[schedule["market_close"] <= now - dt.timedelta(minutes=30)]
    return [stamp.date() for stamp in completed.index]


def complete_through(end, market, now=None):
    sessions = market_sessions(end - dt.timedelta(days=10), end, market, now)
    if not sessions:
        raise ValueError("No completed daily sessions in this date window")
    return sessions[-1]


def traded_value(rows):
    """A dated 20-session median of raw-close times volume, when five valid bars exist."""
    sample = []
    for day, close, volume in rows[-20:]:
        try:
            value = float(close) * float(volume)
            if type(close) is not bool and type(volume) is not bool and math.isfinite(value) and float(close) > 0 and float(volume) > 0:
                sample.append((day, value))
        except (TypeError, ValueError, OverflowError):
            continue
    if len(sample) < 5:
        return {}
    return {'liquidity': statistics.median(value for _, value in sample),
            'liquidity_date': sample[-1][0].isoformat()}


def read_yfinance(symbol, start, end):
    try:
        import yfinance as yf
    except ImportError:
        raise ValueError("Install the pinned yfinance requirement") from None
    if getattr(yf, "__version__", None) != "1.8.0":
        raise ValueError("Daily history requires yfinance==1.8.0")
    ticker = yf.Ticker(symbol)
    frame = ticker.history(start=start.isoformat(), end=(end + dt.timedelta(days=1)).isoformat(),
                           interval="1d", auto_adjust=False, back_adjust=False, actions=False,
                           repair=False, keepna=True, timeout=HTTP_TIMEOUT, raise_errors=True)
    meta = dict(ticker.history_metadata)
    if meta.get("dataGranularity") != "1d":
        raise ValueError("Yahoo returned a non-daily interval")
    if frame.empty or "Adj Close" not in frame or "Close" not in frame:
        raise ValueError("Yahoo daily history has no adjusted close")
    kind = meta.get("instrumentType")
    if kind not in {"EQUITY", "ETF", "INDEX", "MUTUALFUND"}:
        raise ValueError("Yahoo daily history has an unsupported instrument type")
    basis = INDEX if kind == "INDEX" else ADJUSTED
    column = "Close" if kind == "INDEX" else "Adj Close"
    rows = []
    zone = meta.get("exchangeTimezoneName")
    value = frame[column]
    for stamp, close in value.items():
        if stamp.tzinfo is None or not zone:
            raise ValueError("Yahoo daily history is missing exchange-local session dates")
        try:
            price = float(close)
        except (TypeError, ValueError):
            price = close
        rows.append((stamp.tz_convert(zone).date(), price))
    liquidity = traded_value([(stamp.tz_convert(zone).date(), close, volume)
                              for stamp, close, volume in zip(frame.index, frame['Close'], frame['Volume'])]) if 'Volume' in frame else {}
    return DailySeries(rows, {"symbol": meta.get("symbol"), "currency": meta.get("currency"),
                       "exchange_timezone": zone, "exchange": meta.get("exchangeName"),
                       "instrument_type": kind, "price_basis": basis, "interval": "1day", **liquidity})


def read_twelve_data(symbol, start, end, api_key):
    if not isinstance(api_key, str) or not api_key.strip():
        raise ValueError("Set TWELVEDATA_API_KEY on the server, or use CSV import.")
    symbol, _, exchange = symbol.partition(":")
    params = {"symbol": symbol, "interval": "1day", "start_date": start.isoformat(),
              "end_date": end.isoformat() + " 23:59:59", "timezone": "Exchange",
              "outputsize": 5000, "adjust": "all", "apikey": api_key}
    if exchange:
        params["exchange"] = exchange
    request = urllib.request.Request("https://api.twelvedata.com/time_series?" + urllib.parse.urlencode(params),
                                     headers={"User-Agent": "Northstar/0.1"})
    try:
        with urllib.request.urlopen(request, timeout=HTTP_TIMEOUT) as response:
            payload = json.loads(response.read(4 * 1024 * 1024 + 1).decode("utf-8-sig"))
    except urllib.error.HTTPError as error:
        raise ValueError(f"Twelve Data HTTP {error.code}: check coverage, quota and credentials") from None
    except (urllib.error.URLError, TimeoutError, UnicodeError, json.JSONDecodeError):
        raise ValueError("Twelve Data request failed or returned invalid JSON") from None
    if isinstance(payload, dict) and payload.get("status") == "error" and isinstance(payload.get("message"), str):
        message = payload["message"]
        for secret in (api_key, urllib.parse.quote(api_key, safe=""), urllib.parse.quote_plus(api_key)):
            message = message.replace(secret, "[redacted]")
        raise ValueError(message[:200])
    if not isinstance(payload, dict) or payload.get("status") == "error":
        raise ValueError("Twelve Data rejected the request: check coverage, quota and credentials")
    values, meta = payload.get("values"), payload.get("meta", {})
    if not isinstance(values, list) or not values or not isinstance(meta, dict):
        raise ValueError("Twelve Data returned no daily prices")
    try:
        rows = sorted((dt.date.fromisoformat(row["datetime"]), float(row["close"])) for row in values)
    except (TypeError, KeyError, ValueError):
        raise ValueError("Twelve Data returned invalid session dates or closes") from None
    meta = {**meta, "instrument_type": meta.get("type"),
            "price_basis": INDEX if meta.get("type", "").lower() == "index" else ADJUSTED}
    return DailySeries(rows, meta)


def validate_series(series, wire, market, start, end, minimum_rows, provider="daily provider"):
    if not isinstance(series, DailySeries):
        raise ValueError("Daily provider did not supply instrument metadata")
    meta = series.metadata
    if not isinstance(meta.get("symbol"), str) or meta["symbol"].upper() != wire.partition(":")[0]:
        raise ValueError("Daily provider returned a different symbol")
    if meta.get("currency") != MARKETS[market][0]:
        raise ValueError("Daily provider currency does not match the requested market")
    zones = {"Asia/Kolkata", "Asia/Calcutta"} if market == "IN" else {"America/New_York", "US/Eastern"}
    if meta.get("exchange_timezone") not in zones:
        raise ValueError("Daily provider exchange timezone does not match the market")
    if market == "IN" and meta.get("exchange", "").upper() not in {"NSI", "NSE", "XNSE"}:
        raise ValueError("Daily provider did not return the NSE instrument")
    if market == "US" and meta.get("exchange", "").upper() not in {"NMS", "NYQ", "PCX", "ASE", "NGM", "NCM", "BTS", "NASDAQ", "NYSE", "NYSE ARCA", "NYSEARCA", "AMEX", "BATS", "XNAS", "XNYS", "ARCX"}:
        raise ValueError("Daily provider did not return a supported US exchange")
    if meta.get("price_basis") not in {ADJUSTED, INDEX}:
        raise ValueError("Daily provider adjustment basis is unknown")
    if meta.get("interval") != "1day":
        raise ValueError("Daily provider returned a non-daily interval")
    known_indices = {y for y, _ in INDICES.values()} | {t + ":NSE" for _, t in INDICES.values()}
    if (meta["price_basis"] == INDEX) != (wire in known_indices):
        raise ValueError("Daily provider instrument type/basis does not match the requested instrument")
    if meta.get("instrument_type") not in {"EQUITY", "ETF", "INDEX", "MUTUALFUND", "Common Stock", "American Depositary Receipt", "ETF", "Index", "index", "Mutual Fund"}:
        raise ValueError("Daily provider instrument type is missing or unsupported")
    if len(series) < minimum_rows or len(series) > 5000:
        raise ValueError("Daily provider returned incomplete history or exceeded 5000 rows")
    prior = None
    for day, price in series:
        if type(day) is not dt.date or not start <= day <= end or prior is not None and day <= prior:
            raise ValueError(f"{provider} returned invalid session date for {wire}: {day!r}")
        if type(price) is bool or not isinstance(price, (int, float)) or not math.isfinite(price) or price <= 0:
            if isinstance(price, (int, float)) and math.isnan(price):
                kind = "NaN"
            elif price is None:
                kind = "None"
            elif isinstance(price, (int, float)) and price == 0:
                kind = "zero"
            elif isinstance(price, (int, float)) and price < 0:
                kind = "negative"
            else:
                kind = type(price).__name__
            raise ValueError(f"{provider} returned invalid close for {wire} on {day}: {kind}")
        prior = day
    if (series[0][0] - start).days > 7 or (end - series[-1][0]).days > 7:
        raise ValueError("Daily provider history does not cover the requested date window")
    if any((b[0] - a[0]).days > 7 for a, b in zip(series, series[1:])):
        raise ValueError("Daily provider history has an unexplained session gap")


def _bounded(provider, operation):
    # A timed-out library call cannot publish cache entries; worker count stays bounded.
    gate = _GATES[provider]
    if not gate.acquire(blocking=False):
        raise ValueError(f"{provider} is busy or unavailable")
    output = Queue(maxsize=1)

    def work():
        try:
            output.put((True, operation()))
        except Exception as error:
            output.put((False, error))
        finally:
            gate.release()

    threading.Thread(target=work, daemon=True).start()
    try:
        okay, value = output.get(timeout=BATCH_TIMEOUT)
    except Empty:
        raise ValueError(f"{provider} daily batch timed out") from None
    if not okay:
        if isinstance(value, ValueError):
            raise value
        raise ValueError(f"{provider} daily history unavailable") from None
    return value


def load(symbols, start, end, *, market=None, currency=None, api_key="", minimum_rows=3, twelve_fetch=read_twelve_data):
    market = market_code(market)
    validate_currency(currency, market)
    if not isinstance(symbols, (list, tuple)) or not 1 <= len(symbols) <= MAX_BATCH_SYMBOLS or len(set(symbols)) != len(symbols):
        raise ValueError("Choose one to sixteen unique daily tickers")
    if type(start) is not dt.date or type(end) is not dt.date or start >= end:
        raise ValueError("Choose a valid daily date range")
    expected_sessions = market_sessions(start, end, market)
    if not expected_sessions:
        raise ValueError("No completed daily sessions in this date window")
    end = expected_sessions[-1]
    if not minimum_rows <= len(expected_sessions) <= 5000:
        raise ValueError("Daily window has too few completed sessions or exceeds 5000 rows")
    symbols = tuple(symbols)
    wires = {provider: {s: mapped_symbol(s, market, provider) for s in symbols} for provider in _GATES}
    if any(len(set(mapping.values())) != len(symbols) for mapping in wires.values()):
        raise ValueError("Tickers refer to the same provider instrument")
    providers = ("yfinance", "twelve_data")
    yahoo_fetch = read_yfinance
    key = (market, MARKETS[market][0], symbols, start, end, ADJUSTED, INDEX, "calendar-5.7.2-regular-IN-v1")
    now = time.time()
    with _LOCK:
        cached = [(p, _CACHE.get((p, key))) for p in providers]
    for provider, item in cached:
        if item and now - item[0] <= CACHE_TTL and all(len(s) >= minimum_rows for s in item[1].series.values()):
            result = deepcopy(item[1])
            result.metadata["fallback"] = provider == "twelve_data" and "yfinance" in providers
            return result
    errors = []
    for provider in providers:
        try:
            def fetch_batch(provider=provider, deadline=time.monotonic() + BATCH_TIMEOUT):
                reference = MARKETS[market][2]
                names = list(dict.fromkeys((*symbols, reference)))
                fetch_end, sessions_for_batch = end, expected_sessions
                # Some sources append an unfinished close for the current session. Try the
                # requested window, then the latest fully published verified session.
                for attempt in range(2):
                    try:
                        result = {}
                        key_value = (api_key() if callable(api_key) else api_key) if provider == "twelve_data" else ""
                        for symbol in names:
                            if time.monotonic() >= deadline:
                                raise ValueError(f"{provider} daily batch timed out")
                            wire = mapped_symbol(symbol, market, provider)
                            rows = yahoo_fetch(wire, start, fetch_end) if provider == "yfinance" else twelve_fetch(wire, start, fetch_end, key_value)
                            if market == "IN" and isinstance(rows, DailySeries):
                                # Explicit calendar-only policy: never infer sessions from Yahoo placeholders.
                                prior = None
                                for day, _ in rows:
                                    if type(day) is not dt.date or not start <= day <= fetch_end or prior is not None and day <= prior:
                                        raise ValueError(f"{provider} returned invalid session date for {wire}")
                                    prior = day
                                excluded = [str(day) for day, _ in rows if day not in sessions_for_batch]
                                rows = DailySeries(((day, price) for day, price in rows if day in sessions_for_batch),
                                                   {**rows.metadata, "excluded_non_calendar_dates": excluded})
                            validate_series(rows, wire, market, start, fetch_end, minimum_rows, provider)
                            result[symbol] = rows
                        sessions = [day for day, _ in result[reference]]
                        if sessions != sessions_for_batch:
                            raise ValueError("Daily provider is missing exchange-calendar sessions or returned unexpected session dates")
                        if any([day for day, _ in rows] != sessions for rows in result.values()):
                            raise ValueError("Daily batch is missing reference-market sessions; no series was dropped")
                        return {s: result[s] for s in symbols}, {s: rows.metadata.get("excluded_non_calendar_dates", []) for s, rows in result.items()}
                    except ValueError as error:
                        latest = sessions_for_batch[-1]
                        if attempt or len(sessions_for_batch) <= minimum_rows or "invalid close" not in str(error) or f" on {latest}:" not in str(error):
                            raise
                        # Some sources append an unfinished close for the current session. Retry
                        # only when the final verified session itself is invalid; historical gaps fail.
                        sessions_for_batch = sessions_for_batch[:-1]
                        fetch_end = sessions_for_batch[-1]

            series, excluded_dates = _bounded(provider, fetch_batch)
            fetched = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
            basis = {s: rows.metadata["price_basis"] for s, rows in series.items()}
            result = Batch(series, {"market": market, "currency": MARKETS[market][0], "provider": provider,
                "source": "Yahoo Finance adjusted daily close" if provider == "yfinance" else "Twelve Data adjusted daily close",
                "fallback": provider == "twelve_data" and "yfinance" in providers, "stale": False,
                "fetched_at": fetched, "as_of": min(rows[-1][0] for rows in series.values()).isoformat(),
                "price_basis": next(iter(basis.values())) if len(set(basis.values())) == 1 else "per_symbol",
                "price_basis_by_symbol": basis, "provider_symbols": wires[provider],
                "session_basis": ("NSE calendar 5.7.2 and provider reference; special sessions excluded" if market == "IN" else "NYSE calendar 5.7.2 and provider reference"),
                "excluded_non_calendar_dates": excluded_dates})
            with _LOCK:
                _CACHE[(provider, key)] = (time.time(), deepcopy(result))
                _CACHE.move_to_end((provider, key))
                while len(_CACHE) > CACHE_LIMIT:
                    _CACHE.popitem(last=False)
            return result
        except (ValueError, OSError) as error:
            errors.append(f"{provider}: {error}")
    for provider, item in sorted(cached, key=lambda pair: pair[1][0] if pair[1] else 0, reverse=True):
        if item and now - item[0] <= STALE_TTL and all(len(s) >= minimum_rows for s in item[1].series.values()):
            result = deepcopy(item[1])
            result.metadata.update(stale=True, stale_since=dt.datetime.fromtimestamp(item[0] + CACHE_TTL, dt.timezone.utc).isoformat(timespec="seconds"))
            result.metadata["fallback"] = provider == "twelve_data" and "yfinance" in providers
            return result
    raise ValueError("Daily history unavailable; no compatible last-good batch. " + "; ".join(errors))
