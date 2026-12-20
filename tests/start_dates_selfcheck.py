"""Offline start-month/horizon accounting and replay regression checks."""
import datetime as dt
import math
import unittest
from unittest.mock import patch

from backend import daily_prices
from backend import trading_sim as app
class StartDateChecks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.days = daily_prices.market_sessions(dt.date(2020, 1, 1), dt.date(2024, 12, 31), 'US')
        cls.prices = [(day, 100 + i * .03 + 12 * math.sin(i / 13)) for i, day in enumerate(cls.days)]

    def payload(self, prices=None, **changes):
        rows = self.prices if prices is None else prices
        return dict(kind='sma_start_dates', ticker='FIXTURE', market='US', currency='USD',
                    source='Synthetic test fixture', start='2020-01-01', end='2024-12-31',
                    fast=5, slow=20, fee=5, slippage=15, capital=20000,
                    csv='date,close\n' + '\n'.join(f'{day},{value}' for day, value in rows), **changes)

    def analyze(self, data):
        with patch.object(app, 'daily_history', side_effect=AssertionError('No provider calls')), \
             patch.object(app, 'save_run', side_effect=AssertionError('No saved runs')):
            return app.analyze(data)['result']

    def test_month_boundaries_and_unfinished_horizons(self):
        result = self.analyze(self.payload())
        cell = next(c for c in result['cells'] if c['month'] == '2020-02' and c['months'] == 3)
        self.assertEqual((cell['start'], cell['end'], cell['boundary']), ('2020-02-03', '2020-04-30', '2020-05-01'))
        self.assertEqual(cell['status'], 'complete')
        self.assertEqual(result['cells'][0]['status'], 'insufficient_warmup')
        tail = next(c for c in result['cells'] if c['month'] == '2024-12' and c['months'] == 3)
        self.assertEqual(tail['status'], 'unfinished_horizon')
        self.assertNotIn('excess_pp', tail)

    def test_two_cells_equal_standalone_fresh_sma_and_passive(self):
        for month, months in [('2020-02', 3), ('2021-01', 12)]:
            with self.subTest(month=month):
                result = self.analyze(self.payload(replay={'month': month, 'months': months}))
                cell, replay = result['cell'], result['replay']
                first = self.days.index(dt.date.fromisoformat(cell['start']))
                last = self.days.index(dt.date.fromisoformat(cell['end']))
                rows = self.prices[first-20:last+1]
                expected = app.backtest(rows, 5, 20, 5, 15, capital=20000, evaluation_start=20)
                self.assertEqual(replay['strategy'], expected['values'])
                self.assertEqual(cell['strategy_return'], expected['total_return'])
                self.assertEqual(cell['max_drawdown'], expected['max_drawdown'])
                self.assertEqual(cell['fills'], expected['trades'])
                passive = 20000 / 1.002 * rows[-1][1] / rows[20][1]
                self.assertAlmostEqual(cell['buy_hold_return'], passive / 20000 - 1)
                self.assertAlmostEqual(replay['buy_hold'][0], 20000 / 1.002)
                self.assertEqual(replay['dates'][0], cell['start'])
                self.assertEqual(replay['dates'][-1], cell['end'])

    def test_no_carry_in_and_no_lookahead(self):
        rising = [(day, 100 + i) for i, day in enumerate(self.days)]
        replay = {'month': '2021-01', 'months': 3}
        result = self.analyze(self.payload(rising, replay=replay))
        self.assertAlmostEqual(result['replay']['strategy'][0], 20000 / 1.002)
        self.assertEqual(result['replay']['fills'][0]['date'], result['cell']['start'])
        self.assertEqual(result['cell']['fills'], 1)
        self.assertEqual(result['cell']['excess_pp'], 0)
        end = dt.date.fromisoformat(result['cell']['end'])
        changed = [(day, value if day <= end else value * 50) for day, value in rising]
        self.assertEqual(result, self.analyze(self.payload(changed, replay=replay)))

    def test_two_independent_hand_calculations(self):
        for rising, month, months in [(True, '2020-02', 3), (False, '2021-01', 12)]:
            rows = [(day, 100 + i if rising else 2000 - i) for i, day in enumerate(self.days)]
            result = self.analyze(self.payload(rows, replay={'month': month, 'months': months}))
            cell = result['cell']
            first, last = (dict(rows)[dt.date.fromisoformat(cell[key])] for key in ['start', 'end'])
            # Fresh buy uses 20 bps once; open positions are marked, not liquidated.
            passive = last / first / 1.002 - 1
            self.assertAlmostEqual(cell['buy_hold_return'], passive)
            self.assertAlmostEqual(cell['strategy_return'], passive if rising else 0)
            self.assertAlmostEqual(cell['max_drawdown'], 1 / 1.002 - 1 if rising else 0)
            self.assertEqual(cell['fills'], 1 if rising else 0)
            self.assertAlmostEqual(cell['excess_pp'], 0 if rising else -passive * 100, places=8)

    def test_missing_history_and_partial_month_stay_blank(self):
        missing = dt.date(2021, 2, 8)
        rows = [(day, value) for day, value in self.prices if day != missing]
        result = self.analyze(self.payload(rows))
        cell = next(c for c in result['cells'] if c['month'] == '2021-01' and c['months'] == 3)
        self.assertEqual(cell['status'], 'missing_history')
        self.assertNotIn('excess_pp', cell)
        with self.assertRaisesRegex(ValueError, 'missing_history'):
            self.analyze(self.payload(rows, replay={'month': '2021-01', 'months': 3}))
        warmup_gap = [(day, value) for day, value in self.prices if day != dt.date(2020, 12, 28)]
        cell = self.analyze(self.payload(warmup_gap))['cells']
        self.assertEqual(next(c for c in cell if c['month'] == '2021-01' and c['months'] == 3)['status'], 'missing_history')
        data = self.payload([(day, value) for day, value in self.prices if day >= dt.date(2020, 1, 15)])
        data['start'] = '2020-01-15'
        first = self.analyze(data)['cells'][0]
        self.assertEqual(first['status'], 'partial_start_month')

    def test_summary_counts_only_complete_windows_and_excludes_ties(self):
        rising = [(day, 100 + i) for i, day in enumerate(self.days)]
        result = self.analyze(self.payload(rising))
        complete = [c for c in result['cells'] if c['months'] == 12 and c['status'] == 'complete']
        self.assertGreater(len(complete), 0)
        self.assertEqual(result['summary'], {'wins': 0, 'complete': len(complete)})
        short = self.payload(self.prices[:100])
        short['end'] = str(self.prices[99][0])
        self.assertEqual(self.analyze(short)['summary'], {'wins': 0, 'complete': 0})

    def test_validation_and_grid_cap(self):
        for field, bad in [('fast', True), ('slow', 5), ('currency', 'INR'), ('capital', 0), ('fee', -1)]:
            data = self.payload()
            data[field] = bad
            with self.subTest(field=field), self.assertRaises(ValueError):
                self.analyze(data)
        result = self.analyze({'kind': 'sma_start_dates', 'example': True})
        self.assertTrue(result['settings']['synthetic'])
        self.assertLessEqual(len(result['cells']), 288)
        days = daily_prices.market_sessions(dt.date(2016, 1, 1), dt.date(2024, 12, 31), 'US')
        data = self.payload([(day, 100 + i * .01) for i, day in enumerate(days)])
        data['start'] = '2016-01-01'
        result = self.analyze(data)
        self.assertEqual(len(result['cells']), 288)
        self.assertEqual(result['settings']['total_start_months'], 108)
        self.assertEqual(result['months'][0], '2019-01')


if __name__ == '__main__':
    unittest.main()
