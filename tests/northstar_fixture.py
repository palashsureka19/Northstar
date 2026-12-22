"""Serve the scratch dashboard and real API with disposable data and no live providers."""
from __future__ import annotations

import argparse
import datetime as dt
from functools import partial
import io
import json
import math
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit

FIXTURE_KEY = "northstar-fixture"
FIRST_PRICE_DATE = dt.date(2020, 1, 1)
LAST_PRICE_DATE = dt.date(2026, 12, 9)
PRICE_SHAPES = {
    "AAPL": (100, .047, 8, 3, 3.5),
    "MSFT": (135, .061, 9, 4, 5.5),
    "SPY": (210, .078, 4, 1, 7),
}


def twelve_data_response(request, *, timeout):
    url = urlsplit(request.full_url)
    query = parse_qs(url.query)
    if (url.scheme, url.netloc, url.path) != ("https", "api.twelvedata.com", "/time_series") or any(
        query.get(key) != [value]
        for key, value in {"apikey": FIXTURE_KEY, "interval": "1day", "adjust": "all"}.items()
    ):
        raise ValueError("Unexpected Twelve Data fixture request")
    symbol, = query["symbol"]
    if symbol not in PRICE_SHAPES:
        raise ValueError(f"Unexpected Twelve Data fixture ticker: {symbol}")
    start = max(dt.date.fromisoformat(query["start_date"][0]), FIRST_PRICE_DATE)
    end = min(dt.datetime.fromisoformat(query["end_date"][0]).date(), LAST_PRICE_DATE)
    base, trend, swing, ripple, period = PRICE_SHAPES[symbol]
    values = []
    for offset in range((end - FIRST_PRICE_DATE).days, (start - FIRST_PRICE_DATE).days - 1, -1):
        day = FIRST_PRICE_DATE + dt.timedelta(days=offset)
        if day.weekday() < 5:
            close = base + trend * offset + swing * math.sin(offset / 11) + ripple * math.sin(offset / period)
            values.append({"datetime": day.isoformat(), "close": f"{close:.4f}"})
    return io.BytesIO(json.dumps({"status": "ok", "values": values}).encode())


def yahoo_ticker(symbol):
    if symbol != "AAPL":
        raise ValueError("Unexpected Yahoo Finance fixture ticker")
    return SimpleNamespace(info={
        "shortName": "Apple Inc.", "currency": "USD", "trailingEps": 6.0, "forwardEps": 7.2, "currentPrice": 192.0,
    })


def deny_outbound(event, args):
    if event in {"socket.connect", "socket.sendto", "socket.sendmsg"} or (
        event in {"socket.getaddrinfo", "socket.gethostbyname", "socket.gethostbyaddr"} and args[0] != "127.0.0.1"
    ):
        raise RuntimeError("Unexpected outbound networking in Northstar fixture")


def seed_legacy(app):
    ticker, source = "LEGACY", "CSV import"
    first = dt.date(2000, 1, 1)
    prices = [(first + dt.timedelta(days=i), close) for i, close in enumerate((10, 12, 9, 7, 8))]
    result = app.backtest(prices, 1, 2, 40, 60)
    # Project today's values to the old schema so additive fields don't leak into the replay case.
    legacy = {key: result[key] for key in ("risk_metrics", "equity", "price_series", "trades")}
    legacy["metrics"] = {
        key: result["metrics"][key] for key in ("total_return", "annualized_return", "volatility", "sharpe", "max_drawdown", "trades")
    }
    legacy["benchmark"] = None
    legacy["comparisons"] = [app.buy_hold(prices, f"{ticker} buy-and-hold")]
    app.save_run(ticker, source, {
        "ticker": ticker, "fast": 1, "slow": 2, "source": source,
        "from": first.isoformat(), "to": prices[-1][0].isoformat(), "result": legacy,
    })


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source_root", type=Path)
    parser.add_argument("temp_db_dir", type=Path)
    seed = parser.add_mutually_exclusive_group()
    seed.add_argument("--hosted", action="store_true", help="serve the Vercel adapter without SQLite")
    seed.add_argument("--legacy", action="store_true", help="seed one full legacy snapshot")
    seed.add_argument("--sparse-legacy", action="store_true", help="seed one legacy snapshot without chart data")
    args = parser.parse_args()
    root, db_dir = args.source_root.resolve(), args.temp_db_dir.resolve()
    if not (root / "trading_sim.py").is_file() or not (root / "backend" / "trading_sim.py").is_file() or not (root / "frontend" / "dist" / "index.html").is_file():
        parser.error("source_root must contain trading_sim.py and built frontend/dist/index.html")
    if db_dir.is_relative_to(root):
        parser.error("temp_db_dir must be outside source_root")
    db_dir.mkdir(exist_ok=True)
    if any(db_dir.iterdir()):
        parser.error("temp_db_dir must be empty")

    sys.addaudithook(deny_outbound)
    sys.path.insert(0, str(root))
    from backend import trading_sim as app

    def start_date_response(data):
        # Fixture uses a deterministic NYSE calendar without optional calendar packages.
        from bisect import bisect_left
        if data.get('example') is True:
            start, end = dt.date(2020, 1, 1), dt.date(2025, 12, 31)
            days = [start + dt.timedelta(days=i) for i in range((end - start).days + 1)
                    if (start + dt.timedelta(days=i)).weekday() < 5]
            prices = [(day, 100 + i * .04 + 15 * math.sin(i / 21) + 7 * math.sin(i / 8)) for i, day in enumerate(days)]
            fast, slow, fee, slip, capital, source = 20, 50, 5, 5, 10000, 'Synthetic fixture; not market data'
        else:
            text = data.get('csv')
            if not isinstance(text, str) or not text.strip():
                raise ValueError('Start-date tests need the recorded history')
            prices = app.prices_from_csv(text)
            start, end = dt.date.fromisoformat(data['start']), dt.date.fromisoformat(data['end'])
            fast, slow = int(data['fast']), int(data['slow'])
            fee, slip, capital = float(data['fee']), float(data['slippage']), float(data['capital'])
            source = str(data.get('source') or 'CSV import')
        calendar = [day for day, _ in prices]
        by_day = dict(prices)
        start_month = start.replace(day=1)
        count = (end.year - start.year) * 12 + end.month - start.month + 1
        months = [dt.date((start_month.year * 12 + start_month.month - 1 + offset) // 12,
                          (start_month.year * 12 + start_month.month - 1 + offset) % 12 + 1, 1)
                  for offset in range(max(0, count - 72), count)]

        def cell_for(month, horizon, replay=False):
            index = month.year * 12 + month.month - 1 + horizon
            boundary = dt.date(index // 12, index % 12 + 1, 1)
            x = month.year * 12 + month.month - 1
            cell = {'month': month.strftime('%Y-%m'), 'months': horizon, 'x': x, 'y': horizon, 'boundary': str(boundary)}
            if boundary > end + dt.timedelta(days=1):
                return {**cell, 'status': 'unfinished_horizon'}, None
            first, stop = bisect_left(calendar, month), bisect_left(calendar, boundary)
            sessions = calendar[first:stop]
            if not sessions or sessions[0] < start:
                return {**cell, 'status': 'partial_start_month'}, None
            if first < slow or calendar[first - slow] < start:
                return {**cell, 'status': 'insufficient_warmup'}, None
            needed = calendar[first - slow:stop]
            if any(day not in by_day for day in needed) or len(sessions) < 2:
                return {**cell, 'status': 'missing_history'}, None
            segment = [(day, by_day[day]) for day in needed]
            run = app.backtest(segment, fast, slow, fee, slip, capital=capital,
                               evaluation_start=slow, include_details=replay)
            passive = [capital / (1 + (fee + slip) / 10000) * by_day[day] / by_day[sessions[0]] for day in sessions]
            passive_return = passive[-1] / capital - 1
            cell.update(status='complete', start=str(sessions[0]), end=str(sessions[-1]),
                        strategy_return=run['total_return'], buy_hold_return=passive_return,
                        excess_pp=round((run['total_return'] - passive_return) * 100, 10),
                        max_drawdown=run['max_drawdown'], fills=run['trades'])
            detail = {'dates': [str(day) for day in sessions], 'strategy': run['values'],
                      'buy_hold': passive, 'fills': run.get('fills', [])} if replay else None
            return cell, detail

        settings = {'ticker': str(data.get('ticker') or 'SYNTHETIC'), 'market': 'US', 'currency': 'USD',
                    'source': source, 'start': str(start), 'end': str(end),
                    'history_from': str(calendar[0]), 'history_to': str(calendar[-1]), 'fast': fast, 'slow': slow,
                    'fee': fee, 'slippage': slip, 'capital': capital, 'synthetic': bool(data.get('example')),
                    'total_start_months': count, 'displayed_start_months': len(months)}
        selection = data.get('replay')
        if selection is not None:
            month = next((m for m in months if m.strftime('%Y-%m') == selection.get('month')), None)
            if month is None:
                raise ValueError('Choose a start month in this recorded sweep')
            cell, replay = cell_for(month, selection['months'], True)
            if replay is None:
                raise ValueError(f'Window is unavailable: {cell["status"]}')
            return {'settings': settings, 'cell': cell, 'replay': replay}
        cells = [cell_for(month, horizon)[0] for month in months for horizon in (3, 6, 12, 24)]
        annual = [cell for cell in cells if cell['months'] == 12 and cell['status'] == 'complete']
        return {'settings': settings, 'months': [m.strftime('%Y-%m') for m in months],
                'horizons': [3, 6, 12, 24], 'cells': cells,
                'summary': {'wins': sum(cell['excess_pp'] > 0 for cell in annual), 'complete': len(annual)}}

    original_analyze = app.analyze
    def fixture_analyze(data):
        if data.get('kind') == 'sector_rotation':
            from backend import sector_rotation
            result = sector_rotation.demo_payload(
                momentum_window=data.get('momentum_window', sector_rotation.DEFAULT_MOMENTUM),
                today=LAST_PRICE_DATE,
            )
            return {'kind': 'sector_rotation', 'source': result['source'], 'result': result}
        if data.get('kind') == 'sma_start_dates':
            return {'kind': 'sma_start_dates', 'source': 'Recorded SMA history',
                    'result': start_date_response(data)}
        return original_analyze(data)
    app.analyze = fixture_analyze
    app.twelve_data_api_key = lambda: FIXTURE_KEY
    app.urllib.request.urlopen = twelve_data_response
    from tests.daily_test_support import model_price_boundary
    model_price_boundary(allow_http_fixture=True).start()
    sys.modules["yfinance"] = SimpleNamespace(Ticker=yahoo_ticker)
    fixed_ist = dt.datetime(2026, 12, 9, 10, tzinfo=app.market_watch.IST)
    app.market_watch.snapshot = partial(app.market_watch.snapshot, now=fixed_ist)

    # The launcher owns the parent directory and removes it after killing the fixture.
    with TemporaryDirectory(prefix="fixture-", dir=db_dir) as workspace:
        app.DB = Path(workspace) / "runs.sqlite3"
        request_handler = app.Handler
        if args.hosted:
            from api.workbench import handler
            os.environ['NORTHSTAR_ENABLE_API'] = '1'
            rewrites = {row['source']: row['destination'] for row in json.loads((root / 'vercel.json').read_text(encoding='utf-8'))['rewrites']}

            class HostedFixture(handler, app.Handler):
                def do_GET(self):
                    if self.path.startswith('/api/'):
                        self.path = rewrites.get(self.path, self.path)
                        return handler.do_GET(self)
                    return app.Handler.do_GET(self)

                def do_POST(self):
                    self.path = rewrites.get(self.path, self.path)
                    return handler.do_POST(self)

            request_handler = HostedFixture
        else:
            app.init_db()
        if args.legacy:
            seed_legacy(app)
        elif args.sparse_legacy:
            app.save_run("OLD", "CSV import", {
                "ticker": "OLD", "source": "CSV import",
                "result": {"metrics": {"total_return": 0}, "legacy_note": {"keep": [1, None]}},
            })
        with app.ThreadingHTTPServer(("127.0.0.1", 0), request_handler) as server:
            print(server.server_port, flush=True)
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass


if __name__ == "__main__":
    main()
