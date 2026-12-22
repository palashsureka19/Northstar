"""Deterministic, provider-free checks for the historical correlation map."""
import datetime as dt
import math
import unittest
from unittest.mock import patch

from backend.correlation_galaxy import build_frames, analyze_galaxy, embed_frames, relationship_changes


DAYS = [dt.date(2024, 1, d) for d in (2, 3, 4, 5, 8, 9, 10, 11)]


def prices(returns, days=DAYS):
    price = 100.0
    rows = [(days[0], price)]
    for day, change in zip(days[1:], returns):
        price *= 1 + change
        rows.append((day, price))
    return rows


class GalaxyChecks(unittest.TestCase):
    def setUp(self):
        self.series = {
            'AAA': prices([.01, .02, -.01, .03, -.02, .04, .01]),
            'BBB': prices([.02, .04, -.02, .06, -.04, .08, .02]),
            'CCC': prices([-.01, -.02, .01, -.03, .02, -.04, -.01]),
        }

    def test_exact_correlations_and_observation_counts(self):
        frames = build_frames(self.series, window=5, step=1)['frames']
        self.assertEqual(len(frames), 3)
        self.assertEqual(frames[0]['observations'], 5)
        self.assertEqual(frames[0]['start'], '2024-01-02')
        self.assertAlmostEqual(frames[0]['matrix'][0][1], 1)
        self.assertAlmostEqual(frames[0]['matrix'][0][2], -1)
        self.assertEqual(frames[0]['pairs'][0][1], 5)
        self.assertTrue(all(math.isfinite(v) for frame in frames for row in frame['matrix'] for v in row))

    def test_last_frame_includes_most_recent_completed_session(self):
        result = build_frames(self.series, window=5, step=5)
        self.assertEqual(result['frames'][-1]['date'], DAYS[-1].isoformat())

    def test_frame_cap_keeps_latest_completed_window(self):
        days = [dt.date(2024, 1, 1) + dt.timedelta(days=i) for i in range(145)]
        returns = [.01 * ((i % 7) - 3) for i in range(144)]
        series = {'AAA': prices(returns, days), 'BBB': prices(returns[1:] + returns[:1], days), 'CCC': prices(returns[2:] + returns[:2], days)}
        result = build_frames(series, window=5, step=1)
        self.assertEqual(len(result['frames']), 120)
        self.assertEqual(result['frames'][-1]['date'], days[-1].isoformat())

    def test_alignment_precedes_returns(self):
        sparse = {**self.series, 'BBB': self.series['BBB'][1:]}
        frames = build_frames(sparse, window=5, step=1)['frames']
        self.assertEqual(frames[0]['start'], '2024-01-03')
        self.assertEqual(frames[0]['observations'], 5)

    def test_sparse_and_constant_series_fail_explicitly(self):
        with self.assertRaisesRegex(ValueError, 'common'):
            build_frames({**self.series, 'BBB': self.series['BBB'][:2]}, window=5, step=1)
        with self.assertRaisesRegex(ValueError, 'constant'):
            build_frames({**self.series, 'BBB': prices([.01] * 7)}, window=5, step=1)

    def test_repeated_layout_has_no_arbitrary_motion(self):
        frames = build_frames(self.series, window=5, step=1)['frames']
        positions = embed_frames(frames)
        self.assertEqual(positions[0]['positions'], positions[1]['positions'])
        self.assertAlmostEqual(math.dist(tuple(positions[0]['positions'][0].values()), tuple(positions[0]['positions'][2].values())), 1, places=4)

    def test_clusters_use_positive_similarity_not_negative_links(self):
        frame = {'matrix': [[1, .9, -.95], [.9, 1, -.8], [-.95, -.8, 1]]}
        self.assertEqual(relationship_changes(None, frame, .75)['clusters'], [[0, 1], [2]])

    def test_threshold_changes_use_exact_matrix(self):
        old = {'matrix': [[1, .70], [.70, 1]]}
        new = {'matrix': [[1, .81], [.81, 1]]}
        self.assertEqual(relationship_changes(old, new, .75)['emerging'], [[0, 1]])
        self.assertEqual(relationship_changes(new, old, .75)['breaking'], [[0, 1]])

    def test_liquidity_from_provider_only_and_unavailable_values_are_neutral(self):
        from types import SimpleNamespace
        from backend import daily_prices
        series = {name: daily_prices.DailySeries(rows, {'liquidity': 123456.0, 'liquidity_date': '2024-01-11'} if name == 'AAA' else {}) for name, rows in self.series.items()}
        batch = SimpleNamespace(series=series, metadata={'provider': 'yfinance', 'fetched_at': '2024-01-11T00:00:00Z', 'source': 'test', 'market': 'US', 'as_of': '2024-01-11'})
        with patch('backend.trading_sim.daily_history', return_value=batch), patch('backend.trading_sim.date_range', return_value=(DAYS[0], DAYS[-1])):
            result = analyze_galaxy({'tickers': list(series), 'window': 5, 'step': 1})
        self.assertEqual(result['liquidity']['AAA'], 123456.0)
        self.assertIsNone(result['liquidity']['BBB'])
        self.assertIn('Provider-reported', result['size_basis'])

    def test_sector_labels_are_declared_not_sourced_from_prices(self):
        from types import SimpleNamespace
        from backend import daily_prices
        batch = SimpleNamespace(series={s: daily_prices.DailySeries(rows) for s, rows in self.series.items()}, metadata={'provider': 'yfinance', 'fetched_at': 'fixture', 'source': 'test'})
        with patch('backend.trading_sim.daily_history', return_value=batch), patch('backend.trading_sim.date_range', return_value=(DAYS[0], DAYS[-1])):
            result = analyze_galaxy({'tickers': list(self.series), 'window': 5, 'sectors': {'AAA': 'Technology'}})
            different = analyze_galaxy({'tickers': list(self.series), 'window': 5, 'sectors': {'AAA': 'Energy'}})
        self.assertEqual(different['sectors']['AAA'], 'Energy')
        self.assertEqual(result['sectors']['AAA'], 'Technology')
        self.assertEqual(result['sectors']['BBB'], 'Unknown')
        self.assertIn('declared', result['sector_source'])

    def test_analysis_route_dispatches_galaxy(self):
        from backend.trading_sim import analyze
        with patch('backend.correlation_galaxy.analyze_galaxy', return_value={'frames': []}):
            self.assertEqual(analyze({'kind': 'correlation_galaxy'}), {'kind': 'correlation_galaxy', 'result': {'frames': []}})

    def test_request_limits_before_provider_access(self):
        with patch('backend.trading_sim.daily_history', side_effect=AssertionError('provider reached')):
            with self.assertRaises(ValueError):
                analyze_galaxy({'tickers': ['AAPL']})
            with self.assertRaises(ValueError):
                analyze_galaxy({'tickers': ['AAPL'] * 3})


if __name__ == '__main__':
    unittest.main()
