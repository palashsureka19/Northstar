"""Offline checks for the read-only labs."""
import datetime as dt
import math
import unittest
from unittest.mock import patch

from backend import trading_sim as app


class CaseChecks(unittest.TestCase):
    def case(self, slip):
        with patch.object(app, 'fetch_twelve_data', side_effect=AssertionError), patch.object(app, 'save_run', side_effect=AssertionError):
            return app.analyze({'kind': 'five_v1', 'slippage': slip})['result']

    def test_only_strategy_costs_change(self):
        base, stress = self.case(5), self.case(25)
        self.assertEqual(base['dates'], stress['dates'])
        self.assertEqual(len(base['dates']), 180)
        self.assertEqual(base['rows'][0], stress['rows'][0])
        self.assertEqual(base['rows'][0]['values'][0], 9990.01)
        self.assertEqual(base['rows'][0]['values'][-1], 12262.82)
        self.assertEqual(base['rows'][0]['cost_bps'], 10)
        self.assertEqual(stress['rows'][1]['cost_bps'], 30)
        self.assertEqual(len(base['rows']), 6)
        for row, changed in zip(base['rows'], stress['rows']):
            self.assertEqual(len(row['values']), len(base['dates']))
            self.assertEqual(row['fills'], changed['fills'])
            self.assertAlmostEqual(row['total_return'], row['values'][-1] / 10000 - 1)
            peak, worst = 10000, 0
            for value in row['values']:
                peak = max(peak, value)
                worst = min(worst, value / peak - 1)
            self.assertAlmostEqual(row['max_drawdown'], worst)
            if row != base['rows'][0]:
                self.assertLess(changed['total_return'], row['total_return'])

    def test_preloaded_snapshot_is_reproducible(self):
        import json
        snapshot = app.ROOT / 'frontend/public/five-v1.json'
        self.assertEqual(json.loads(snapshot.read_text(encoding='utf-8')), self.case(5))

    def test_reject_invalid_costs(self):
        for bad in [True, None, -1, 101, 1.5, 'oops']:
            with self.assertRaises(ValueError):
                self.case(bad)


class StrategyChecks(unittest.TestCase):
    def setUp(self):
        self.prices = [(dt.date(2024, 1, 1) + dt.timedelta(days=i), 100 + i * .05 + 3 * math.sin(i / 5))
                       for i in range(200)]

    def lab(self, prices=None, **settings):
        text = 'date,close\n' + '\n'.join(f'{d},{p}' for d, p in (prices or self.prices))
        with patch.object(app, 'fetch_twelve_data', side_effect=AssertionError), patch.object(app, 'save_run', side_effect=AssertionError):
            return app.analyze({'kind': 'strategy_lab', 'csv': text, 'capital': 20000,
                                'fee': 5, 'slippage': 15, **settings})['result']

    def test_selection_uses_training_only(self):
        result = self.lab()
        changed = self.lab(self.prices[:170] + [(d, 80 + i) for i, (d, _) in enumerate(self.prices[170:])])
        self.assertEqual(result['selected'], changed['selected'])
        self.assertEqual(result['cells'], changed['cells'])
        self.assertEqual(result['train'], changed['train'])
        self.assertNotEqual(result['holdout'], changed['holdout'])
        self.assertEqual(result['selected'], {k: max(result['cells'], key=lambda c: c['excess'])[k] for k in ('fast', 'slow')})
        self.assertEqual(len(result['cells']), 63)
        self.assertEqual(result['window_count'], len(result['cells']))
        for cell in result['cells']:
            self.assertLess(cell['fast'], cell['slow'])
            self.assertAlmostEqual(cell['excess'], cell['total_return'] - (self.prices[169][1] / self.prices[100][1] / 1.002 - 1))

    def test_common_start_and_slippage(self):
        prices = [(d, 100 + i) for i, (d, _) in enumerate(self.prices)]
        result = self.lab(prices)
        for cell in result['cells']:
            self.assertAlmostEqual(cell['total_return'], 269 / 200 / 1.002 - 1)
            self.assertAlmostEqual(cell['excess'], 0)
            self.assertAlmostEqual(cell['max_drawdown'], 1 / 1.002 - 1)
            self.assertEqual(cell['trades'], 1)
        for name, start, end, endpoint, stressed_endpoint in [
                ('train', 100, 169, 26846.30738522954, 26792.828685258963),
                ('holdout', 170, 199, 22103.94026761292, 22059.908514091778)]:
            period = result[name]
            self.assertEqual(period['dates'], [str(d) for d, _ in prices[start:end+1]])
            # One 20 bps entry: $20,000 / 1.002, then 269/200 or 299/270; no exit charge.
            self.assertAlmostEqual(period['passive'][0], 19960.079840319362)
            self.assertAlmostEqual(period['passive'][-1], endpoint)
            self.assertAlmostEqual(period['passive_stats']['total_return'], endpoint / 20000 - 1)
            self.assertAlmostEqual(period['passive_stats']['max_drawdown'], 1 / 1.002 - 1)
            self.assertEqual(period['passive_stats']['trades'], 1)
            for passive, strategy in zip(period['passive'], period['base']['values']):
                self.assertAlmostEqual(passive, strategy)
            self.assertAlmostEqual(period['stress']['values'][0], 19920.3187250996)
            self.assertAlmostEqual(period['stress']['values'][-1], stressed_endpoint)
            self.assertAlmostEqual(period['stress']['total_return'], stressed_endpoint / 20000 - 1)
            self.assertLess(period['stress']['total_return'], period['base']['total_return'])
            self.assertEqual(period['base']['trades'], 1)
            self.assertEqual(period['stress']['trades'], 1)
            self.assertEqual(period['stress']['slippage'], 35)
            self.assertEqual(len(period['stress']['values']), end - start + 1)
        self.assertEqual(result['selected'], {'fast': 5, 'slow': 20})

    def test_engine_equivalence_and_validation(self):
        result = self.lab(fast=15, slow=50)
        expected = app.backtest(self.prices[50:170], 15, 50, 5, 15, capital=20000)
        self.assertEqual([round(v, 2) for v in result['train']['base']['values']], [p['value'] for p in expected['equity'][50:]])
        for bad in [{'fast': 20, 'slow': 20}, {'fast': 6, 'slow': 20}, {'csv': ''}, {'slippage': True}, {'prices': self.prices[:119]}]:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                self.lab(**bad)

    def test_training_winner_can_fail_on_holdout(self):
        prices = [(d, 100 + 20 * math.sin((i - 100) / 8) if i < 170 else 115 - 2 * (i - 170))
                  for i, (d, _) in enumerate(self.prices)]
        result = self.lab(prices)
        winner = max(result['cells'], key=lambda cell: cell['excess'])
        self.assertGreater(winner['excess'], 0)
        self.assertEqual(result['selected'], {'fast': 5, 'slow': 20})
        # Independent 5/20 fills: buy 100, sell 107.63321984104664, buy 92.06111240013506; mark 114.34402753991492.
        train_growth = 107.63321984104664 / 100 * .998 / 1.002 * 114.34402753991492 / 92.06111240013506 / 1.002
        passive_growth = 114.34402753991492 / 100 / 1.002
        self.assertAlmostEqual(winner['total_return'], train_growth - 1)
        self.assertAlmostEqual(winner['excess'], train_growth - passive_growth)
        self.assertEqual(result['train']['base']['trades'], 3)
        self.assertEqual(result['holdout']['base']['trades'], 2)
        self.assertAlmostEqual(result['holdout']['base']['total_return'], 111 / 115 * .998 / 1.002 - 1)
        self.assertLess(result['holdout']['base']['total_return'], 0)
        self.assertAlmostEqual(result['holdout']['passive_stats']['max_drawdown'], 57 / 115 / 1.002 - 1)

    def test_future_bars_cannot_change_earlier_signals_equity_or_fills(self):
        short = app.backtest(self.prices[:180], 10, 40, 5, 15)
        self.assertGreater(len(short['trades']), 0)
        self.assertAlmostEqual(short['price_series'][-1]['fast_sma'], sum(p for _, p in self.prices[169:179]) / 10)
        self.assertAlmostEqual(short['price_series'][-1]['slow_sma'], sum(p for _, p in self.prices[139:179]) / 40)
        changed = self.prices[:180] + [(d, 300 + i) for i, (d, _) in enumerate(self.prices[180:])]
        cutoff = self.prices[179][0].isoformat()
        for prices in [self.prices, changed]:
            full = app.backtest(prices, 10, 40, 5, 15)
            for key in ['price_series', 'equity', 'trades']:
                self.assertEqual(short[key], [point for point in full[key] if point['date'] <= cutoff])


if __name__ == '__main__':
    unittest.main()
