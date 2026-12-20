"""Opt-in live daily-history coverage check. Prints metadata, never prices or keys."""
import argparse
import datetime as dt
import json
import math
from pathlib import Path
import sys
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend import daily_prices as daily
from backend import trading_sim as app


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--credentials-root', type=Path, help='Optional existing local .env directory; no files are copied')
    parser.add_argument('--start', type=dt.date.fromisoformat, default=dt.date(2024, 1, 2))
    parser.add_argument('--end', type=dt.date.fromisoformat, default=dt.date(2024, 3, 28))
    args = parser.parse_args()
    if args.credentials_root:
        app.ROOT = args.credentials_root.resolve()
    api_key = app.twelve_data_api_key()
    coverage, sessions = [], {}
    sectors = ['Nifty Bank', 'Nifty Auto', 'Nifty Financial Services', 'Nifty FMCG', 'Nifty IT', 'Nifty Pharma']
    for symbol, market in [('RELIANCE', 'IN'), ('TCS', 'IN'), ('NIFTY50', 'IN'), *[(s, 'IN') for s in sectors], ('AAPL', 'US')]:
        wire = daily.mapped_symbol(symbol, market, 'yfinance')
        row = {'symbol': symbol, 'yahoo_symbol': wire, 'twelve_symbol': daily.mapped_symbol(symbol, market, 'twelve_data')}
        try:
            series = daily._bounded('yfinance', lambda wire=wire: daily.read_yfinance(wire, args.start, args.end))
            row.update(rows_received=len(series), invalid_close_dates=[day.isoformat() for day, close in series if not math.isfinite(close) or close <= 0])
            daily.validate_series(series, wire, market, args.start, args.end, 3)
            expected = set(daily.market_sessions(args.start, args.end, market))
            observed = {day for day, _ in series}
            row.update(missing_calendar_sessions=sorted(str(day) for day in expected - observed), extra_calendar_sessions=sorted(str(day) for day in observed - expected))
            if expected != observed:
                raise ValueError('Yahoo history does not match the pinned exchange calendar')
            sessions[symbol] = {day for day, _ in series}
            row.update(status='validated', rows=len(series), first=series[0][0].isoformat(), last=series[-1][0].isoformat(),
                       currency=series.metadata['currency'], basis=series.metadata['price_basis'])
        except Exception as error:
            row.update(status='failed', error=str(error) if isinstance(error, ValueError) else type(error).__name__)
        coverage.append(row)
        print(json.dumps(row), flush=True)
    reference = sessions.get('NIFTY50')
    if reference:
        for row in coverage:
            if row['symbol'] in sessions and row['symbol'] != 'AAPL':
                row['missing_reference_sessions'] = len(reference - sessions[row['symbol']])
                row['extra_reference_sessions'] = len(sessions[row['symbol']] - reference)
    fallback_smoke = []
    for symbol, market in [('RELIANCE', 'IN'), ('TCS', 'IN'), ('NIFTY50', 'IN'), ('AAPL', 'US')]:
        wire = daily.mapped_symbol(symbol, market, 'twelve_data')
        try:
            series = daily._bounded('twelve_data', lambda wire=wire: daily.read_twelve_data(wire, args.start, args.end, api_key))
            daily.validate_series(series, wire, market, args.start, args.end, 3)
            missing = set(daily.market_sessions(args.start, args.end, market)) - {day for day, _ in series}
            fallback_smoke.append({'symbol': symbol, 'status': 'incomplete' if missing else 'validated', 'rows': len(series), 'currency': series.metadata['currency'], 'missing_calendar_sessions': sorted(str(day) for day in missing)})
        except ValueError as error:
            fallback_smoke.append({'symbol': symbol, 'status': 'failed', 'error': str(error)})
    try:
        with patch.object(daily, 'read_yfinance', side_effect=ValueError('Forced primary failure for fallback smoke')):
            batch = daily.load(['AAPL'], args.start, args.end, market='us', api_key=api_key)
        us_fallback = {**batch.metadata, 'status': 'validated atomic fallback', 'rows': len(batch.series['AAPL'])}
    except ValueError as error:
        us_fallback = {'status': 'blocked', 'error': str(error)}
    shorter_end = args.end - dt.timedelta(days=1)
    try:
        with patch.object(daily, 'read_yfinance', side_effect=ValueError('Forced primary failure for fallback smoke')):
            batch = daily.load(['AAPL'], args.start, shorter_end, market='us', api_key=api_key)
        shorter_fallback = {**batch.metadata, 'requested_end': str(shorter_end), 'status': 'validated atomic fallback', 'rows': len(batch.series['AAPL'])}
    except ValueError as error:
        shorter_fallback = {'requested_end': str(shorter_end), 'status': 'blocked', 'error': str(error)}
    try:
        batch = daily.load(sectors, args.start, args.end, market='india', api_key=api_key)
        radar = {**batch.metadata, 'status': 'validated candidate batch; publication unchanged'}
    except ValueError as error:
        radar = {'status': 'blocked; demo retained', 'error': str(error)}
    print(json.dumps({'start': args.start.isoformat(), 'end': args.end.isoformat(), 'twelve_key_configured': bool(api_key),
                      'coverage': coverage, 'twelve_data_smoke': fallback_smoke, 'us_atomic_fallback': us_fallback, 'us_shorter_fallback': shorter_fallback, 'radar': radar}, indent=2), flush=True)


if __name__ == '__main__':
    main()
