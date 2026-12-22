"""Offline checks for the stateless Vercel entry point and upload allowlist."""
import contextlib
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
import json
import os
from pathlib import Path
import runpy
import sys
from tempfile import TemporaryDirectory
from threading import Thread
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


class HostedChecks(unittest.TestCase):
    @contextlib.contextmanager
    def service(self, enabled):
        self.assertTrue((ROOT / 'api/workbench.py').is_file(), 'Missing hosted API entry point')
        from api.workbench import handler
        with patch.dict(os.environ, {'NORTHSTAR_ENABLE_API': enabled}), patch('sqlite3.connect', side_effect=AssertionError('Hosted routes cannot use SQLite')):
            with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server:
                thread = Thread(target=server.serve_forever)
                thread.start()
                try:
                    yield server.server_port
                finally:
                    server.shutdown()
                    thread.join()

    def request(self, port, path, body=None, headers=None):
        with contextlib.closing(HTTPConnection('127.0.0.1', port, timeout=5)) as connection:
            if body is None:
                connection.request('GET', path)
            else:
                connection.request('POST', path, json.dumps(body), headers or {'Content-Type': 'application/json'})
            response = connection.getresponse()
            self.assertEqual(response.getheader('Cache-Control'), 'no-store')
            return response.status, json.loads(response.read())

    def test_endpoint_is_disabled_until_configured(self):
        with self.service('') as port:
            self.assertEqual(self.request(port, '/api/market-watch')[0], 503)

    def test_sma_returns_actual_result_without_server_history(self):
        with self.service('1') as port:
            body = {'ticker': 'TEST', 'start': '2024-01-01', 'end': '2024-01-05', 'fast': '1', 'slow': '2',
                    'fee': '0', 'slippage': '0', 'benchmark_ticker': '', 'csv': 'date,close\n2024-01-01,10\n2024-01-02,12\n2024-01-03,9\n2024-01-04,7\n2024-01-05,8'}
            status, saved = self.request(port, '/api/workbench?action=run', body)
            self.assertEqual(status, 200, saved)
            self.assertEqual(saved['ticker'], 'TEST')
            self.assertEqual(len(saved['result']['trades']), 2)
            self.assertEqual(self.request(port, '/api/runs')[0], 404)
            self.assertEqual(self.request(port, '/api/runs/1')[0], 404)

    def test_analysis_and_market_routes_keep_current_contracts(self):
        with self.service('1') as port:
            status, payload = self.request(port, '/api/analyze', {'kind': 'market_making', 'events': 10})
            self.assertEqual(status, 200, payload)
            self.assertTrue(payload['result']['synthetic'])
            self.assertEqual(self.request(port, '/api/workbench?action=market-watch')[1]['region'], 'India')
            with patch('backend.yahoo_fundamentals.lookup', return_value={'ticker': 'AAPL', 'market_price': 42}):
                self.assertEqual(self.request(port, '/api/yahoo-fundamentals', {'ticker': 'AAPL'}), (200, {'ticker': 'AAPL', 'market_price': 42}))

    def test_invalid_requests_are_rejected_before_computation(self):
        with self.service('1') as port, patch('backend.trading_sim.analyze', side_effect=AssertionError('Invalid request reached the model')):
            path = '/api/analyze'
            self.assertEqual(self.request(port, path, {}, {'Content-Type': 'text/plain'})[0], 415)
            self.assertEqual(self.request(port, path, {}, {'Content-Type': 'application/json', 'Content-Length': str(3 * 1024 * 1024 + 1)})[0], 413)
            self.assertEqual(self.request(port, path, {}, {'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site'})[0], 403)
            self.assertEqual(self.request(port, path, [1])[0], 400)
            self.assertEqual(self.request(port, '/api/workbench?action=unknown', {})[0], 404)

    def test_hosted_provider_credentials_are_environment_only(self):
        from backend import trading_sim
        with TemporaryDirectory() as temp, patch.object(trading_sim, 'ROOT', Path(temp)):
            (Path(temp) / '.env').write_text('TWELVEDATA_API_KEY=fixture-not-a-real-key', encoding='utf-8')
            with patch.dict(os.environ, {'VERCEL': '1', 'TWELVEDATA_API_KEY': ''}):
                self.assertEqual(trading_sim.twelve_data_api_key(), '')

    def test_upload_sources_exclude_local_artifacts(self):
        path = ROOT / 'scripts/prepare_vercel.py'
        self.assertTrue(path.is_file(), 'Missing safe deployment export')
        with TemporaryDirectory() as temp:
            output = Path(temp) / 'source'
            export = runpy.run_path(str(path))['export_project']
            fixture = Path(temp) / 'fixture'
            export(ROOT, fixture)
            for name in ('.env', 'trading_sim.sqlite3', 'frontend/src/assets/private.csv', '.claude/settings.local.json'):
                planted = fixture / name
                planted.parent.mkdir(parents=True, exist_ok=True)
                planted.write_bytes(b'fixture only')
            export(fixture, output)
            actual = {p.relative_to(output).as_posix() for p in output.rglob('*') if p.is_file()}
            self.assertLessEqual(len(actual), 84)
            self.assertIn('backend/correlation_galaxy.py', actual)
            radar = json.loads((output / 'frontend/public/radar.json').read_text(encoding='utf-8'))
            self.assertIs(radar['demo'], True)
            self.assertEqual(radar['as_of'], radar['curve'][-1]['date'])
            self.assertTrue({'vercel.json', 'api/workbench.py', 'trading_sim.py', 'backend/trading_sim.py', 'backend/daily_prices.py', 'strategies/__init__.py', 'frontend/src/App.tsx', 'frontend/package-lock.json'}.issubset(actual))
            for name in actual:
                self.assertFalse(any(part.startswith('.') for part in name.split('/')), name)
                self.assertFalse(name.endswith(('.csv', '.sqlite3', '.log')), name)
                self.assertFalse(any(part in {'tests', 'node_modules', 'dist', 'graphify-out'} for part in name.split('/')), name)
            config = json.loads((output / 'vercel.json').read_text(encoding='utf-8'))
            self.assertEqual(config['outputDirectory'], 'frontend/dist')
            self.assertTrue(config['buildCommand'].endswith('--mode vercel'))
            self.assertLessEqual(config['functions']['api/workbench.py']['maxDuration'], 60)


if __name__ == '__main__':
    unittest.main()
