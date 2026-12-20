import datetime as dt

from backend.market_watch import IST, snapshot


open_window = snapshot(dt.datetime(2026, 12, 8, 10, 0, tzinfo=IST))
assert open_window["regular_session_window"]
assert open_window["heatmap"]["data_source"] == "NIFTY50"
assert all(item["symbol"].count(":") == 1 for item in open_window["indices"])
assert not snapshot(dt.datetime(2026, 12, 8, 16, 0, tzinfo=IST))["regular_session_window"]
assert not snapshot(dt.datetime(2026, 12, 12, 10, 0, tzinfo=IST))["regular_session_window"]
assert snapshot(dt.datetime(2026, 12, 8, 4, 30, tzinfo=dt.timezone.utc))["as_of_ist"].startswith("2026-12-08T10:00")
print("market watch self-check passed")
