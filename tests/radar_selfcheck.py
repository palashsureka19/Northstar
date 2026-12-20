"""Offline Radar checks. Synthetic closes only; never a market snapshot."""
import datetime as dt
import unittest

from strategies.radar import rotate


class RadarTests(unittest.TestCase):
    def setUp(self):
        self.sessions = []
        day = dt.date(2024, 1, 1)
        while day <= dt.date(2024, 6, 4):
            if day.weekday() < 5 and day != dt.date(2024, 5, 1):
                self.sessions.append(day)
            day += dt.timedelta(days=1)
        self.closes = {name: {day: 100.0 for day in self.sessions} for name in 'ABCDEF'}
        self.closes['A'][dt.date(2024, 4, 30)] = 130.0
        self.closes['B'][dt.date(2024, 4, 30)] = 120.0
        self.closes['C'][dt.date(2024, 5, 2)] = 300.0
        self.closes['A'][dt.date(2024, 5, 3)] = 120.0
        self.closes['D'][dt.date(2024, 5, 31)] = 110.0

    def test_prior_month_and_next_session(self):
        result = rotate(self.closes, self.sessions, cost_bps=0)
        first, second = result['rebalances']
        self.assertEqual(first['signal'], '2024-04-30')
        self.assertEqual(first['fill'], '2024-05-02')
        self.assertEqual(first['holdings'], ['A', 'B'])
        self.assertEqual(second['fill'], '2024-06-03')
        self.assertEqual(second['entered'], ['D'])
        self.assertEqual(second['exited'], ['B'])
        self.assertAlmostEqual(result['curve'][0]['rotation'], 1.0)
        self.assertAlmostEqual(result['curve'][1]['rotation'], 1.1)
        self.assertAlmostEqual(result['curve'][1]['basket'], (1.2 + 1 + 1/3 + 3) / 6)

    def test_year_rollover_and_no_fill_without_next_month(self):
        days = [dt.date.fromisoformat(d) for d in (
            '2023-09-29', '2023-10-31', '2023-11-30', '2023-12-29', '2024-01-02', '2024-01-31')]
        quotes = {name: dict.fromkeys(days, 100.0) for name in 'ABCDEF'}
        quotes['E'][days[0]] = 80
        quotes['F'][days[3]] = 120
        quotes['A'][days[4]] = 300
        event, = rotate(quotes, days)['rebalances']
        self.assertEqual(event['start'], '2023-09-29')
        self.assertEqual(event['signal'], '2023-12-29')
        self.assertEqual(event['fill'], '2024-01-02')
        self.assertEqual(event['holdings'], ['E', 'F'])
        self.assertAlmostEqual(event['ranks'][0]['momentum'], .25)

    def test_turnover_includes_both_sides_and_drift(self):
        result = rotate(self.closes, self.sessions, cost_bps=10)
        event = result['rebalances'][1]
        for key in ('rotation', 'basket'):
            after = result['curve'][-2][key]
            self.assertAlmostEqual(after + event[key + '_cost'], 1 / 1.001 if key == 'rotation' else (5 + 1/3) / 6 / 1.001)
            self.assertAlmostEqual(event[key + '_cost'], .001 * event[key + '_traded'])
        self.assertAlmostEqual(event['rotation_traded'], 1 / 1.001)
        self.assertGreater(event['basket_traded'], 0)

    def test_costs_on_entry_and_rebalance(self):
        free = rotate(self.closes, self.sessions, cost_bps=0)
        paid = rotate(self.closes, self.sessions, cost_bps=10)
        for key in ('rotation', 'basket'):
            self.assertAlmostEqual(paid['curve'][0][key], 1 / 1.001)
            self.assertLess(paid['curve'][-1][key], free['curve'][-1][key] / 1.001)

    def test_missing_stale_or_bad_quotes_fail_closed(self):
        for day, value in [(self.sessions[-1], None), (dt.date(2024, 4, 30), None),
                           (self.sessions[20], float('nan')), (self.sessions[15], 0)]:
            with self.subTest(day=day), self.assertRaises(ValueError):
                quotes = self.closes['F'].copy()
                if value is None:
                    del quotes[day]
                else:
                    quotes[day] = value
                rotate({**self.closes, 'F': quotes}, self.sessions, cost_bps=10)


if __name__ == '__main__':
    unittest.main()
