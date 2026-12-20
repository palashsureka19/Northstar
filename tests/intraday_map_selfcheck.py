"""Offline intraday CSV and loopback HTTP checks."""
import csv
import datetime as dt
import json
import tempfile
import threading
import unittest
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

from backend import trading_sim
from strategies.intraday_map import seasonality_from_csv


HEADER = "timestamp,close\n"
PAIR = HEADER + "2024-01-08T09:15Z,100\n2024-01-08T09:30:00+00:00,101\n"


def paired_bars(day, start, end, close, *, prior_close=100):
    return f"2024-01-{day:02d}T{start},{prior_close}\n2024-01-{day:02d}T{end},{close}\n"


class SeasonalityTests(unittest.TestCase):
    def test_unsorted_monday_fixture_and_sparse_tuesday(self):
        bars = "".join(
            paired_bars(day, "09:15+05:30", "09:30:00+05:30", close)
            for day, close in [(8, 101), (15, 99), (22, 101), (23, 102)]
        )
        result = seasonality_from_csv(HEADER + "\n".join(reversed(bars.splitlines())), 15)
        self.assertAlmostEqual(result["cells"][0]["mean_return"], 0.003333333333333333)
        self.assertEqual(result["cells"][0] | {"mean_return": None},
                         {"weekday": 0, "time": "09:30", "count": 3, "mean_return": None})
        self.assertEqual(result["cells"][1:], [
            {"weekday": 1, "time": "09:30", "count": 1, "mean_return": None},
        ])
        self.assertEqual({name: value for name, value in result.items() if name != "cells"}, {
            "interval_minutes": 15, "min_count": 3, "bar_count": 8, "observation_count": 4,
            "from": "2024-01-08", "to": "2024-01-23", "slots": ["09:30"],
        })

    def test_sorted_cells_distinguish_negative_zero_and_sparse_returns(self):
        negative = "".join(paired_bars(day, "11:00Z", "11:30Z", 75) for day in (8, 15, 22))
        flat = "".join(paired_bars(day, "09:00Z", "09:30Z", 100) for day in (10, 17, 24))
        sparse = paired_bars(8, "09:30Z", "10:00Z", 100)
        result = seasonality_from_csv(HEADER + flat + negative + sparse, 30)
        self.assertEqual(result["slots"], ["09:30", "10:00", "11:30"])
        self.assertEqual(result["cells"], [
            {"weekday": 0, "time": "10:00", "count": 1, "mean_return": None},
            {"weekday": 0, "time": "11:30", "count": 3, "mean_return": -0.25},
            {"weekday": 2, "time": "09:30", "count": 3, "mean_return": 0},
        ])

    def test_equal_and_opposite_returns_cancel_exactly(self):
        bars = "".join(
            paired_bars(day, "09:15Z", "09:30Z", close)
            for day, close in [(8, 110), (15, 90), (22, 100)]
        )
        cells = seasonality_from_csv(HEADER + bars, 15)["cells"]
        self.assertEqual(cells, [{"weekday": 0, "time": "09:30", "count": 3, "mean_return": 0.0}])

    def test_decimal_and_repeating_returns_cancel_exactly(self):
        for prior_close, closes in (
            (127, ("128.27", "125.73", 127)),
            (3, (5, 2, 2)),
            (11, (12, 13, 8)),
        ):
            with self.subTest(prior_close=prior_close):
                bars = "".join(
                    paired_bars(day, "09:15Z", "09:30Z", close, prior_close=prior_close)
                    for day, close in zip((8, 15, 22), closes)
                )
                cells = seasonality_from_csv(HEADER + bars, 15)["cells"]
                self.assertEqual(cells, [{"weekday": 0, "time": "09:30", "count": 3, "mean_return": 0.0}])

    def test_preserves_a_small_nonzero_decimal_return(self):
        bars = "".join(
            paired_bars(day, "09:15Z", "09:30Z", close)
            for day, close in [(8, "100.00000000000000003"), (15, 100), (22, 100)]
        )
        self.assertEqual(seasonality_from_csv(HEADER + bars, 15)["cells"][0]["mean_return"], 1e-19)

    def test_from_to_weekday_and_slot_use_the_supplied_clock(self):
        csv_text = HEADER + (
            "2024-01-08T23:55-03:00,99\n"
            "2024-01-09T01:00+03:00,101\n"
            "2024-01-09T00:00+03:00,100\n"
        )
        result = seasonality_from_csv(csv_text, 60)
        self.assertEqual((result["from"], result["to"]), ("2024-01-08", "2024-01-09"))
        self.assertEqual(result["observation_count"], 1)
        self.assertEqual(result["cells"], [{"weekday": 1, "time": "01:00", "count": 1, "mean_return": None}])

    def test_skips_wrong_length_overnight_and_offset_crossing_pairs(self):
        for bad_bars in (
            paired_bars(9, "09:00Z", "09:30Z", 101),
            paired_bars(9, "09:00Z", "09:05Z", 101),
            "2024-01-09T23:45Z,100\n2024-01-10T00:00Z,101\n",
            paired_bars(9, "11:00+02:00", "11:30+02:15", 101),
        ):
            with self.subTest(bad_bars=bad_bars):
                result = seasonality_from_csv(PAIR + bad_bars, 15)
                self.assertEqual(result["bar_count"], 4)
                self.assertEqual(result["observation_count"], 1)
                self.assertEqual(result["slots"], ["09:30"])

    def test_utc_order_does_not_bridge_an_interleaved_bar(self):
        csv_text = HEADER + (
            "2024-01-09T09:00Z,100\n"
            "2024-01-09T09:15Z,102\n"
            "2024-01-09T10:05+01:00,80\n"
            "2024-01-09T10:20+01:00,81\n"
            "2024-01-09T10:35+01:00,82\n"
        )
        result = seasonality_from_csv(csv_text, 15)
        self.assertEqual(result["observation_count"], 1)
        self.assertEqual(result["slots"], ["10:35"])

    def test_rejects_duplicate_instants_across_offsets_and_spelling(self):
        for stamp in ("2024-01-08T09:15Z", "2024-01-08T14:45+05:30", "2024-01-07T23:15-10:00"):
            with self.subTest(stamp=stamp), self.assertRaisesRegex(ValueError, r"[Dd]uplicate"):
                seasonality_from_csv(PAIR + f"{stamp},102\n", 15)

    def test_requires_at_least_one_eligible_pair(self):
        for bars in ("", "2024-01-08T09:15Z,100\n", paired_bars(8, "09:00Z", "09:30Z", 101)):
            with self.subTest(bars=bars), self.assertRaisesRegex(ValueError, r"[Nn]o eligible"):
                seasonality_from_csv(HEADER + bars, 15)

    def test_rejects_noninteger_or_unsupported_intervals(self):
        for interval in (None, "15", True, 15.0, 5):
            with self.subTest(interval=interval), self.assertRaises(ValueError):
                seasonality_from_csv(PAIR, interval)

    def test_requires_csv_text_and_well_formed_rows_with_required_columns(self):
        for csv_text in (
            None, 23, [], {}, "", "date,close\n" + PAIR.split("\n", 1)[1],
            "timestamp,price\n" + PAIR.split("\n", 1)[1],
            "timestamp,close,close\n2024-01-08T09:15Z,100,200\n2024-01-08T09:30Z,101,201\n",
            PAIR + "2024-01-08T09:45Z\n", PAIR + "2024-01-08T09:45Z,101,102\n",
            PAIR + ",\n", PAIR + '"2024-01-08T09:45Z,101\n', PAIR + "\ud800",
            PAIR + '""\n',
        ):
            with self.subTest(csv_text=csv_text), self.assertRaises(ValueError):
                seasonality_from_csv(csv_text, 15)

    def test_accepts_quoted_reordered_columns_and_ignores_extra_fields(self):
        csv_text = '\ufeff"close","note","timestamp"\r\n"100","X,Y","2024-01-08T09:15Z"\r\n101,X,2024-01-08T09:30Z\r\n'
        self.assertEqual(seasonality_from_csv(csv_text, 15)["observation_count"], 1)

    def test_rejects_naive_subminute_and_malformed_timestamps(self):
        for stamp in (
            "2024-01-08T09:45", "2024-01-08T09:45:00", "2024-01-08 09:45Z", "2024-01-08T09:45z",
            "2024-01-08T09:45:01Z", "2024-01-08T09:45:00.000Z", "2024-01-08T09:45.1Z",
            "2024-02-30T09:45Z", "2024-01-08T09:60Z", "2024-01-08T24:00Z",
            "2024-01-08T09:45+05", "2024-01-08T09:45+0530", "2024-01-08T09:45+05:30:00",
            "2024-01-08T09:45+00:60", "2024-01-08T09:45-10:70", "2024-01-08T09:45+24:00",
        ):
            with self.subTest(stamp=stamp), self.assertRaisesRegex(ValueError, r"[Tt]imestamp"):
                seasonality_from_csv(PAIR + f"{stamp},101\n", 15)

    def test_rejects_nonpositive_nonfinite_or_nonnumeric_closes(self):
        for close in ("0", "-1", "nan", "inf", "-Infinity", "1e309", "1e-400", "", "no quote"):
            with self.subTest(close=close), self.assertRaisesRegex(ValueError, r"[Cc]los"):
                seasonality_from_csv(PAIR + f"2024-01-08T09:45Z,{close}\n", 15)

    def test_decoded_utf8_size_cap_is_inclusive(self):
        # Use multibyte whitespace so a character count would miss the excess byte.
        groups, tail = divmod(2 * 1024 * 1024 - len(PAIR), 3)
        exact = PAIR + "\u2003" * groups + " " * tail
        self.assertEqual(seasonality_from_csv(exact, 15)["bar_count"], 2)
        with self.assertRaisesRegex(ValueError, r"2 MiB"):
            seasonality_from_csv(exact + " ", 15)

    def test_reports_csv_parser_field_limit(self):
        limit = csv.field_size_limit()
        first_bar = "timestamp,close,note\n2024-01-08T09:15Z,100," + "x" * limit
        second_bar = "\n2024-01-08T09:30Z,101,\n"
        self.assertEqual(seasonality_from_csv(first_bar + second_bar, 15)["bar_count"], 2)
        with self.assertRaisesRegex(ValueError, rf"(?i)field.*{limit:,}-character limit"):
            seasonality_from_csv(first_bar + "x" + second_bar, 15)

    def test_nonblank_row_cap_is_inclusive(self):
        start = dt.datetime(2024, 1, 1)
        bars = [f"{start + dt.timedelta(minutes=15 * i):%Y-%m-%dT%H:%M}Z,100\n" for i in range(20_001)]
        exact = HEADER + "\n \n".join(bars[:20_000])
        self.assertEqual(seasonality_from_csv(exact, 15)["bar_count"], 20_000)
        with self.assertRaisesRegex(ValueError, r"20,000"):
            seasonality_from_csv(exact + bars[-1], 15)

    def test_rejects_pair_return_overflow_even_when_the_cell_is_sparse(self):
        csv_text = HEADER + "2024-01-08T09:15Z,1e-308\n2024-01-08T09:30Z,1e308\n"
        with self.assertRaisesRegex(ValueError, r"[Rr]eturn"):
            seasonality_from_csv(csv_text, 15)

    def test_rejects_nonzero_returns_that_cannot_be_represented(self):
        too_small = "1." + "0" * 324 + "1"
        sparse = paired_bars(8, "09:15Z", "09:30Z", too_small, prior_close=1)
        with self.assertRaisesRegex(ValueError, r"[Rr]eturn.*too small"):
            seasonality_from_csv(HEADER + sparse, 15)

        representable = "1." + "0" * 323 + "5"
        bars = "".join(
            paired_bars(day, "09:15Z", "09:30Z", close, prior_close=1)
            for day, close in [(8, representable), (15, 1), (22, 1)]
        )
        with self.assertRaisesRegex(ValueError, r"[Rr]eturn.*too small"):
            seasonality_from_csv(HEADER + bars, 15)

    def test_finite_mean_does_not_overflow_an_intermediate_sum(self):
        bars = "".join(
            f"2024-01-{day:02d}T09:15Z,1\n2024-01-{day:02d}T09:30Z,1e308\n"
            for day in (8, 15, 22)
        )
        self.assertEqual(seasonality_from_csv(HEADER + bars, 15)["cells"][0]["mean_return"], 1e308)


class IntradayHTTPTests(unittest.TestCase):
    def post(self, port, data):
        connection = HTTPConnection("127.0.0.1", port, timeout=5)
        try:
            connection.request("POST", "/api/analyze", json.dumps(data).encode("utf-8"),
                               {"Content-Type": "application/json"})
            response = connection.getresponse()
            self.assertEqual(response.getheader("Content-Type"), "application/json")
            return response.status, json.loads(response.read())
        finally:
            connection.close()

    def test_intraday_route_neither_reads_providers_nor_changes_saved_runs(self):
        request = {"kind": "intraday_seasonality", "interval_minutes": 15, "csv": PAIR}
        guard = AssertionError("An intraday CSV request must not call a provider or read a key")
        with (
            tempfile.TemporaryDirectory() as directory,
            patch.object(trading_sim, "twelve_data_api_key", side_effect=guard) as key,
            patch.object(trading_sim, "fetch_twelve_data", side_effect=guard) as provider,
            patch.object(trading_sim.yahoo_fundamentals, "lookup", side_effect=guard) as yahoo,
            patch.object(trading_sim.urllib.request, "urlopen", side_effect=guard) as network,
        ):
            db = Path(directory, "runs.sqlite3")
            with patch.object(trading_sim, "DB", db):
                trading_sim.init_db()
                trading_sim.save_run("TEST", "CSV import", {"result": {"metrics": {"trades": 1}}})
                contents = db.read_bytes()
                with ThreadingHTTPServer(("127.0.0.1", 0), trading_sim.Handler) as server:
                    thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.01})
                    thread.start()
                    try:
                        with self.subTest(request="valid CSV without ticker or dates"):
                            status, body = self.post(server.server_port, request)
                            self.assertEqual(status, 200, body)
                            self.assertEqual(body, {
                                "kind": "intraday_seasonality", "source": "Intraday CSV import", "result": {
                                    "interval_minutes": 15, "min_count": 3, "bar_count": 2,
                                    "observation_count": 1, "from": "2024-01-08", "to": "2024-01-08",
                                    "slots": ["09:30"], "cells": [
                                        {"weekday": 0, "time": "09:30", "count": 1, "mean_return": None},
                                    ],
                                },
                            })
                        invalid_requests = [
                            (request | invalid, error_term) for invalid, error_term in (
                                ({"interval_minutes": True}, "interval"),
                                ({"interval_minutes": "15"}, "interval"),
                                ({"interval_minutes": 15.0}, "interval"),
                                ({"interval_minutes": 5}, "interval"),
                                ({"interval_minutes": None}, "interval"),
                                ({"csv": False}, "csv"),
                                ({"csv": ""}, "csv"),
                                ({"csv": PAIR + "2024-01-08T09:45,102\n"}, "timestamp"),
                            )
                        ]
                        invalid_requests += [
                            ({key: value for key, value in request.items() if key != "interval_minutes"}, "interval"),
                            ({"kind": "intraday_seasonality", "interval_minutes": 15}, "csv"),
                        ]
                        for invalid, error_term in invalid_requests:
                            with self.subTest(invalid=invalid):
                                status, body = self.post(server.server_port, invalid)
                                self.assertEqual(status, 400, body)
                                self.assertEqual(set(body), {"error"})
                                self.assertIn(error_term, body["error"].lower())
                    finally:
                        server.shutdown()
                        thread.join()
                self.assertEqual(db.read_bytes(), contents)
            key.assert_not_called()
            provider.assert_not_called()
            yahoo.assert_not_called()
            network.assert_not_called()


if __name__ == "__main__":
    unittest.main()
