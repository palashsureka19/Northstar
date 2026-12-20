"""Vercel's file-based Python function. No listener, SQLite, or background work."""
from decimal import Decimal
from http.server import BaseHTTPRequestHandler
import json
import os
from urllib.parse import parse_qs, urlsplit


MAX_REQUEST_BYTES = 3 * 1024 * 1024
MAX_RESPONSE_BYTES = 4 * 1024 * 1024
MAX_DAILY_ROWS = 5_000
POST_ACTIONS = {'run', 'analyze', 'yahoo-fundamentals'}


class handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass  # Do not log request paths, parameters, or price inputs.

    def respond(self, status, result):
        body = json.dumps(result, allow_nan=False, separators=(',', ':')).encode('utf-8')
        if len(body) > MAX_RESPONSE_BYTES:
            status = 413
            body = b'{"error":"Result is too large for hosted analysis; shorten the range or reduce simulated paths."}'
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self.dispatch()

    def do_POST(self):
        self.dispatch()

    def dispatch(self):
        # Enable only after configuring Vercel Authentication for all URLs.
        if os.environ.get('NORTHSTAR_ENABLE_API') != '1':
            return self.respond(503, {'error': 'Hosted API is disabled. Check Vercel deployment settings.'})
        if self.headers.get('Sec-Fetch-Site', 'same-origin') not in {'same-origin', 'none'}:
            return self.respond(403, {'error': 'Use the dashboard on this origin.'})
        try:
            url = urlsplit(self.path)
            action = url.path.removeprefix('/api/') if url.path.startswith('/api/') else ''
            if action == 'workbench':  # Support the rewritten URL as well as the original API path.
                actions = parse_qs(url.query, max_num_fields=4).get('action', [])
                action = actions[0] if len(actions) == 1 else ''
        except ValueError:
            return self.respond(400, {'error': 'Invalid request URL.'})

        if self.command == 'GET' and action == 'market-watch':
            from backend.market_watch import snapshot
            return self.respond(200, snapshot())
        if self.command != 'POST' or action not in POST_ACTIONS:
            return self.respond(404, {'error': 'Not found'})
        if self.headers.get_content_type() != 'application/json':
            return self.respond(415, {'error': 'Send an application/json request.'})
        size = self.headers.get('Content-Length', '')
        if not size.isascii() or not size.isdecimal() or len(size) > 10:
            return self.respond(411, {'error': 'A valid Content-Length is required.'})
        if int(size) > MAX_REQUEST_BYTES:
            return self.respond(413, {'error': 'Request exceeds 3 MiB. Use a smaller CSV.'})
        try:
            fields = json.loads(self.rfile.read(int(size)), parse_float=Decimal if action == 'run' else None)
            if not isinstance(fields, dict):
                return self.respond(400, {'error': 'Expected a JSON object.'})
            if fields.get('kind') != 'intraday_seasonality' and any(
                isinstance(fields.get(key), str) and len(fields[key].splitlines()) > MAX_DAILY_ROWS + 1
                for key in ('csv', 'benchmark_csv')
            ):
                return self.respond(413, {'error': f'Hosted daily CSVs support up to {MAX_DAILY_ROWS:,} price rows per file.'})
            if action == 'yahoo-fundamentals':
                from backend.yahoo_fundamentals import lookup
                result = (lookup(str(fields.get('ticker', '')), mode='dcf')
                          if fields.get('mode') == 'dcf' else lookup(str(fields.get('ticker', ''))))
            else:
                from backend.trading_sim import analyze, run_sma
                result = run_sma(fields) if action == 'run' else analyze(fields)
            return self.respond(200, result)
        except ValueError as exc:
            message = str(exc)
            key = os.environ.get('TWELVEDATA_API_KEY')
            if key:
                message = message.replace(key, '[redacted]')
            return self.respond(400, {'error': message[:400]})
        except (KeyError, TypeError, ArithmeticError, RecursionError):
            return self.respond(400, {'error': 'Invalid analysis inputs.'})
        except Exception:
            return self.respond(500, {'error': 'Analysis could not be completed. Try again.'})
