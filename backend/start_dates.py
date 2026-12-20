"""Start-month robustness on one frozen history; no providers or persistence."""
from bisect import bisect_left
import datetime as dt
import math

from backend import daily_prices
HORIZONS = (3, 6, 12, 24)
MAX_MONTHS = 72


def month_after(first, offset):
    index = first.year * 12 + first.month - 1 + offset
    return dt.date(index // 12, index % 12 + 1, 1)


def start_date_surface(data):
    from backend.trading_sim import _analysis_number, backtest, date_range, prices_from_csv, ticker_symbol

    synthetic = data.get('example', False)
    if type(synthetic) is not bool:
        raise ValueError('example must be a JSON boolean')
    if synthetic:
        days = daily_prices.market_sessions(dt.date(2020, 1, 1), dt.date(2025, 12, 31), 'US')
        rows = [(day, 100 + i * .04 + 15 * math.sin(i / 21) + 7 * math.sin(i / 8)) for i, day in enumerate(days)]
        data = {**data, 'ticker': 'SYNTHETIC', 'market': 'US', 'currency': 'USD',
                'source': 'Synthetic fixture; not market data', 'start': '2020-01-01', 'end': '2025-12-31',
                'fast': 20, 'slow': 50, 'fee': 5, 'slippage': 5, 'capital': 10000}
    else:
        text = data.get('csv')
        if not isinstance(text, str) or not text.strip() or len(text.encode('utf-8')) > 2 * 1024 * 1024:
            raise ValueError('Start-date tests need the recorded history (at most 2 MiB)')
        rows = prices_from_csv(text)
    if not 3 <= len(rows) <= 5000:
        raise ValueError('Use 3–5,000 recorded closes')
    if data.get('market') is None:
        raise ValueError('This saved run has no recorded market; rerun it before testing start dates')
    market = daily_prices.market_code(data['market'])
    currency = daily_prices.validate_currency(data.get('currency'), market)
    ticker = ticker_symbol(data.get('ticker'), 'Ticker')
    source = data.get('source')
    if not isinstance(source, str) or not source.strip() or len(source) > 200:
        raise ValueError('Recorded data source is required')
    start, end = date_range(data)
    if rows[0][0] < start or rows[-1][0] > end:
        raise ValueError('Recorded prices must stay inside the original date range')
    fast = int(_analysis_number(data, 'fast', 'Fast window', None, 1, 4999, whole=True))
    slow = int(_analysis_number(data, 'slow', 'Slow window', None, 2, 4999, whole=True))
    if fast >= slow:
        raise ValueError('Fast window must be smaller than slow window')
    fee = _analysis_number(data, 'fee', 'Commission', None, 0, 1000)
    slip = _analysis_number(data, 'slippage', 'Slippage', None, 0, 1000)
    capital = _analysis_number(data, 'capital', 'Capital', None, 1, 1e9)
    first_month = start.replace(day=1)
    # Freeze the calendar to the requested sample, not today's completion cutoff.
    calendar = daily_prices.market_sessions(first_month, end, market,
        now=dt.datetime.combine(end + dt.timedelta(days=2), dt.time(), dt.timezone.utc))
    expected = set(calendar)
    if any(day not in expected for day, _ in rows):
        raise ValueError('Recorded dates do not match the declared market calendar; no rows were dropped')
    prices = dict(rows)
    count = (end.year - start.year) * 12 + end.month - start.month + 1
    months = [month_after(first_month, offset) for offset in range(max(0, count - MAX_MONTHS), count)]
    settings = {'ticker': ticker, 'market': market, 'currency': currency, 'source': source,
                'start': str(start), 'end': str(end), 'history_from': str(rows[0][0]), 'history_to': str(rows[-1][0]),
                'fast': fast, 'slow': slow, 'fee': fee, 'slippage': slip, 'capital': capital,
                'synthetic': synthetic, 'total_start_months': count, 'displayed_start_months': len(months),
                'session_basis': f'{market} pinned regular calendar 5.7.2; CSV market is user-declared'}

    def cell_for(month, horizon, replay=False):
        boundary = month_after(month, horizon)
        cell = {'month': month.strftime('%Y-%m'), 'months': horizon,
                'x': month.year * 12 + month.month - 1, 'y': horizon, 'boundary': str(boundary)}

        def blank(reason):
            return {**cell, 'status': reason}, None

        if boundary > end + dt.timedelta(days=1):
            return blank('unfinished_horizon')
        first, stop = bisect_left(calendar, month), bisect_left(calendar, boundary)
        sessions = calendar[first:stop]
        if not sessions or sessions[0] < start:
            return blank('partial_start_month')
        if first < slow or calendar[first-slow] < start:
            return blank('insufficient_warmup')
        needed = calendar[first-slow:stop]
        if any(day not in prices for day in needed):
            return blank('missing_history')
        if len(sessions) < 2:
            return blank('missing_history')
        segment = [(day, prices[day]) for day in needed]
        run = backtest(segment, fast, slow, fee, slip, capital=capital,
                       evaluation_start=slow, include_details=replay)
        rate = (fee + slip) / 10000
        passive = [capital / (1 + rate) * prices[day] / prices[sessions[0]] for day in sessions]
        passive_return = passive[-1] / capital - 1
        cell.update(status='complete', start=str(sessions[0]), end=str(sessions[-1]),
                    strategy_return=run['total_return'], buy_hold_return=passive_return,
                    # Suppress only floating-point ties (1e-10 percentage points).
                    excess_pp=round((run['total_return'] - passive_return) * 100, 10),
                    max_drawdown=run['max_drawdown'], fills=run['trades'])
        detail = {'dates': [str(day) for day in sessions], 'strategy': run['values'],
                  'buy_hold': passive, 'fills': run.get('fills', [])} if replay else None
        return cell, detail

    selection = data.get('replay')
    if selection is not None:
        if not isinstance(selection, dict) or type(selection.get('months')) is not int or selection['months'] not in HORIZONS:
            raise ValueError('Choose a valid start-month/horizon cell')
        month = next((m for m in months if m.strftime('%Y-%m') == selection.get('month')), None)
        if month is None:
            raise ValueError('Choose a start month in this recorded sweep')
        cell, replay = cell_for(month, selection['months'], True)
        if replay is None:
            raise ValueError(f'Window is unavailable: {cell["status"]}')
        return {'settings': settings, 'cell': cell, 'replay': replay}

    cells = [cell_for(month, horizon)[0] for month in months for horizon in HORIZONS]
    annual = [cell for cell in cells if cell['months'] == 12 and cell['status'] == 'complete']
    return {'settings': settings, 'months': [m.strftime('%Y-%m') for m in months],
            'horizons': list(HORIZONS), 'cells': cells,
            'summary': {'wins': sum(cell['excess_pp'] > 0 for cell in annual), 'complete': len(annual)}}
