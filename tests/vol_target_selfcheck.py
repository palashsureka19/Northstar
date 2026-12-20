"""Offline checks for entry-time volatility targeting on daily strategies."""
import datetime as dt
import math
import statistics
import unittest
from unittest.mock import patch

from backend import trading_sim as app
import strategies

FIRST = dt.date(2024, 1, 1)
CALM = [100.0, 100.5, 100.2, 100.7, 100.4, 100.9]  # six closes before the first fill
DOUBLING = [100, 200, 400, 800, 1600, 3200, 6400]  # every return is exactly 1.0


def prices(closes):
    return [(FIRST + dt.timedelta(days=i), close) for i, close in enumerate(closes)]


def weight(closes, index, target, vol_lookback):
    window = closes[index - vol_lookback - 1:index]
    realized = statistics.stdev([window[n] / window[n - 1] - 1 for n in range(1, len(window))]) * math.sqrt(252) * 100
    return 1.0 if realized == 0 else min(1.0, target / realized)


def exposure_after_buy(w, cost_rate):
    # shares*price = spent/(1+c); value = cash - spent + shares*price
    return (w / (1 + cost_rate)) / (1 - w * cost_rate / (1 + cost_rate))


def run(closes, target, vol_lookback=5, fee=5, slippage=5):
    result, _ = strategies.daily_close_strategy(prices(closes), "momentum_trading", 2, 0, fee, slippage, target, vol_lookback)
    return result


class VolTargetEngineTests(unittest.TestCase):
    def test_fill_close_is_excluded_from_the_lagged_window(self):
        # Same first six closes, so the SAME weight; the huge move lands only on the fill day.
        calm = run(CALM + [100.95], 1)
        spiked = run(CALM + [150.0], 1)
        self.assertEqual([t["side"] for t in calm["trades"]], ["BUY"])
        w = weight(CALM, 6, 1, 5)
        self.assertLess(w, 1.0)  # uncapped, so the window value actually matters
        self.assertEqual(calm["exposure"][6]["value"], spiked["exposure"][6]["value"])
        self.assertAlmostEqual(calm["exposure"][6]["value"], exposure_after_buy(w, .001), places=4)

    def test_weight_is_capped_at_full_exposure(self):
        capped = run(CALM + [100.95], 500)
        self.assertEqual(capped["exposure"][6]["value"], 1.0)

    def test_zero_realized_vol_uses_full_weight(self):
        result = run(DOUBLING, 20)
        self.assertEqual(weight(DOUBLING, 6, 20, 5), 1.0)
        self.assertEqual(result["exposure"][6]["value"], 1.0)

    def test_costs_charge_only_the_invested_portion(self):
        fee = slippage = 50
        cost_rate = (fee + slippage) / 10000
        result = run(CALM + [100.95], 1, fee=fee, slippage=slippage)
        w = weight(CALM, 6, 1, 5)
        equity_at_fill = result["equity"][6]["value"]
        self.assertAlmostEqual(equity_at_fill, round(10000 * (1 - w * cost_rate / (1 + cost_rate)), 2))
        # A smaller-than-full position pays less than the full-capital round trip would.
        self.assertGreater(equity_at_fill, 10000 * (1 - cost_rate / (1 + cost_rate)))

    def test_validation_bounds(self):
        for bad in ({"target": 0}, {"target": 501}, {"target": float("nan")},
                    {"vol_lookback": 4}, {"vol_lookback": 501}, {"vol_lookback": True}):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                run(CALM + [100.95], **{"target": 20, **bad})


class VolTargetApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.closes = [100 + i * .1 + 3 * math.sin(i / 5) for i in range(80)]
        cls.csv = "date,close\n" + "\n".join(
            f"{(FIRST + dt.timedelta(days=i)).isoformat()},{close:.4f}" for i, close in enumerate(cls.closes))
        cls.start, cls.end = FIRST.isoformat(), (FIRST + dt.timedelta(days=len(cls.closes) - 1)).isoformat()

    def analyze(self, **extra):
        data = {"kind": "trend_following", "csv": self.csv, "start": self.start, "end": self.end,
                "ticker": "DEMO", **extra}
        with patch.object(app, "fetch_twelve_data", side_effect=AssertionError), \
                patch.object(app, "save_run", side_effect=AssertionError):
            return app.analyze(data)["result"]

    def test_comparison_only_present_when_switched_on(self):
        self.assertNotIn("vol_target", self.analyze())
        result = self.analyze(vol_target_percent=15)
        self.assertEqual(result["vol_target"]["target_percent"], 15)
        self.assertEqual(result["vol_target"]["lookback"], 20)  # default lookback
        self.assertEqual(result["vol_target"]["comparison"]["label"], "Unscaled exposure")

    def test_api_rejects_bad_targets(self):
        for bad in (True, float("nan"), float("inf"), 0, 501, "Infinity", "abc", -5):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                self.analyze(vol_target_percent=bad)
        for bad in (True, 4, 501, 1.5):
            with self.subTest(lookback=bad), self.assertRaises(ValueError):
                self.analyze(vol_target_percent=15, vol_lookback=bad)


if __name__ == "__main__":
    unittest.main()
