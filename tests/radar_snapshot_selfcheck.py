"""Offline checks for the generated Radar snapshot."""
import datetime as dt
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from strategies.radar_snapshot import build_snapshot, refresh_snapshot
from strategies import radar


class RadarSnapshotTests(unittest.TestCase):
    def test_snapshot_preserves_rotate_result_and_marks_demo(self):
        sessions = [dt.date(2024, month, day) for month in range(1, 7) for day in (1, 2, 3, 4)]
        closes = {f'Sector {i}': {day: 100 + i for day in sessions} for i in range(6)}
        result = build_snapshot(closes, sessions, now=dt.datetime(2024, 6, 5, tzinfo=dt.timezone.utc))
        self.assertTrue(result['demo'])
        self.assertEqual(result['basis'], 'Price-only index simulation')
        self.assertEqual(result['as_of'], result['curve'][-1]['date'])
        self.assertTrue(result['updated_at'].endswith('+00:00'))
        for key in ('as_of', 'cost_bps', 'curve', 'rebalances'):
            self.assertEqual(result[key], radar.rotate(closes, sessions)[key])

    def test_failed_refresh_leaves_existing_snapshot_unchanged(self):
        with TemporaryDirectory() as directory:
            target = Path(directory) / 'radar.json'
            original = '{"last_good":true}\n'
            target.write_text(original, encoding='utf-8')
            missing_input = Path(directory) / 'missing.csv'
            with self.assertRaises((ValueError, OSError)):
                refresh_snapshot(target, csv_path=missing_input)
            self.assertEqual(target.read_text(encoding='utf-8'), original)

    def test_refresh_writes_parseable_snapshot_atomically(self):
        with TemporaryDirectory() as directory:
            target = Path(directory) / 'radar.json'
            refresh_snapshot(target)
            data = json.loads(target.read_text(encoding='utf-8'))
            self.assertEqual(set(('demo', 'source', 'basis', 'updated_at', 'as_of', 'cost_bps', 'curve', 'rebalances')) - data.keys(), set())
            self.assertTrue(data['demo'])
            self.assertEqual(data['basis'], 'Price-only index simulation')

    def test_local_csv_cannot_be_written_to_static_public_directory(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            public = root / 'frontend/public'
            public.mkdir(parents=True)
            csv_path = root / 'prices.csv'
            names = [f'Sector {i}' for i in range(6)]
            lines = ['date,' + ','.join(names)]
            for month in range(1, 7):
                lines.append(f'2026-{month:02d}-01,' + ','.join(str(100 + month + i) for i in range(6)))
            csv_path.write_text('\n'.join(lines), encoding='utf-8')
            target = public / 'radar.json'
            with self.assertRaisesRegex(ValueError, 'static public directory'):
                refresh_snapshot(target, csv_path=csv_path)
            self.assertFalse(target.exists())


if __name__ == '__main__':
    unittest.main()
