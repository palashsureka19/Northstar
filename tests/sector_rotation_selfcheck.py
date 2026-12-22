"""Offline checks for the Market Watch sector rotation payload and alignment."""
import datetime as dt
import math
import unittest
from unittest.mock import patch

from backend import daily_prices as daily
from backend import sector_rotation as rotation
from backend import trading_sim as app


def weekdays(start, end):
    days, cursor = [], start
    while cursor <= end:
        if cursor.weekday() < 5:
            days.append(cursor)
        cursor += dt.timedelta(days=1)
    return days


DAYS = weekdays(dt.date(2024, 1, 1), dt.date(2024, 12, 31))


def raw_universe(days=DAYS, *, skip=None, metadata=None, start=None, end=None):
    """Deterministic price-index series with distinct trends and cycles."""
    start = start or days[0]
    end = end or days[-1]
    symbols = [key for key, _ in rotation.SECTORS] + [key for key, _ in rotation.BENCHMARKS]

    def fetch(wire, fetch_start, fetch_end):
        key = next(
            name for name in symbols
            if daily.mapped_symbol(name, "IN", "yfinance") == wire
        )
        index = symbols.index(key)
        rows = []
        for offset, day in enumerate(days):
            if not start <= day <= end:
                continue
            if skip and key == skip[0] and day == skip[1]:
                rows.append((day, float("nan")))
                continue
            base = 100 + index * 13
            trend = (index - 6) * 0.012 * offset
            cycle = 4 * math.sin(offset / (11 + index % 5) + index)
            rows.append((day, round(base * (1 + trend / 100) * (1 + cycle / 100), 4)))
        meta = {
            "symbol": wire.partition(":")[0], "currency": "INR",
            "exchange_timezone": "Asia/Kolkata", "exchange": "NSI",
            "instrument_type": "INDEX", "price_basis": daily.INDEX, "interval": "1day",
        }
        meta.update(metadata or {})
        return daily.DailySeries(rows, meta)

    return fetch


class SectorRotationChecks(unittest.TestCase):
    def test_momentum_window_validation(self):
        self.assertEqual(rotation.parse_momentum(20), 20)
        self.assertEqual(rotation.parse_momentum(" 5 "), 5)
        self.assertEqual(rotation.parse_momentum(60), 60)
        for bad in (True, 4, 61, 20.5, "20.0", "", None, [], "abc"):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                rotation.parse_momentum(bad)

    def test_quadrant_semantics_match_map_axes(self):
        self.assertEqual(rotation.quadrant(101, 1), "leading")
        self.assertEqual(rotation.quadrant(100, 0), "leading")
        self.assertEqual(rotation.quadrant(101, -1), "weakening")
        self.assertEqual(rotation.quadrant(100, -0.01), "weakening")
        self.assertEqual(rotation.quadrant(99, 1), "improving")
        self.assertEqual(rotation.quadrant(99, -1), "lagging")

    def test_align_sessions_intersects_and_rejects_bad_rows(self):
        dates = [dt.date(2024, 1, 2), dt.date(2024, 1, 3), dt.date(2024, 1, 4)]
        common, closes = rotation.align_sessions({
            "A": [(dates[0], 10.0), (dates[1], 11.0), (dates[2], 12.0)],
            "B": [(dates[1], 5.0), (dates[2], 6.0)],
        })
        self.assertEqual(common, dates[1:])
        self.assertEqual(closes, {"A": [11.0, 12.0], "B": [5.0, 6.0]})
        for rows in (
            [(dates[1], 1.0), (dates[0], 2.0)],
            [(dates[0], 1.0), (dates[0], 2.0)],
            [(dates[0], 0)],
            [(dates[0], float("nan"))],
            [(dt.datetime(2024, 1, 2, 10), 1.0)],
        ):
            with self.subTest(rows=rows), self.assertRaises(ValueError):
                rotation.align_sessions({"A": rows})

    def test_snapshot_alignment_and_placeholder_exclusion(self):
        skip_day = DAYS[30]
        series, metadata = rotation.fetch_universe(
            [key for key, _ in rotation.SECTORS] + [key for key, _ in rotation.BENCHMARKS],
            DAYS[0], DAYS[-1], fetch=raw_universe(skip=("NIFTYBANK", skip_day)),
        )
        self.assertEqual(metadata["provider"], "yfinance")
        self.assertEqual(metadata["price_basis"], daily.INDEX)
        self.assertEqual(metadata["excluded_placeholder_rows"], 1)
        for key in series:
            self.assertNotIn(skip_day, [day for day, _ in series[key]])
            self.assertEqual([day for day, _ in series[key]], DAYS[:30] + DAYS[31:])
            self.assertTrue(all(math.isfinite(close) and close > 0 for _, close in series[key]))
        bad_meta_cases = (
            {"currency": "USD"}, {"exchange": "NASDAQ"}, {"price_basis": daily.ADJUSTED},
            {"instrument_type": "EQUITY"}, {"exchange_timezone": "America/New_York"},
        )
        for bad in bad_meta_cases:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                rotation.fetch_universe(
                    ["NIFTY50", "NIFTY100", "NIFTY500"],
                    DAYS[0], DAYS[-1], fetch=raw_universe(metadata=bad),
                )

    def payload(self, days=DAYS, momentum_window=20, **changes):
        series, metadata = rotation.fetch_universe(
            [key for key, _ in rotation.SECTORS] + [key for key, _ in rotation.BENCHMARKS],
            days[0], days[-1], fetch=raw_universe(days=days, **changes),
        )
        return rotation.build_payload(series, metadata, momentum_window=momentum_window), series

    def test_payload_shape_windows_and_no_lookahead(self):
        payload, series = self.payload()
        self.assertEqual(payload["kind"], "sector_rotation")
        self.assertFalse(payload["demo"])
        self.assertEqual(len(payload["sectors"]), 12)
        self.assertEqual(len({sector["color"] for sector in payload["sectors"]}), 12)
        self.assertEqual([b["key"] for b in payload["benchmarks"]], ["NIFTY50", "NIFTY100", "NIFTY500"])
        daily_tf = payload["timeframes"]["daily"]
        weekly_tf = payload["timeframes"]["weekly"]
        self.assertEqual(daily_tf["momentum_window"], 20)
        self.assertEqual(weekly_tf["momentum_window"], 4)
        self.assertEqual(len(daily_tf["dates"]), len(DAYS) - 20)
        self.assertEqual(daily_tf["dates"][0], DAYS[20].isoformat())
        self.assertEqual(weekly_tf["dates"][-1], DAYS[-1].isoformat())
        self.assertLess(len(weekly_tf["dates"]), len(daily_tf["dates"]))
        for benchmark in ("NIFTY50", "NIFTY100", "NIFTY500"):
            for item in daily_tf["benchmarks"][benchmark]["series"]:
                self.assertEqual(len(item["rs"]), len(daily_tf["dates"]))
                self.assertEqual(len(item["momentum"]), len(daily_tf["dates"]))
                self.assertTrue(all(math.isfinite(value) for value in item["rs"] + item["momentum"]))
        # Recompute one frame by hand from aligned closes (NIFTY50 benchmark).
        symbol = rotation.SECTORS[0][0]
        dates = [day for day, _ in series[symbol]]
        closes = dict(series[symbol])
        bench = dict(series["NIFTY50"])
        index = 58
        ratio = closes[dates[index]] / bench[dates[index]]
        base = closes[dates[0]] / bench[dates[0]]
        prior = closes[dates[index - 20]] / bench[dates[index - 20]]
        frame = daily_tf["dates"].index(dates[index].isoformat())
        item = daily_tf["benchmarks"]["NIFTY50"]["series"][0]
        self.assertAlmostEqual(item["rs"][frame], round(100 * ratio / base, 4), places=3)
        self.assertAlmostEqual(item["momentum"][frame], round(100 * (ratio / prior - 1), 4), places=3)
        # Changing closes after a cutoff cannot alter frames on or before the cutoff.
        changed = {key: list(rows) for key, rows in series.items()}
        cutoff = dates[120]
        for position, (day, close) in enumerate(changed[symbol]):
            if day > cutoff:
                changed[symbol][position] = (day, close * 3)
        mutated = rotation.build_payload(changed, {"provider": "yfinance"}, momentum_window=20)
        self.assertEqual(mutated["timeframes"]["daily"]["dates"], daily_tf["dates"])
        cutoff_frame = daily_tf["dates"].index(cutoff.isoformat()) + 1
        for original, update in zip(
            daily_tf["benchmarks"]["NIFTY50"]["series"],
            mutated["timeframes"]["daily"]["benchmarks"]["NIFTY50"]["series"],
        ):
            self.assertEqual(original["rs"][:cutoff_frame], update["rs"][:cutoff_frame])
            self.assertEqual(original["momentum"][:cutoff_frame], update["momentum"][:cutoff_frame])
            if original["key"] == symbol:
                self.assertNotEqual(original["rs"][cutoff_frame:], update["rs"][cutoff_frame:])
                self.assertNotEqual(original["momentum"][cutoff_frame:], update["momentum"][cutoff_frame:])
            else:
                self.assertEqual(original["rs"], update["rs"])
                self.assertEqual(original["momentum"], update["momentum"])

    def test_weekly_baseline_and_short_history_errors(self):
        payload, _ = self.payload()
        weekly = payload["timeframes"]["weekly"]
        self.assertEqual(weekly["dates"][-1], DAYS[-1].isoformat())
        # Too few sessions fails with a clear validation error.
        short = DAYS[:22]
        with self.assertRaises(ValueError):
            self.payload(days=short, momentum_window=20)
        with self.assertRaises(ValueError):
            rotation.build_payload({}, {})

    def test_demo_payload_is_explicitly_labelled(self):
        today = dt.date(2026, 12, 22)
        payload = rotation.demo_payload(today=today)
        self.assertTrue(payload["demo"])
        self.assertEqual(payload["source"], "Synthetic demo series; not market data")
        self.assertEqual(payload["as_of"], "2026-12-22")
        self.assertEqual(payload["to"], "2026-12-22")
        self.assertEqual(payload["to"], payload["timeframes"]["daily"]["dates"][-1])
        for timeframe in ("daily", "weekly"):
            data = payload["timeframes"][timeframe]
            self.assertGreater(len(data["dates"]), 20)
            for item in data["benchmarks"]["NIFTY50"]["series"]:
                self.assertTrue(all(math.isfinite(value) for value in item["rs"] + item["momentum"]))

    def test_analyze_route_returns_sector_rotation_result(self):
        demo = rotation.demo_payload(today=dt.date(2026, 12, 22))
        with patch.object(rotation, "snapshot", return_value=demo) as snapshot, \
             patch.object(app, "save_run", side_effect=AssertionError("No saved runs")):
            response = app.analyze({"kind": "sector_rotation", "momentum_window": 10})
        self.assertEqual(response["kind"], "sector_rotation")
        self.assertIs(response["result"], demo)
        snapshot.assert_called_once_with(momentum=10)
        with self.assertRaises(ValueError):
            app.analyze({"kind": "sector_rotation", "momentum_window": 4})


if __name__ == "__main__":
    unittest.main()
