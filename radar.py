"""Paper rotation on a complete, independently supplied trading calendar."""
import datetime as dt
import math
from collections.abc import Mapping, Sequence


def _rebalance(positions, targets, cost):
    """Solve for post-cost NAV; both buys and sells consume cash."""
    before = sum(positions.values())
    after = before
    for _ in range(32):
        allocation = after / len(targets)
        turnover = sum(abs(value - (allocation if name in targets else 0))
                       for name, value in positions.items())
        next_nav = before - turnover * cost
        if math.isclose(next_nav, after, rel_tol=1e-14):
            break
        after = next_nav
    return {name: next_nav / len(targets) if name in targets else 0.0 for name in positions}, turnover


def rotate(closes: Mapping[str, Mapping[dt.date, float]], sessions: Sequence[dt.date],
           cost_bps: float = 10) -> dict:
    """First eligible month-end is the fourth; fill only on an observed next session."""
    if not 6 <= len(closes) <= 8 or not all(isinstance(n, str) and n.strip() for n in closes):
        raise ValueError('Supply six to eight named sectors')
    if not sessions or list(sessions) != sorted(set(sessions)):
        raise ValueError('Expected unique trading sessions in chronological order')
    if isinstance(cost_bps, bool) or not 0 <= cost_bps <= 1000:
        raise ValueError('Use 0–1000 bps per side')
    expected = set(sessions)
    for name, series in closes.items():
        if series.keys() != expected:
            raise ValueError(f'{name}: incomplete, stale or unexpected sessions')
        if not all(type(v) in (float, int) and math.isfinite(v) and v > 0 for v in series.values()):
            raise ValueError(f'{name}: invalid close')

    cost = cost_bps / 10000
    months = {}
    curve, events = [], []
    portfolios = {}
    previous = None
    holdings = []
    for day in sessions:
        month = day.year * 12 + day.month
        if portfolios:
            for positions in portfolios.values():
                for name, series in closes.items():
                    positions[name] *= series[day] / series[previous]
        if months and month not in months:
            if month - 1 not in months:
                raise ValueError('Calendar skips a month')
            if month - 4 in months:
                start = months[month - 4]
                momentum = {n: quotes[previous] / quotes[start] - 1 for n, quotes in closes.items()}
                ranked = sorted(closes, key=lambda n: (-momentum[n], n))
                selected = ranked[:2]
                event = {'start': start.isoformat(), 'signal': previous.isoformat(), 'fill': day.isoformat(),
                         'holdings': selected, 'entered': [n for n in selected if n not in holdings],
                         'exited': [n for n in holdings if n not in selected],
                         'ranks': [{'name': n, 'momentum': momentum[n]} for n in ranked]}
                for key, targets in [('rotation', selected), ('basket', ranked)]:
                    if key not in portfolios:
                        traded = 1 / (1 + cost)
                        portfolios[key] = {n: traded / len(targets) if n in targets else 0 for n in closes}
                    else:
                        portfolios[key], traded = _rebalance(portfolios[key], targets, cost)
                    event[key + '_cost'] = traded * cost
                    event[key + '_traded'] = traded
                holdings = selected
                events.append(event)
        if portfolios:
            nav = {key: sum(positions.values()) for key, positions in portfolios.items()}
            if not all(math.isfinite(value) and value > 0 for value in nav.values()):
                raise ValueError('Unusable portfolio value')
            curve.append({'date': day.isoformat(), **nav})
        previous = day
        months[month] = day
    if not events:
        raise ValueError('Need four consecutive month ends and a subsequent session')
    return {'as_of': sessions[-1].isoformat(), 'cost_bps': cost_bps, 'rebalances': events, 'curve': curve}
