"""Keep model/API self-checks offline; provider policy is tested separately."""
from unittest.mock import Mock, patch

from backend import daily_prices
from backend import trading_sim as app


def model_price_boundary(*, allow_http_fixture=False):
    cache = {}

    def history(symbols, start, end, data, minimum_rows=3):
        fetch = app.fetch_twelve_data
        if not isinstance(fetch, Mock) and not isinstance(app.urllib.request.urlopen, Mock) and not allow_http_fixture:
            raise AssertionError('Model test attempted an unmocked provider; use a deterministic price fixture')
        key = (fetch, tuple(symbols), start, end)
        if key not in cache:
            series = {symbol: fetch(symbol, start, end, app.twelve_data_api_key()) for symbol in symbols}
            market = daily_prices.market_code(data.get('market'))
            cache[key] = daily_prices.Batch(series, {'source': 'Twelve Data adjusted daily close', 'provider': 'twelve_data',
                'market': market, 'currency': daily_prices.MARKETS[market][0], 'fallback': True, 'stale': False,
                'as_of': min(rows[-1][0] for rows in series.values()).isoformat(), 'price_basis': daily_prices.ADJUSTED})
        return cache[key]

    return patch.object(app, 'daily_history', side_effect=history)
