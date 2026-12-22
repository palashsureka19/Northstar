"""Offline provider failover, basis, session, cache and snapshot regression checks."""
import datetime as dt
import io
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
import json
import os
from pathlib import Path
import sys
import tempfile
import time
from threading import Thread
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse
from zoneinfo import ZoneInfo

from backend import daily_prices as daily
from backend import trading_sim as app
REAL_YAHOO = daily.read_yfinance
START, END = dt.date(2024, 1, 2), dt.date(2024, 1, 10)
DAYS = [START + dt.timedelta(days=i) for i in range(9) if (START + dt.timedelta(days=i)).weekday() < 5]


def fixture(wire, start=START, end=END, value=100):
    india = wire.endswith(('.NS', ':NSE')) or wire.startswith('^')
    indices = {y for y, _ in daily.INDICES.values()} | {t + ':NSE' for _, t in daily.INDICES.values()}
    index = wire in indices
    return daily.DailySeries([(d, value + i) for i, d in enumerate(DAYS) if start <= d <= end],
        {'symbol': wire.partition(':')[0], 'currency': 'INR' if india else 'USD',
         'exchange_timezone': 'Asia/Kolkata' if india else 'America/New_York', 'exchange': 'NSE' if india else 'NASDAQ',
         'instrument_type': 'INDEX' if index else 'EQUITY', 'price_basis': daily.INDEX if index else daily.ADJUSTED,
         'interval': '1day'})


class DailyTests(unittest.TestCase):
    def setUp(self):
        daily._CACHE.clear()
        self.enterContext(patch.dict(os.environ, {'VERCEL': '0'}))
        self.yahoo = self.enterContext(patch.object(daily, 'read_yfinance', side_effect=lambda wire, s, e: fixture(wire, s, e)))
        self.twelve = self.enterContext(patch.object(app, 'fetch_twelve_data', side_effect=lambda wire, s, e, key: fixture(wire, s, e, 200)))
        self.enterContext(patch.object(app, 'twelve_data_api_key', return_value='offline-fixture'))

    def load(self, names=('AAPL',), **kwargs):
        return daily.load(list(names), START, END, twelve_fetch=app.fetch_twelve_data, **kwargs)

    def test_liquidity_rejects_invalid_volume_and_uses_median_traded_value(self):
        values = [(dt.date(2024, 1, d), 10.0, volume) for d, volume in ((2, 100), (3, 200), (4, -1), (5, 300), (8, 400), (9, 500))]
        result = daily.traded_value(values)
        self.assertEqual(result, {'liquidity': 3000.0, 'liquidity_date': '2024-01-09'})
        self.assertEqual(daily.traded_value(values[:3]), {})

    def test_yahoo_attaches_dated_raw_volume_liquidity(self):
        import pandas as pd
        dates = pd.date_range('2024-01-02', periods=6, freq='B', tz='America/New_York')
        frame = pd.DataFrame({'Close': [10.0] * 6, 'Adj Close': [9.0] * 6, 'Volume': [100, 200, 300, 400, 500, 600]}, index=dates)
        ticker = SimpleNamespace(history=lambda **_: frame, history_metadata={'dataGranularity': '1d', 'instrumentType': 'EQUITY', 'exchangeTimezoneName': 'America/New_York', 'symbol': 'AAPL', 'currency': 'USD', 'exchangeName': 'NASDAQ'})
        with patch.dict(sys.modules, {'yfinance': SimpleNamespace(__version__='1.8.0', Ticker=lambda _: ticker)}):
            rows = REAL_YAHOO('AAPL', START, END)
        self.assertEqual(rows.metadata['liquidity'], 3500.0)
        self.assertEqual(rows.metadata['liquidity_date'], '2024-01-09')

    def test_yahoo_primary_and_adjusted_basis(self):
        output = self.load()
        self.assertEqual((output.metadata['provider'], output.metadata['currency'], output.metadata['price_basis']), ('yfinance', 'USD', daily.ADJUSTED))
        self.assertFalse(output.metadata['fallback'])
        self.assertEqual([call.args[0] for call in self.yahoo.call_args_list], ['AAPL', 'SPY'])
        self.twelve.assert_not_called()

    def test_entire_batch_restarts_after_partial_yahoo_failure(self):
        self.load()  # A cached single ticker must not be mixed into a later two-ticker batch.
        def primary(wire, start, end):
            if wire == 'MSFT':
                raise TimeoutError('offline timeout')
            return fixture(wire, start, end)
        self.yahoo.side_effect = primary
        output = self.load(('AAPL', 'MSFT'))
        self.assertTrue(output.metadata['fallback'])
        self.assertEqual(output.metadata['provider'], 'twelve_data')
        self.assertEqual([call.args[0] for call in self.twelve.call_args_list], ['AAPL', 'MSFT', 'SPY'])
        self.assertTrue(all(rows[0][1] == 200 for rows in output.series.values()))

    def test_invalid_primary_triggers_fallback_without_dropping_dates(self):
        for failure in ('nan', 'duplicate', 'currency', 'symbol', 'basis', 'interval', 'missing_session', 'truncated'):
            with self.subTest(failure=failure):
                daily._CACHE.clear()
                def bad(wire, start, end):
                    rows = fixture(wire, start, end)
                    if wire != 'AAPL':
                        return rows
                    if failure == 'nan': rows[0] = (rows[0][0], float('nan'))
                    elif failure == 'duplicate': rows[1] = rows[0]
                    elif failure == 'missing_session': rows.pop(2)
                    elif failure == 'truncated': rows[:] = rows[:2]
                    else: rows.metadata[{'currency': 'currency', 'symbol': 'symbol', 'basis': 'price_basis', 'interval': 'interval'}[failure]] = 'invalid'
                    return rows
                self.yahoo.side_effect = bad
                output = self.load()
                self.assertEqual(output.metadata['provider'], 'twelve_data')
                self.assertEqual([day for day, _ in output.series['AAPL']], DAYS)

    def test_holidays_and_special_sessions_follow_verified_reference(self):
        def holiday(wire, start, end):
            rows = fixture(wire, start, end)
            rows[:] = [(day, 100 + i) for i, day in enumerate(daily.market_sessions(start, end, 'US'))]
            return rows
        self.yahoo.side_effect = holiday
        output = daily.load(['AAPL', 'MSFT'], dt.date(2024, 1, 11), dt.date(2024, 1, 17), twelve_fetch=app.fetch_twelve_data)
        self.assertEqual(len(output.series['AAPL']), 4)
        self.assertNotIn(dt.date(2024, 1, 15), [day for day, _ in output.series['AAPL']])
        self.assertEqual(output.metadata['session_basis'], 'NYSE calendar 5.7.2 and provider reference')

    def test_india_batch_rejects_unverified_extra_sessions(self):
        start, end = dt.date(2020, 11, 13), dt.date(2020, 11, 17)
        extra_day = dt.date(2020, 11, 14)

        def primary(wire, first, last):
            rows = daily.DailySeries([(day, 100.0) for day in [dt.date(2020, 11, 13), extra_day, dt.date(2020, 11, 16), dt.date(2020, 11, 17)] if first <= day <= last],
                {'symbol': wire, 'currency': 'USD', 'exchange_timezone': 'America/New_York', 'exchange': 'NASDAQ',
                 'instrument_type': 'EQUITY', 'price_basis': daily.ADJUSTED, 'interval': '1day'})
            return rows

        self.yahoo.side_effect = primary
        with patch.object(daily, 'market_sessions', return_value=[dt.date(2020, 11, 13), dt.date(2020, 11, 16), dt.date(2020, 11, 17)]):
            with self.assertRaisesRegex(ValueError, 'exchange-calendar sessions'):
                daily.load(['AAPL'], start, end, twelve_fetch=app.fetch_twelve_data)

    def test_invalid_value_diagnostic_identifies_provider_symbol_date_and_type(self):
        day = dt.date(2024, 1, 2)
        rows = daily.DailySeries([(day, float('nan'))], {
            'symbol': '^NSEI', 'currency': 'INR', 'exchange_timezone': 'Asia/Kolkata', 'exchange': 'NSI',
            'instrument_type': 'INDEX', 'price_basis': daily.INDEX, 'interval': '1day'})
        with self.assertRaisesRegex(ValueError, r'yfinance.*\^NSEI.*2024-01-02.*NaN'):
            daily.validate_series(rows, '^NSEI', 'IN', day, day + dt.timedelta(days=1), 1, provider='yfinance')

    def test_india_historical_reference_nan_reports_provider_symbol_date_and_type(self):
        start, end = dt.date(2020, 1, 1), dt.date(2026, 12, 16)
        sessions = daily.market_sessions(start, end, 'IN')
        discrepant = [dt.date(2020, 11, 14), dt.date(2025, 2, 1), dt.date(2026, 1, 15)]
        raw_sessions = sorted([*sessions, *discrepant])

        def yahoo(wire, first, last):
            rows = daily.DailySeries([(day, 100.0) for day in raw_sessions if first <= day <= last],
                {'symbol': wire, 'currency': 'INR', 'exchange_timezone': 'Asia/Kolkata', 'exchange': 'NSE',
                 'instrument_type': 'INDEX' if wire == '^NSEI' else 'EQUITY',
                 'price_basis': daily.INDEX if wire == '^NSEI' else daily.ADJUSTED, 'interval': '1day'})
            if wire == '^NSEI':
                rows[:] = [(day, float('nan') if day == dt.date(2020, 11, 14) else value) for day, value in rows]
            return rows

        with patch.object(daily, 'read_yfinance', side_effect=yahoo):
            output = daily.load(['HDFCBANK'], start, end, market='IN', twelve_fetch=app.fetch_twelve_data)
            self.assertEqual([day for day, _ in output.series['HDFCBANK']], sessions)
            self.assertEqual(output.metadata['excluded_non_calendar_dates']['HDFCBANK'], [str(day) for day in discrepant])
            self.assertEqual(output.metadata['excluded_non_calendar_dates']['NIFTY50'], [str(day) for day in discrepant])
            self.assertIn('special sessions excluded', output.metadata['session_basis'])
            self.twelve.assert_not_called()
        daily._CACHE.clear()
        original = yahoo
        def missing_regular(wire, first, last):
            rows = original(wire, first, last)
            if wire == '^NSEI':
                rows[:] = [(day, float('nan') if day == dt.date(2026, 12, 15) else value) for day, value in rows]
            return rows
        with patch.object(daily, 'read_yfinance', side_effect=missing_regular):
            with patch.object(app, 'fetch_twelve_data', side_effect=ValueError('Twelve Data HTTP 404')):
                with self.assertRaisesRegex(ValueError, r'yfinance:.*\^NSEI.*2026-12-15.*NaN.*twelve_data: Twelve Data HTTP 404'):
                    daily.load(['HDFCBANK'], start, end, market='IN', twelve_fetch=app.fetch_twelve_data)

    def test_unpublished_final_index_close_uses_previous_completed_session(self):
        def yahoo(wire, first, last):
            rows = fixture(wire, first, last)
            if wire == '^NSEI' and last == END:
                rows[-1] = (END, float('nan'))
            return rows
        self.yahoo.side_effect = yahoo
        output = self.load(('HDFCBANK', 'TCS'), market='india', currency='INR')
        self.assertEqual(output.metadata['provider'], 'yfinance')
        self.assertEqual(output.metadata['as_of'], str(DAYS[-2]))
        self.assertEqual([day for day, _ in output.series['HDFCBANK']], DAYS[:-1])
        self.twelve.assert_not_called()

    def test_common_provider_gap_is_not_mistaken_for_a_market_holiday(self):
        def missing(wire, start, end, *args):
            rows = fixture(wire, start, end)
            rows[:] = rows[:-1]
            return rows
        self.yahoo.side_effect = missing
        self.twelve.side_effect = missing
        with self.assertRaisesRegex(ValueError, 'exchange-calendar sessions'):
            self.load()

    def test_source_market_and_window_aware_cache_and_defensive_copy(self):
        first = self.load()
        first.series['AAPL'][0] = (START, 999)
        again = self.load()
        self.assertEqual(again.series['AAPL'][0][1], 100)
        self.assertEqual(self.yahoo.call_count, 2)
        india = self.load(('TCS',), market='india', currency='INR')
        self.assertEqual(india.metadata['market'], 'IN')
        self.assertEqual(india.metadata['provider_symbols']['TCS'], 'TCS.NS')
        self.assertEqual(self.yahoo.call_count, 4)
        self.assertEqual(len(daily._CACHE), 2)

    def test_cache_capacity_is_bounded(self):
        with patch.object(daily, 'CACHE_LIMIT', 2):
            for symbol in ('AAPL', 'MSFT', 'TCS'):
                self.load((symbol,))
        self.assertEqual(len(daily._CACHE), 2)

    def test_stale_only_after_both_fail_and_never_beyond_retention(self):
        first = self.load()
        for key, (created, batch) in list(daily._CACHE.items()):
            daily._CACHE[key] = (created - daily.CACHE_TTL - 1, batch)
        self.yahoo.side_effect = ValueError('offline unavailable')
        self.twelve.side_effect = ValueError('offline rate limit')
        stale = self.load()
        self.assertTrue(stale.metadata['stale'])
        self.assertIn('stale_since', stale.metadata)
        self.assertEqual(stale.metadata['fetched_at'], first.metadata['fetched_at'])
        self.assertEqual(stale.series, first.series)
        for key, (created, batch) in list(daily._CACHE.items()):
            daily._CACHE[key] = (created - daily.STALE_TTL - 1, batch)
        with self.assertRaisesRegex(ValueError, 'no compatible last-good'):
            self.load()
        with self.assertRaises(ValueError):
            self.load(('MSFT',))

    def test_public_vercel_uses_yahoo_first(self):
        with patch.dict(os.environ, {'VERCEL': '1'}):
            output = self.load()
        self.assertTrue(self.yahoo.called)
        self.twelve.assert_not_called()
        self.assertEqual(output.metadata['provider'], 'yfinance')
        self.assertFalse(output.metadata['fallback'])

    def test_public_vercel_automatically_falls_back(self):
        self.yahoo.side_effect = ValueError('offline unavailable')
        with patch.dict(os.environ, {'VERCEL': '1'}):
            output = self.load()
        self.assertTrue(self.yahoo.called)
        self.assertTrue(self.twelve.called)
        self.assertEqual(output.metadata['provider'], 'twelve_data')
        self.assertTrue(output.metadata['fallback'])

    def test_radar_batch_fallback_reloads_every_required_index(self):
        names = ['Nifty Bank', 'Nifty Auto', 'Nifty Financial Services', 'Nifty FMCG', 'Nifty IT', 'Nifty Pharma']
        def primary(wire, start, end):
            if wire == '^CNXPHARMA': raise ValueError('offline missing ticker')
            return fixture(wire, start, end)
        self.yahoo.side_effect = primary
        output = self.load(names, market='india')
        self.assertEqual(set(output.series), set(names))
        self.assertEqual(self.twelve.call_count, 7, 'six sectors plus Nifty reference must all restart')
        self.assertTrue(all(series[0][1] == 200 for series in output.series.values()))
        self.assertEqual(output.metadata['price_basis'], daily.INDEX)

    def test_provider_timeout_falls_back_and_late_yahoo_cannot_poison_cache(self):
        def slow(wire, start, end):
            time.sleep(.08)
            return fixture(wire, start, end)
        self.yahoo.side_effect = slow
        with patch.object(daily, 'BATCH_TIMEOUT', .02):
            output = self.load()
        self.assertEqual(output.metadata['provider'], 'twelve_data')
        self.assertTrue(output.metadata['fallback'])
        self.assertTrue(all(key[0] == 'twelve_data' for key in daily._CACHE))

    def test_sma_default_market_benchmark_and_mixed_index_basis(self):
        request = {'ticker': 'RELIANCE', 'market': 'india', 'start': str(START), 'end': str(END), 'fast': 1, 'slow': 2, 'fee': 0, 'slippage': 0}
        output = app.run_sma(request)
        self.assertEqual(output['parameters']['benchmark_ticker'], 'NIFTY50')
        self.assertEqual(output['parameters']['benchmark_source'], 'yfinance')
        self.assertEqual(output['price_basis'], 'per_symbol')
        self.assertEqual(output['price_basis_by_symbol'], {'RELIANCE': daily.ADJUSTED, 'NIFTY50': daily.INDEX})

    def test_market_aliases_currency_and_identity(self):
        for alias in ('india', 'IN', 'in'):
            self.assertEqual(daily.market_code(alias), 'IN')
        self.assertEqual(daily.market_code(None), 'US')
        self.assertEqual(daily.mapped_symbol('RELIANCE', 'IN', 'yfinance'), 'RELIANCE.NS')
        self.assertEqual(daily.mapped_symbol('NIFTY50', 'IN', 'yfinance'), '^NSEI')
        for names, kwargs in [(('TCS.NS',), {}), (('TCS',), {'market': 'india', 'currency': 'USD'}), (('NIFTY50', '^NSEI'), {'market': 'india'})]:
            with self.assertRaises(ValueError): self.load(names, **kwargs)
        self.yahoo.assert_not_called()

    def test_exchange_local_completed_day_cutoffs_and_dst(self):
        end = dt.date(2024, 6, 3)
        for market, hour, minute, expected in [('IN', 10, 0, 31), ('IN', 10, 31, 3), ('US', 20, 0, 31), ('US', 20, 31, 3)]:
            now = dt.datetime(2024, 6, 3, hour, minute, tzinfo=dt.timezone.utc)
            self.assertEqual(daily.complete_through(end, market, now).day, expected)

    def test_early_and_evening_session_closes_come_from_the_calendar(self):
        self.assertEqual(daily.complete_through(dt.date(2024, 11, 29), 'US', dt.datetime(2024, 11, 29, 18, 31, tzinfo=dt.timezone.utc)), dt.date(2024, 11, 29))
        self.assertEqual(daily.complete_through(dt.date(2024, 11, 1), 'IN', dt.datetime(2024, 11, 1, 11, 0, tzinfo=dt.timezone.utc)), dt.date(2024, 10, 31))
        self.assertEqual(daily.complete_through(dt.date(2024, 11, 1), 'IN', dt.datetime(2024, 11, 1, 14, 1, tzinfo=dt.timezone.utc)), dt.date(2024, 11, 1))

    def test_timeout_is_bounded_and_cannot_publish_late_cache(self):
        with patch.object(daily, 'BATCH_TIMEOUT', .02):
            began = time.monotonic()
            with self.assertRaisesRegex(ValueError, 'timed out'):
                daily._bounded('yfinance', lambda: time.sleep(.1))
            self.assertLess(time.monotonic() - began, .5)
        self.assertEqual(len(daily._CACHE), 0)

    def test_api_batches_pairs_and_frontier_with_benchmark(self):
        self.yahoo.side_effect = ValueError('offline unavailable')
        for kind, function in [('pairs_trading', 'pairs_trading'), ('efficient_frontier', 'efficient_frontier')]:
            daily._CACHE.clear()
            with patch.object(app.strategies, function, return_value={}) as model:
                output = app.analyze({'kind': kind, 'tickers': ['AAPL', 'MSFT'], 'start': str(START), 'end': str(END)})
            self.assertEqual(output['provider'], 'twelve_data')
            self.assertTrue(all(rows[0][1] == 200 for rows in model.call_args.args))
            self.assertEqual(set(output['provider_symbols']), {'AAPL', 'MSFT', 'SPY'})

    def test_saved_snapshots_roundtrip_and_legacy_is_not_backfilled(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(app, 'DB', Path(folder) / 'runs.sqlite3'):
            app.init_db()
            legacy = {'ticker': 'AAPL', 'source': 'Twelve Data adjusted daily close', 'result': {'metrics': {'total_return': .1}}}
            app.save_run('AAPL', legacy['source'], legacy)
            self.assertEqual(app.saved_run(1), legacy)
            self.assertNotIn('market', app.recent_runs()[0])
            current = app.run_sma({'ticker': 'TCS', 'market': 'india', 'start': str(START), 'end': str(END), 'fast': 1, 'slow': 2, 'fee': 0, 'slippage': 0, 'benchmark_ticker': ''})
            app.save_run('TCS', current['source'], current)
            self.assertEqual(app.saved_run(2), current)
            self.assertEqual(app.recent_runs()[0]['currency'], 'INR')
            self.assertEqual(current['parameters']['benchmark_source'], None)

    def test_csv_and_options_do_not_use_daily_providers(self):
        self.yahoo.side_effect = AssertionError('no network')
        self.twelve.side_effect = AssertionError('no network')
        imported = 'date,close\n' + '\n'.join(f'{d},{100+i}' for i, d in enumerate(DAYS))
        output = app.run_sma({'ticker': 'DEMO', 'csv': imported, 'start': str(START), 'end': str(END), 'fast': 1, 'slow': 2, 'fee': 0, 'slippage': 0})
        self.assertEqual(output['source'], 'CSV import')
        self.assertEqual(output['price_basis'], 'as_imported')
        self.assertNotIn('currency', output)
        self.yahoo.assert_not_called()
        self.twelve.assert_not_called()

    def test_http_metadata_and_history_use_a_disposable_store(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(app, 'DB', Path(folder) / 'runs.sqlite3'):
            app.init_db()
            server = ThreadingHTTPServer(('127.0.0.1', 0), app.Handler)
            worker = Thread(target=server.serve_forever, daemon=True)
            worker.start()
            try:
                client = HTTPConnection('127.0.0.1', server.server_port, timeout=5)
                payload = {'ticker': 'TCS', 'market': 'india', 'currency': 'INR', 'start': str(START), 'end': str(END), 'fast': 1, 'slow': 2, 'fee': 0, 'slippage': 0, 'benchmark_ticker': ''}
                client.request('POST', '/api/run', json.dumps(payload), {'Content-Type': 'application/json'})
                response = client.getresponse()
                snapshot = json.loads(response.read())
                self.assertEqual(response.status, 200)
                self.assertEqual((snapshot['market'], snapshot['currency'], snapshot['provider']), ('IN', 'INR', 'yfinance'))
                client.request('GET', '/api/runs')
                summaries = json.loads(client.getresponse().read())
                self.assertEqual(summaries[0]['currency'], 'INR')
                client.request('GET', '/api/runs/1')
                self.assertEqual(json.loads(client.getresponse().read()), snapshot)
                client.close()
            finally:
                server.shutdown()
                server.server_close()
                worker.join(timeout=5)


class ReaderTests(unittest.TestCase):
    def test_provider_errors_do_not_expose_raw_or_encoded_keys(self):
        key = 'offline/key+only'
        payload = {'status': 'error', 'message': 'Invalid API key offline/key+only offline%2Fkey%2Bonly'}
        with patch.object(daily.urllib.request, 'urlopen', return_value=io.BytesIO(json.dumps(payload).encode())):
            with self.assertRaises(ValueError) as error:
                daily.read_twelve_data('AAPL', START, END, key)
        self.assertNotIn(key, str(error.exception))
        self.assertNotIn('offline%2Fkey%2Bonly', str(error.exception))

    def test_yahoo_uses_adj_close_once_and_preserves_exchange_session_date(self):
        class Stamp:
            tzinfo = ZoneInfo('Asia/Kolkata')
            def tz_convert(self, zone):
                self.zone = zone
                return self
            def date(self): return START
        stamp = Stamp()
        class Column:
            def items(self): return [(stamp, 98.0)]
        class Frame:
            empty = False
            def __contains__(self, key): return key in {'Adj Close', 'Close'}
            def __getitem__(self, key):
                self.column = key
                return Column()
        frame = Frame()
        ticker = SimpleNamespace(history=lambda **kwargs: frame, history_metadata={'symbol': 'TCS.NS', 'currency': 'INR', 'exchangeName': 'NSI', 'exchangeTimezoneName': 'Asia/Kolkata', 'instrumentType': 'EQUITY', 'dataGranularity': '1d'})
        with patch.dict(sys.modules, {'yfinance': SimpleNamespace(Ticker=lambda symbol: ticker, __version__='1.8.0')}), patch.object(ticker, 'history', return_value=frame) as history:
            rows = daily.read_yfinance('TCS.NS', START, END)
        self.assertEqual(rows, [(START, 98.0)])
        self.assertEqual(frame.column, 'Adj Close')
        self.assertEqual(stamp.zone, 'Asia/Kolkata')
        kwargs = history.call_args.kwargs
        self.assertFalse(kwargs['auto_adjust'])
        self.assertFalse(kwargs['actions'])
        self.assertFalse(kwargs['repair'])
        self.assertEqual(kwargs['end'], str(END + dt.timedelta(days=1)))

    def test_twelve_adjust_all_and_nse_exchange_are_explicit(self):
        payload = {'meta': {'symbol': 'TCS', 'currency': 'INR', 'exchange': 'NSE', 'exchange_timezone': 'Asia/Kolkata', 'type': 'Common Stock', 'interval': '1day'},
                   'values': [{'datetime': str(day), 'close': str(100+i)} for i, day in enumerate(DAYS)]}
        with patch.object(daily.urllib.request, 'urlopen', return_value=io.BytesIO(json.dumps(payload).encode())) as get:
            rows = daily.read_twelve_data('TCS:NSE', START, END, 'offline-key')
        daily.validate_series(rows, 'TCS:NSE', 'IN', START, END, 3)
        query = parse_qs(urlparse(get.call_args.args[0].full_url).query)
        self.assertEqual(query['adjust'], ['all'])
        self.assertEqual(query['interval'], ['1day'])
        self.assertEqual(query['exchange'], ['NSE'])
        self.assertEqual(query['end_date'], [str(END) + ' 23:59:59'])
        self.assertEqual(query['timezone'], ['Exchange'])
        self.assertEqual(get.call_args.kwargs['timeout'], daily.HTTP_TIMEOUT)


if __name__ == '__main__':
    unittest.main()
