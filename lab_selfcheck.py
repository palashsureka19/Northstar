"""Offline checks for the read-only labs."""
import datetime as dt
import math
import unittest
from unittest.mock import patch

import trading_sim as app


class CaseChecks(unittest.TestCase):
    def case(self, slip):
        with patch.object(app, 'fetch_twelve_data', side_effect=AssertionError), patch.object(app, 'save_run', side_effect=AssertionError):
            return app.analyze({'kind': 'five_v1', 'slippage': slip})['result']

    def test_only_strategy_costs_change(self):
        base, stress = self.case(5), self.case(25)
        self.assertEqual(base['dates'], stress['dates'])
        self.assertEqual(len(base['dates']), 180)
        self.assertEqual(base['rows'][0], stress['rows'][0])
        self.assertEqual(base['rows'][0]['values'][0], round(10000 / 1.001, 2))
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
        self.assertNotEqual(result['holdout'], changed['holdout'])
        self.assertEqual(result['selected'], {k: max(result['cells'], key=lambda c: c['excess'])[k] for k in ('fast', 'slow')})
        self.assertEqual(len(result['cells']), sum(f < s for f in range(5, 41, 5) for s in range(20, 101, 10)))
        for cell in result['cells']:
            self.assertLess(cell['fast'], cell['slow'])
            self.assertAlmostEqual(cell['excess'], cell['total_return'] - (self.prices[169][1]/self.prices[100][1]-1))

    def test_common_start_and_slippage(self):
        prices = [(d, 100 + i) for i, (d, _) in enumerate(self.prices)]
        result = self.lab(prices, fast=5, slow=20)
        for cell in result['cells']:
            self.assertAlmostEqual(cell['total_return'], 269 / 200 / 1.002 - 1)
            self.assertAlmostEqual(cell['max_drawdown'], 1 / 1.002 - 1)
            self.assertEqual(cell['trades'], 1)
        for name, start, end in [('train', 100, 169), ('holdout', 170, 199)]:
            period = result[name]
            self.assertEqual(period['dates'], [str(d) for d, _ in prices[start:end+1]])
            self.assertEqual(period['passive'][0], 20000)
            self.assertAlmostEqual(period['base']['values'][0], 20000 / 1.002)
            self.assertLess(period['stress']['total_return'], period['base']['total_return'])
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


if __name__ == '__main__':
    unittest.main()
