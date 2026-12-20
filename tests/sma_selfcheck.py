"""Offline SMA accounting and HTTP snapshot regression checks."""

import datetime as dt
import json
import math
import sqlite3
import tempfile
import threading
import unittest
from contextlib import closing
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

from backend import trading_sim
from tests.daily_test_support import model_price_boundary


FIRST = dt.date(2000, 1, 1)
CLOSES = [10, 12, 9, 7, 8]
FAST_GRID = [10, 15, 20, 30, 50]
SLOW_GRID = [40, 50, 100, 150, 200]


def sample(closes):
    return [(FIRST + dt.timedelta(days=i), close) for i, close in enumerate(closes)]


def csv_text(prices):
    return "date,close\n" + "\n".join(f"{day},{price}" for day, price in prices)


class SmaEngineTests(unittest.TestCase):
    def test_closed_trip_uses_next_close_and_counts_both_sides_of_cost(self):
        result = trading_sim.backtest(sample(CLOSES), 1, 2, 40, 60, capital=20000)
        shares = 20000 / (9 * 1.01)
        proceeds = shares * 7 * .99
        self.assertEqual([(t["date"], t["side"], t["price"]) for t in result["trades"]],
                         [("2000-01-03", "BUY", 9), ("2000-01-04", "SELL", 7)])
        self.assertEqual(result["metrics"]["trades"], 2)
        self.assertEqual(result["risk_metrics"]["closed_trades"], 1)
        self.assertEqual(result["metrics"]["exposure"], .25)
        self.assertEqual(result["equity"][0]["value"], 20000)
        self.assertEqual(result["equity"][-1]["value"], round(proceeds, 2))
        trip, = result["round_trips"]
        self.assertEqual((trip["entry_date"], trip["exit_date"]), ("2000-01-03", "2000-01-04"))
        self.assertEqual((trip["entry_price"], trip["exit_price"], trip["holding_days"]), (9, 7, 1))
        for key, expected in {"shares": shares, "costs": shares * (9 + 7) * .01,
                              "net_pnl": proceeds - 20000, "net_return": proceeds / 20000 - 1,
                              "mae": 7 / 9 - 1, "mfe": 0}.items():
            with self.subTest(key=key):
                self.assertAlmostEqual(trip[key], expected)

    def test_excursions_use_intervening_closes_and_holding_days_are_calendar_days(self):
        prices = [(day + dt.timedelta(days=2 if i >= 4 else 0), close)
                  for i, (day, close) in enumerate(sample([10, 12, 13, 16, 11, 9, 12]))]
        result = trading_sim.backtest(prices, 1, 2, 40, 60)
        self.assertIn("round_trips", result)
        trip, = result["round_trips"]
        self.assertAlmostEqual(trip["mfe"], 16 / 13 - 1)
        self.assertEqual(trip["holding_days"], 5)
        self.assertEqual(result["metrics"]["exposure"], 3 / 6)

    def test_open_holding_is_one_fill_and_no_realized_trip(self):
        result = trading_sim.backtest(sample([10, 12, 13, 16]), 1, 2, 0, 0)
        self.assertEqual([t["side"] for t in result["trades"]], ["BUY"])
        self.assertEqual(result["metrics"]["trades"], 1)
        self.assertEqual(result.get("round_trips"), [])
        self.assertAlmostEqual(result["metrics"]["exposure"], 1 / 3)
        self.assertEqual(result["risk_metrics"]["closed_trades"], 0)
        self.assertIsNone(result["risk_metrics"]["win_rate"])
        self.assertGreater(result["equity"][-1]["value"], 10000)

    def test_gross_gain_is_a_loss_when_both_cost_sides_are_charged(self):
        result = trading_sim.backtest(sample([10, 12, 9, 9.14, 8]), 1, 2, 50, 50)
        self.assertEqual(result["risk_metrics"]["win_rate"], 0)
        self.assertLess(result["round_trips"][0]["net_return"], 0)

    def test_exact_break_even_after_costs_is_not_a_win(self):
        result = trading_sim.backtest(sample([100, 101, 99.75, 100.25]), 1, 2, 12.5, 12.5)
        trip, = result["round_trips"]
        self.assertEqual((trip["net_pnl"], trip["net_return"], result["risk_metrics"]["win_rate"]), (0, 0, 0))

    def test_rounding_display_equity_does_not_erase_a_win(self):
        result = trading_sim.backtest(sample([10, 12, 9, 9.001, 8]), 1, 2, 0, 0, capital=1)
        self.assertEqual(result["equity"][-1]["value"], 1)
        self.assertGreater(result["round_trips"][0]["net_pnl"], 0)
        self.assertEqual(result["risk_metrics"]["win_rate"], 1)

    def test_engine_rejects_invalid_parameters_without_needing_a_trade(self):
        prices = sample([100] * 5)
        for args in ((True, 2, 0, 0), (1, 2.5, 0, 0), (1, 2, math.nan, 0),
                     (1, 2, 0, math.nan), (1, 2, 0, math.inf), (1, 2, -1, 0), (1, 2, 0, 1001)):
            with self.subTest(args=args), self.assertRaises(ValueError):
                trading_sim.backtest(prices, *args)
        for capital in (0, 1e9 + 1, math.inf, math.nan, True):
            with self.subTest(capital=capital), self.assertRaises(ValueError):
                trading_sim.backtest(prices, 1, 2, 0, 0, capital=capital)

    def test_buy_hold_uses_selected_capital(self):
        holding = trading_sim.buy_hold(sample(CLOSES), "DEMO", capital=25000)
        self.assertEqual(holding["equity"][0]["value"], 25000)
        self.assertEqual(holding["equity"][-1]["value"], 20000)
        self.assertAlmostEqual(holding["total_return"], -.2)


class SmaHttpTests(unittest.TestCase):
    def setUp(self):
        directory = self.enterContext(tempfile.TemporaryDirectory())
        self.db_path = Path(directory, "runs.sqlite3")
        self.enterContext(patch.object(trading_sim, "DB", self.db_path))
        self.enterContext(model_price_boundary())
        for target in ("backend.trading_sim.twelve_data_api_key", "backend.trading_sim.fetch_twelve_data",
                       "backend.yahoo_fundamentals.lookup", "urllib.request.urlopen"):
            blocked = self.enterContext(patch(target, side_effect=ValueError(f"Unexpected external access: {target}")))
            self.addCleanup(blocked.assert_not_called)
        trading_sim.init_db()
        server = self.enterContext(ThreadingHTTPServer(("127.0.0.1", 0), trading_sim.Handler))
        thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": .01})
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)
        self.port = server.server_address[1]
        self.inputs = {"ticker": " demo ", "start": "1999-12-31", "end": "2000-01-05",
                       "fast": "1", "slow": "2", "fee": "40", "slippage": 60}
        self.primary_csv = csv_text(sample(CLOSES))

    def request(self, path, data=None, expected=200):
        with closing(HTTPConnection("127.0.0.1", self.port, timeout=15)) as conn:
            if data is None:
                conn.request("GET", path)
            else:
                body = data if isinstance(data, str) else json.dumps(data, allow_nan=False)
                conn.request("POST", path, body, {"Content-Type": "application/json"})
            response = conn.getresponse()
            result = json.load(response, parse_constant=lambda value: self.fail(f"Invalid JSON number: {value}"))
            self.assertEqual(response.status, expected, str(result)[:240])
            return result

    def rejects(self, path, data):
        result = self.request(path, data, expected=400)
        self.assertIsInstance(result.get("error"), str)
        self.assertTrue(result["error"].strip())
        self.assertNotRegex(result["error"], r"Unexpected external access|NoneType|has no attribute")
        return result["error"]

    def rows(self):
        with closing(sqlite3.connect(self.db_path)) as db:
            return db.execute("SELECT id, created, ticker, source, result FROM runs ORDER BY id").fetchall()

    def test_primary_csv_saves_one_snapshot(self):
        extra = [(FIRST - dt.timedelta(days=2), 80), (FIRST + dt.timedelta(days=5), 1)]
        output = self.request("/api/run", {**self.inputs, "csv": csv_text(sample(CLOSES) + extra), "capital": "20000"})
        self.assertEqual((output["ticker"], output["fast"], output["slow"], output["source"]), ("DEMO", 1, 2, "CSV import"))
        self.assertEqual(output.get("parameters"), {"start": "1999-12-31", "end": "2000-01-05", "capital": 20000,
                                                   "fee": 40, "slippage": 60, "benchmark_ticker": None, "benchmark_source": None})
        self.assertEqual((output["from"], output["to"]), ("2000-01-01", "2000-01-05"))
        result = output["result"]
        self.assertIsNone(result["benchmark"])
        comparison, = result["comparisons"]
        self.assertEqual(comparison["label"], "DEMO buy-and-hold")
        self.assertEqual([p["value"] for p in comparison["equity"]], [20000, 24000, 18000, 14000, 16000])
        self.assertNotIn("sensitivity", result)
        before = self.rows()
        self.assertEqual(len(before), 1)
        saved, = self.request("/api/runs")
        self.assertEqual((saved["ticker"], saved["source"], saved["metrics"]), ("DEMO", "CSV import", result["metrics"]))
        self.assertEqual(self.request(f"/api/runs/{saved['id']}"), output)
        self.assertEqual(self.rows(), before)

    def test_invalid_inputs_are_rejected_before_fetch_or_save(self):
        for changes in (
            {"csv": "\n "}, {"csv": None}, {"csv": "invalid"}, {"csv": "date,close\n2000-01-01,NaN"},
            {"benchmark_csv": ""}, {"benchmark_csv": None}, {"benchmark_csv": "invalid"},
            {"benchmark_ticker": "invalid!"}, {"benchmark_ticker": False}, {"ticker": None},
            {"start": "2000-01-05"}, {"end": "9999-12-31"}, {"start": "not-a-date"},
            {"fast": 1.5}, {"slow": True}, {"slow": "2.5"}, {"slow": 1}, {"fast": 0},
            {"fee": "NaN"}, {"fee": 1001}, {"fee": True}, {"slippage": "Infinity"}, {"slippage": -1}, {"slippage": " "},
            {"capital": 0}, {"capital": 1e9 + 1}, {"capital": True}, {"capital": "Infinity"},
            {"include_grid": "false"}, {"include_grid": 1}, {"kind": "markov_regimes"},
            {"csv": self.primary_csv, "end": "2000-01-03", "slow": 3, "benchmark_ticker": "REF"},
        ):
            with self.subTest(changes=changes):
                self.rejects("/api/run", {**self.inputs, **changes})
        self.rejects("/api/run", [])
        self.assertEqual(self.rows(), [])

    def test_raw_json_numbers_are_validated_before_float_conversion(self):
        def raw_body(inputs, **tokens):
            fields = json.dumps({key: value for key, value in inputs.items() if key not in tokens})
            return fields[:-1] + "".join(f',"{key}":{token}' for key, token in tokens.items()) + "}"

        for field, token, pattern in (("fast", "1.0000000000000001", r"(?i)fast|window|whole|integer"),
                                      ("fee", "-1e-400", r"(?i)fee|commission|cost|basis points")):
            with self.subTest(field=field, token=token):
                error = self.rejects("/api/run", raw_body(self.inputs, **{field: token}))
                self.assertRegex(error, pattern)
        self.assertEqual(self.rows(), [])

        body = raw_body({**self.inputs, "csv": self.primary_csv}, fast="1.0", slow="2.0", fee="4e1")
        output = self.request("/api/run", body)
        self.assertEqual((output["fast"], output["slow"], output["parameters"]["fee"]), (1, 2, 40))
        self.assertEqual(len(self.rows()), 1)

    def test_short_provider_range_requires_four_dates_only_for_distinct_benchmark(self):
        start, end = dt.date(2024, 1, 8), dt.date(2024, 1, 10)
        inputs = {**self.inputs, "start": start.isoformat(), "end": end.isoformat()}
        with self.subTest(benchmark="default SPY"):
            error = self.rejects("/api/run", inputs)
            self.assertRegex(error, r"(?i)benchmark|four|at least 4")
        self.assertEqual(self.rows(), [])

        prices = [(start + dt.timedelta(days=i), close) for i, close in enumerate([10, 12, 9])]
        for ticker, source in (("demo", "primary"), ("", None)):
            with self.subTest(benchmark=ticker):
                with (patch.object(trading_sim, "twelve_data_api_key", return_value="fixture") as key,
                      patch.object(trading_sim, "fetch_twelve_data", return_value=prices) as fetch):
                    output = self.request("/api/run", {**inputs, "benchmark_ticker": ticker})
                key.assert_called_once()
                fetch.assert_called_once_with("DEMO", start, end, "fixture")
                self.assertEqual(output["parameters"]["benchmark_source"], source)
                self.assertEqual(len(output["result"]["comparisons"]), 1)
        self.assertEqual(len(self.rows()), 2)

    def test_same_ticker_reuses_primary_unless_separate_csv_is_supplied(self):
        inputs = {**self.inputs, "csv": self.primary_csv, "benchmark_ticker": " demo "}
        for extra, source, label, count in (({}, "primary", "DEMO", 1),
                                           ({"benchmark_csv": csv_text(sample([10, 12, 9, 8, 11]))}, "csv", "DEMO (CSV)", 2)):
            with self.subTest(source=source):
                output = self.request("/api/run", {**inputs, **extra})
                self.assertIn("parameters", output)
                self.assertEqual(output["parameters"]["benchmark_ticker"], "DEMO")
                self.assertEqual(output["parameters"]["benchmark_source"], source)
                result = output["result"]
                self.assertEqual(result["benchmark"], label)
                self.assertEqual(len(result["comparisons"]), count)
                self.assertIsNotNone(result["risk_metrics"]["beta"])
                if source == "csv":
                    self.assertEqual(result["comparisons"][1]["label"], label)
                    self.assertEqual(result["comparisons"][1]["equity"][-1]["value"], 11000)
        self.assertEqual(len(self.rows()), 2)

    def test_distinct_benchmark_curves_share_dates_without_inventing_return_intervals(self):
        prices = sample([10, 12, 9, 7, 8, 10, 11, 8, 12])
        reference = [(day, close) for (day, _), close in zip(prices[1::2], [20, 19, 21, 30])]
        output = self.request("/api/run", {**self.inputs, "end": "2000-01-09", "csv": csv_text(prices),
                                           "capital": 20000, "benchmark_ticker": "ref", "benchmark_csv": csv_text(reference)})
        result = output["result"]
        self.assertIsNone(result["risk_metrics"]["beta"])
        self.assertIsNone(result["risk_metrics"]["treynor"])
        self.assertEqual(output["parameters"]["benchmark_ticker"], "REF")
        self.assertEqual(output["parameters"]["benchmark_source"], "csv")
        self.assertEqual(result["benchmark"], "REF (CSV)")
        target, comparison = result["comparisons"]
        self.assertEqual(comparison["label"], "REF (CSV)")
        for curve in (target, comparison):
            self.assertEqual([p["date"] for p in curve["equity"]], [day.isoformat() for day, _ in reference])
            self.assertEqual(curve["equity"][0]["value"], 20000)
        self.assertEqual(target["equity"][-1]["value"], 13333.33)
        self.assertAlmostEqual(comparison["total_return"], .5)

    def test_risk_still_uses_matched_intervals_when_reference_has_a_gap(self):
        prices = sample([10, 12, 9, 9, 18, 12, 6, 12, 12])
        reference = [(prices[i][0], close) for i, close in zip((0, 1, 2, 5, 6, 7, 8), (20, 20, 20, 100, 50, 50, 50))]
        output = self.request("/api/run", {**self.inputs, "end": "2000-01-09", "csv": csv_text(prices),
                                           "fee": 0, "slippage": 0, "benchmark_csv": csv_text(reference)})
        result = output["result"]
        self.assertAlmostEqual(result["risk_metrics"]["beta"], 1)
        # On the five exactly matched intervals, both returns are 0, 0, -0.5, 0, 0.
        self.assertAlmostEqual(result["risk_metrics"]["treynor"], -.5 / 5 * 252)
        self.assertEqual(result["benchmark"], "Benchmark (CSV)")
        self.assertEqual(result["comparisons"][1]["label"], "Benchmark (CSV)")
        self.assertIsNone(output["parameters"]["benchmark_ticker"])

    def test_distinct_benchmark_minimums_apply_after_clipping(self):
        for reference in (sample([20, 21, 19]) + [(FIRST - dt.timedelta(days=2), 90)],
                          sample([20, 21, 19, 23, 25, 22, 24, 26])[4:]):
            with self.subTest(reference=reference):
                self.rejects("/api/run", {**self.inputs, "end": "2000-01-08", "csv": self.primary_csv,
                                          "benchmark_csv": csv_text(reference)})
        self.assertEqual(self.rows(), [])
        matching_two = sample([20, 21, 19, 23, 25, 22, 24])[3:]
        output = self.request("/api/run", {**self.inputs, "end": "2000-01-08", "csv": self.primary_csv,
                                           "benchmark_csv": csv_text(matching_two)})
        self.assertEqual([[point["date"] for point in c["equity"]] for c in output["result"]["comparisons"]],
                         [["2000-01-04", "2000-01-05"]] * 2)

    def test_provider_default_spy_and_grid_do_not_refetch_or_resave(self):
        prices = sample([100 + 10 * math.sin(i / 7) + i * .03 for i in range(221)])
        reference = sample([90 + (i % 7) + i * .05 for i in range(221)])
        inputs = {**self.inputs, "fast": 20, "slow": 50, "end": prices[-1][0].isoformat(), "include_grid": True}
        with (patch.object(trading_sim, "twelve_data_api_key", return_value="fixture"),
              patch.object(trading_sim, "fetch_twelve_data", side_effect=[prices, reference]) as fetch):
            output = self.request("/api/run", inputs)
        self.assertEqual([c.args[0] for c in fetch.call_args_list], ["DEMO", "SPY"])
        result = output["result"]
        self.assertIn("sensitivity", result)
        grid = result["sensitivity"]
        self.assertEqual((grid["fast"], grid["slow"]), (FAST_GRID, SLOW_GRID))
        cells = {(c["fast"], c["slow"]): c for c in grid["cells"]}
        self.assertEqual(len(grid["cells"]), 23)
        self.assertEqual(set(cells), {(fast, slow) for fast in FAST_GRID for slow in SLOW_GRID if fast < slow})
        self.assertEqual(cells[20, 50], {"fast": 20, "slow": 50, "total_return": result["metrics"]["total_return"],
                                         "sharpe": result["risk_metrics"]["sharpe"]})
        self.assertIsNotNone(cells[20, 50]["sharpe"])
        self.assertEqual(output["source"], "Twelve Data adjusted daily close")
        self.assertEqual(output["parameters"]["benchmark_source"], "twelve_data")
        self.assertEqual(output["parameters"]["benchmark_ticker"], "SPY")
        self.assertEqual(output["parameters"]["capital"], 10000)
        saved, = self.request("/api/runs")
        self.assertEqual(self.request("/api/runs/{}".format(saved["id"])), output)
        self.assertEqual([c["label"] for c in result["comparisons"]], ["DEMO buy-and-hold", "SPY buy-and-hold"])
        self.assertEqual(len(self.rows()), 1)

    def test_provider_benchmark_can_be_disabled_or_explicit_from_csv_primary(self):
        for inputs, symbol, source, label in (
            ({"benchmark_ticker": ""}, "DEMO", None, None),
            ({"csv": self.primary_csv, "benchmark_ticker": " ref "}, "REF", "twelve_data", "REF"),
        ):
            with self.subTest(inputs=inputs):
                with (patch.object(trading_sim, "twelve_data_api_key", return_value="fixture"),
                      patch.object(trading_sim, "fetch_twelve_data", return_value=sample(CLOSES)) as fetch):
                    output = self.request("/api/run", {**self.inputs, **inputs, "kind": "sma"})
                self.assertEqual([c.args[0] for c in fetch.call_args_list], [symbol])
                self.assertEqual(output["result"]["benchmark"], label)
                self.assertEqual(output.get("parameters", {}).get("benchmark_source", "missing"), source)
                self.assertEqual(len(output["result"]["comparisons"]), 2 if label else 1)
        self.assertEqual(len(self.rows()), 2)

    def test_flat_grid_is_feasible_at_41_and_5000_closes_with_null_sharpe(self):
        for count, slow_windows in ((41, [40]), (5000, SLOW_GRID)):
            with self.subTest(count=count):
                prices = sample([100] * count)
                output = self.request("/api/run", {**self.inputs, "csv": csv_text(prices), "include_grid": True,
                                                   "end": prices[-1][0].isoformat()})
                result = output["result"]
                self.assertIsNone(result["risk_metrics"]["sharpe"])
                self.assertIn(type(result["metrics"]["sharpe"]), (int, float))
                self.assertIn("sensitivity", result)
                cells = result["sensitivity"]["cells"]
                expected = {(f, s) for f in FAST_GRID for s in slow_windows if f < s}
                self.assertEqual(len(cells), len(expected))
                self.assertEqual({(c["fast"], c["slow"]) for c in cells}, expected)
                self.assertTrue(all(c["sharpe"] is None and c["total_return"] == 0 for c in cells))
        self.assertEqual(len(self.rows()), 2)

    def test_grid_omitted_when_disabled_infeasible_or_over_cutoff(self):
        for count, flags in ((41, {}), (41, {"include_grid": False}), (40, {"include_grid": True}),
                             (5001, {"include_grid": True})):
            with self.subTest(count=count, flags=flags):
                prices = sample([100] * count)
                output = self.request("/api/run", {**self.inputs, "csv": csv_text(prices), **flags,
                                                   "end": prices[-1][0].isoformat()})
                self.assertNotIn("sensitivity", output["result"])
        self.assertEqual(len(self.rows()), 4)

    def test_legacy_replay_preserves_unknown_fields_and_writes_nothing(self):
        legacy = {"ticker": "OLD", "source": "CSV import", "result": {"metrics": {"total_return": 0},
                                                                      "legacy_note": {"keep": [1, None]}}}
        trading_sim.save_run("OLD", "CSV import", legacy)
        before = self.rows()
        saved, = self.request("/api/runs")
        self.assertEqual(saved["metrics"], legacy["result"]["metrics"])
        self.assertEqual(self.request(f"/api/runs/{saved['id']}"), legacy)
        self.request("/api/runs/0", expected=404)
        self.assertEqual(self.rows(), before)

    def test_research_csv_defaults_offline_and_preserves_explicit_reference_without_saving(self):
        prices = sample([100 + i * .2 + (i % 7) * .4 for i in range(110)])
        reference = csv_text([(day, 80 + i * .15 + (i % 9) * .3) for i, (day, _) in enumerate(prices)])
        inputs = {"ticker": "DEMO", "start": FIRST.isoformat(), "end": prices[-1][0].isoformat(), "csv": csv_text(prices),
                  "paths": 100, "horizon": 20, "eps": 5, "growth_percent": 5, "aaa_yield_percent": 4.4}
        for kind in ("monte_carlo", "markov_regimes", "graham_strategy"):
            cases = (({}, None, ["DEMO buy-and-hold"]),
                     ({"benchmark_ticker": "REF", "benchmark_csv": reference}, "REF (CSV)",
                      ["DEMO buy-and-hold", "REF (CSV) buy-and-hold"]))
            for extra, label, labels in cases:
                with self.subTest(kind=kind, reference=label):
                    output = self.request("/api/analyze", {**inputs, "kind": kind, **extra})
                    self.assertEqual((output["kind"], output["source"], output["symbols"]), (kind, "CSV import", ["DEMO"]))
                    result = output["result"]
                    self.assertEqual(result["benchmark"], label)
                    self.assertEqual([c["label"] for c in result["comparisons"]], labels)
                    self.assertEqual(result["comparisons"][0]["equity"][0]["value"], 10000)
            with self.subTest(kind=kind, blank_csv=True):
                self.rejects("/api/analyze", {**inputs, "kind": kind, "csv": " "})
        self.assertEqual(self.rows(), [])


if __name__ == "__main__":
    unittest.main()
