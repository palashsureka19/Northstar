"""Historical correlation map over one aligned batch of daily closes."""
from __future__ import annotations

from collections import OrderedDict
from copy import deepcopy
from datetime import date
import math
from threading import Lock

from backend.daily_prices import market_code

_CACHE = OrderedDict()
_LOCK = Lock()


def _correlation(left, right):
    n = len(left)
    a, b = sum(left) / n, sum(right) / n
    aa = sum((v - a) ** 2 for v in left)
    bb = sum((v - b) ** 2 for v in right)
    if aa < 1e-24 or bb < 1e-24:
        raise ValueError('A stock has constant returns in a calculation window')
    return max(-1.0, min(1.0, sum((x-a)*(y-b) for x, y in zip(left, right)) / math.sqrt(aa*bb)))


def build_frames(series: dict, *, window: int, step: int) -> dict:
    if not isinstance(series, dict) or not 3 <= len(series) <= 8 or not 5 <= window <= 252 or not 1 <= step <= 63:
        raise ValueError('Choose 3–8 stocks, a 5–252 return window and a 1–63 session step')
    names = list(series)
    if len(set(names)) != len(names) or any(not isinstance(name, str) for name in names):
        raise ValueError('Use unique stock symbols')
    dictionaries = []
    for rows in series.values():
        if not isinstance(rows, (list, tuple)) or any(type(d) is not date or type(v) not in (float, int) or not math.isfinite(v) or v <= 0 for d, v in rows):
            raise ValueError('Daily closes must be finite, positive and dated')
        if any(rows[i][0] >= rows[i + 1][0] for i in range(len(rows) - 1)):
            raise ValueError('Daily dates must be unique and sorted')
        dictionaries.append(dict(rows))
    common = sorted(set.intersection(*(set(rows) for rows in dictionaries)))
    if len(common) <= window:
        raise ValueError('Not enough common completed sessions for this window')
    returns = [[d[common[i]] / d[common[i-1]] - 1 for i in range(1, len(common))] for d in dictionaries]
    frames = []
    ends = list(range(window, len(common), step))
    if ends[-1] != len(common) - 1:
        ends.append(len(common) - 1)
    for end in ends[-120:]:
        values = [row[end-window:end] for row in returns]
        matrix = [[1.0] * len(names) for _ in names]
        pairs = [[window] * len(names) for _ in names]
        for i in range(len(names)):
            for j in range(i + 1, len(names)):
                matrix[i][j] = matrix[j][i] = _correlation(values[i], values[j])
        frames.append({'start': common[end-window].isoformat(), 'date': common[end].isoformat(),
                       'observations': window, 'matrix': matrix, 'pairs': pairs})
    if not frames:
        raise ValueError('No complete correlation windows')
    return {'symbols': names, 'frames': frames, 'aligned_sessions': len(common)}


def _eigen_2d(matrix):
    """Jacobi diagonalization for small symmetric Gram matrices (at most 8x8)."""
    n = len(matrix)
    a = [row[:] for row in matrix]
    vectors = [[float(i == j) for j in range(n)] for i in range(n)]
    for _ in range(80 * n * n):
        p, q = max(((i, j) for i in range(n) for j in range(i+1, n)), key=lambda ij: abs(a[ij[0]][ij[1]]))
        if abs(a[p][q]) < 1e-12:
            break
        theta = .5 * math.atan2(2 * a[p][q], a[q][q] - a[p][p])
        c, s = math.cos(theta), math.sin(theta)
        for k in range(n):
            if k != p and k != q:
                kp, kq = a[k][p], a[k][q]
                a[k][p] = a[p][k] = c*kp - s*kq
                a[k][q] = a[q][k] = s*kp + c*kq
            vp, vq = vectors[k][p], vectors[k][q]
            vectors[k][p], vectors[k][q] = c*vp - s*vq, s*vp + c*vq
        app, aqq, apq = a[p][p], a[q][q], a[p][q]
        a[p][p] = c*c*app - 2*s*c*apq + s*s*aqq
        a[q][q] = s*s*app + 2*s*c*apq + c*c*aqq
        a[p][q] = a[q][p] = 0.0
    indexes = sorted(range(n), key=lambda i: (-a[i][i], i))[:2]
    return [[vectors[k][i] * math.sqrt(max(0, a[i][i])) for i in indexes] for k in range(n)]


def _align(current, prior):
    # In two dimensions orthogonal Procrustes reduces to comparing the two handednesses.
    best, error = current, float('inf')
    for handed in (1, -1):
        dots = sum(x*u + handed*y*v for (x, y), (u, v) in zip(current, prior))
        cross = sum(x*v - handed*y*u for (x, y), (u, v) in zip(current, prior))
        angle = math.atan2(cross, dots)
        c, s = math.cos(angle), math.sin(angle)
        candidate = [(c*x - s*handed*y, s*x + c*handed*y) for x, y in current]
        loss = sum((x-u)**2 + (y-v)**2 for (x, y), (u, v) in zip(candidate, prior))
        if loss < error - 1e-12:
            best, error = candidate, loss
    return best


def embed_frames(frames: list[dict]) -> list[dict]:
    prior = None
    for frame in frames:
        m = frame['matrix']
        n = len(m)
        squared = [[2*(1-v) for v in row] for row in m]
        row_means = [sum(row)/n for row in squared]
        total = sum(row_means)/n
        gram = [[-.5*(squared[i][j] - row_means[i] - row_means[j] + total) for j in range(n)] for i in range(n)]
        points = _eigen_2d(gram)
        if prior is None:
            pivot = max(range(n), key=lambda i: (sum(v*v for v in points[i]), -i))
            angle = -math.atan2(points[pivot][1], points[pivot][0])
            c, s = math.cos(angle), math.sin(angle)
            points = [(c*x-s*y, s*x+c*y) for x, y in points]
            if next((y for _, y in points if abs(y) > 1e-9), 0) < 0:
                points = [(x, -y) for x, y in points]
        else:
            points = _align(points, prior)
        frame['positions'] = [{'x': round(x/2, 6), 'y': round(y/2, 6)} for x, y in points]
        prior = points
    return frames


def relationship_changes(previous, current, threshold):
    n = len(current['matrix'])
    groups, unseen = [], set(range(n))
    while unseen:
        members = {min(unseen)}
        for _ in range(n):
            members |= {j for i in members for j in unseen if current['matrix'][i][j] >= threshold}
        groups.append(sorted(members))
        unseen -= members
    if previous is None:
        return {'emerging': [], 'breaking': [], 'clusters': groups}
    pairs = [(i, j) for i in range(n) for j in range(i+1, n)]
    strong = lambda matrix, i, j: abs(matrix[i][j]) >= threshold
    return {'emerging': [[i, j] for i, j in pairs if strong(current['matrix'], i, j) and not strong(previous['matrix'], i, j)],
            'breaking': [[i, j] for i, j in pairs if strong(previous['matrix'], i, j) and not strong(current['matrix'], i, j)],
            'clusters': groups}


def analyze_galaxy(data: dict) -> dict:
    # Validate before reaching the provider; it accepts up to nine names including its reference.
    names = data.get('tickers')
    if not isinstance(names, list) or not 3 <= len(names) <= 8 or any(type(s) is not str for s in names):
        raise ValueError('Choose three to eight stocks')
    from backend.trading_sim import ticker_symbol, date_range, daily_history
    names = [ticker_symbol(name, 'Ticker') for name in names]
    if len(set(names)) != len(names):
        raise ValueError('Tickers must be unique')
    window, step = data.get('window', 40), data.get('step', 5)
    if type(window) is not int or type(step) is not int or not 5 <= window <= 252 or not 1 <= step <= 63:
        raise ValueError('Choose a 5–252 session window and a 1–63 session step')
    start, end = date_range(data)
    market = market_code(data.get('market'))
    declared = data.get('sectors', {})
    if not isinstance(declared, dict) or len(declared) > 8 or any(k not in names or type(v) is not str or len(v) > 32 or not v.strip() for k, v in declared.items()):
        raise ValueError('Sector labels must be short labels for selected stocks')
    batch = daily_history(names, start, end, data, minimum_rows=window+1)
    key = (market, tuple(names), start, end, window, step, tuple(sorted(declared.items())), batch.metadata['provider'], batch.metadata['fetched_at'], batch.metadata.get('stale'))
    with _LOCK:
        cached = _CACHE.get(key)
    if cached is not None:
        return deepcopy(cached)
    output = build_frames(batch.series, window=window, step=step)
    output['frames'] = embed_frames(output['frames'])
    output.update({key: batch.metadata.get(key) for key in ('market', 'currency', 'provider', 'source', 'as_of', 'fetched_at', 'stale', 'price_basis')})
    output['window'] = window
    output['step'] = step
    output['sectors'] = {symbol: declared.get(symbol, 'Unknown') for symbol in names}
    output['liquidity'] = {symbol: (float(value) if type(value) in (float, int) and math.isfinite(value) and value > 0 else None)
                           for symbol, rows in batch.series.items()
                           for value in [rows.metadata.get('liquidity')]}
    output['liquidity_date'] = {symbol: rows.metadata.get('liquidity_date') for symbol, rows in batch.series.items()}
    output['size_basis'] = ('Provider-reported 20-session median daily traded value, ' + str(batch.metadata.get('currency') or '') + '; missing values use neutral size'
                            if any(value is not None for value in output['liquidity'].values())
                            else 'Uniform size: verified market cap or liquidity unavailable from this daily-close batch')
    output['sector_source'] = 'Northstar-declared sector labels (not provider-verified); unclassified stocks marked Unknown' if declared else 'Sector metadata unavailable from daily-close batch'
    with _LOCK:
        _CACHE[key] = deepcopy(output)
        _CACHE.move_to_end(key)
        while len(_CACHE) > 12:
            _CACHE.popitem(last=False)
    return output
