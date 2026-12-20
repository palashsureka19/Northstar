import datetime as dt
import io
import math
import tempfile
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse

from backend import trading_sim
from tests.daily_test_support import model_price_boundary
_model_prices = model_price_boundary()
_model_prices.start()
from backend.trading_sim import analyze, backtest, fetch_twelve_data, prices_from_csv, twelve_data_api_key
from strategies import efficient_frontier, graham_strategy, graham_valuation, markov_regimes, monte_carlo, pairs_trading
from strategies.options_model import price_option

prices = prices_from_csv("date,close\n2024-01-01,10\n2024-01-02,12\n2024-01-03,9\n2024-01-04,7\n2024-01-05,8\n")
result = backtest(prices, 1, 2, 0, 0)
assert len(result["equity"]) == 5
assert [trade["side"] for trade in result["trades"]] == ["BUY", "SELL"]
assert [trade["date"] for trade in result["trades"]] == ["2024-01-03", "2024-01-04"]
assert result["metrics"]["trades"] == 2
assert result["risk_metrics"]["closed_trades"] == 1
with tempfile.TemporaryDirectory() as directory, patch("backend.trading_sim.DB", Path(directory, "runs.sqlite3")):
    trading_sim.init_db()
    trading_sim.save_run("TEST", "CSV import", {"result": result})
    assert trading_sim.recent_runs()[0]["metrics"] == result["metrics"]
try:
    prices_from_csv("date,close\n2024-01-01,0\n")
except ValueError:
    pass
else:
    raise AssertionError("nonpositive price must fail")
try:
    prices_from_csv("<!doctype html><html><body>Verify browser</body></html>")
except ValueError as exc:
    assert "browser-verification page" in str(exc)
else:
    raise AssertionError("HTML provider response must show a useful error")
with tempfile.TemporaryDirectory() as directory:
    Path(directory, ".env").write_text("TWELVEDATA_API_KEY=test-key\n", encoding="utf-8")
    with patch("backend.trading_sim.ROOT", Path(directory)), patch.dict("os.environ", {}, clear=True):
        assert twelve_data_api_key() == "test-key"

payload = b'{"status":"ok","values":[{"datetime":"2024-01-03","close":"12"},{"datetime":"2024-01-01","close":"10"},{"datetime":"2024-01-02","close":"11"}]}'
with patch("backend.trading_sim.urllib.request.urlopen", return_value=io.BytesIO(payload)) as open_url:
    fetched = fetch_twelve_data("AAPL", dt.date(2024, 1, 1), dt.date(2024, 1, 3), "test-key")
request = open_url.call_args.args[0]
params = parse_qs(urlparse(request.full_url).query)
assert fetched == [(dt.date(2024, 1, 1), 10.0), (dt.date(2024, 1, 2), 11.0), (dt.date(2024, 1, 3), 12.0)]
assert params["apikey"] == ["test-key"] and params["adjust"] == ["all"]

with patch("backend.trading_sim.urllib.request.urlopen", return_value=io.BytesIO(b'{"status":"error","message":"Invalid API key"}')):
    try:
        fetch_twelve_data("AAPL", dt.date(2024, 1, 1), dt.date(2024, 1, 3), "test-key")
    except ValueError as exc:
        assert "Invalid API key" in str(exc)
    else:
        raise AssertionError("provider errors must be reported")

try:
    fetch_twelve_data("AAPL", dt.date(2024, 1, 1), dt.date(2024, 1, 3), "")
except ValueError as exc:
    assert "TWELVEDATA_API_KEY" in str(exc)
else:
    raise AssertionError("missing API key must fail before network access")

sample_a = [(dt.date(2024, 1, 1) + dt.timedelta(days=i), 100 + i * .2 + (i % 7) * .4) for i in range(110)]
sample_b = [(day, 80 + i * .15 + (i % 9) * .3) for i, (day, _) in enumerate(sample_a)]
scenarios = monte_carlo(sample_a, paths=100, horizon=20)
assert scenarios == monte_carlo(sample_a, paths=100, horizon=20)
assert scenarios["fan"][0]["p50"] == 10000 and len(scenarios["fan"]) >= 4
regimes = markov_regimes(sample_a)
assert regimes["state_days"]["low"] + regimes["state_days"]["high"] == len(sample_a) - 20
assert len(regimes["regime_series"]) == len(sample_a) - 20 and regimes["regime_series"][0]["date"] == sample_a[20][0].isoformat()
assert all(abs(sum(row) - 1) < .001 for row in regimes["transition_matrix"])
frontier = efficient_frontier(sample_a, sample_b)
assert len(frontier["curve"]) == 101 and frontier["curve"][0]["weight_first"] == 0
assert frontier["curve"][-1]["weight_first"] == 1
pair = pairs_trading(sample_a, sample_b)
assert len(pair["equity"]) == 110 and pair["metrics"]["trades"] == len(pair["trades"])
assert pair["z_score_series"] and pair["z_score_series"][0]["date"] > pair["equity"][0]["date"]
assert all(isinstance(trade["spread_value"], float) and math.isfinite(trade["spread_value"]) for trade in pair["trades"])
assert "sortino" in pair["risk_metrics"] and pair["risk_metrics"]["treynor"] is None
backtest_check = backtest(sample_a, 5, 20, 0, 0)
assert len(backtest_check["price_series"]) == len(sample_a) and backtest_check["price_series"][-1]["slow_sma"] is not None
flat = [(day, 100.0) for day, _ in sample_a]
extreme = [(day, 150.0 if 50 <= i < 53 else 1000.0 if i >= 53 else 100.0) for i, (day, _) in enumerate(sample_a)]
bankrupt_pair = pairs_trading(flat, extreme)
# Bankruptcy no longer triggers; equity remains positive with floored gross.
assert not bankrupt_pair["metrics"]["bankrupt"]
assert bankrupt_pair["equity"][-1]["value"] > 0
assert bankrupt_pair["metrics"]["total_return"] > -1  # > -100% return
graham = graham_valuation(5, 5, 4.4, 90)
assert graham["estimated_value"] == 92.5 and graham["margin_of_safety"] > 0
graham_prices = [(dt.date(2024, 1, 1) + dt.timedelta(days=i), price) for i, price in enumerate((70, 70, 80, 100, 120, 120, 110, 90, 70, 70))]
overvalued_rally = [(day, price) for (day, _), price in zip(graham_prices, (120, 120, 180, 240, 300, 360))]
cash_only = graham_strategy(overvalued_rally, 92.5)
assert cash_only["metrics"]["ending_value"] == 10000, cash_only["metrics"]
assert cash_only["trades"] == [] and cash_only["next_signal"] == "FLAT"
assert cash_only["metrics"]["max_drawdown"] == 0 and not cash_only["metrics"]["bankrupt"]

paper = graham_strategy(graham_prices, 100, fee_bps=0, slippage_bps=0)
assert [(trade["date"], trade["side"]) for trade in paper["trades"]] == [
    ("2024-01-02", "LONG"), ("2024-01-05", "FLAT"), ("2024-01-10", "LONG"),
]
assert paper["trades"][1]["signal_price"] == 100 and paper["trades"][1]["price"] == 120
assert paper["metrics"]["ending_value"] == 17142.86 and paper["next_signal"] == "LONG"
with_costs = graham_strategy(graham_prices[:5], 100, fee_bps=100, slippage_bps=100)
assert with_costs["metrics"]["ending_value"] == 16470.59
csv_sample = "date,close\n" + "\n".join(f"{day},{price}" for day, price in sample_a)
base_request = {"ticker": "AAA", "start": "2024-01-01", "end": "2024-04-30", "csv": csv_sample}
with patch("backend.trading_sim.fetch_twelve_data", return_value=sample_b), patch("backend.trading_sim.twelve_data_api_key", return_value="test"):
    monte_result = analyze({**base_request, "benchmark_ticker": "SPY", "kind": "monte_carlo", "paths": 100, "horizon": 20})["result"]
    markov_result = analyze({**base_request, "benchmark_ticker": "SPY", "kind": "markov_regimes"})["result"]
assert monte_result["paths"] == 100 and [item["label"] for item in monte_result["comparisons"]] == ["AAA buy-and-hold", "SPY buy-and-hold"]
assert markov_result["current_regime"] in {"low volatility", "high volatility"} and len(markov_result["comparisons"]) == 2
benchmark_csv = "date,close\n" + "\n".join(f"{day},{price}" for day, price in sample_b)
graham_csv = "date,close\n" + "\n".join(f"{day},{price}" for day, price in graham_prices)
benchmarked = analyze({**base_request, "csv": graham_csv, "kind": "graham_strategy", "eps": 5, "growth_percent": 5, "aaa_yield_percent": 4.4, "benchmark_csv": benchmark_csv})
assert benchmarked["result"]["strategy"]["risk_metrics"]["treynor"] is not None
assert analyze({"kind": "graham_valuation", "eps": 5, "growth_percent": 5, "aaa_yield_percent": 4.4, "market_price": 90})["result"]["estimated_value"] == 92.5
for kind in ("pairs_trading", "efficient_frontier"):
    with patch("backend.trading_sim.fetch_twelve_data", side_effect=[sample_a, sample_b, sample_b]), patch("backend.trading_sim.twelve_data_api_key", return_value="test") as key:
        response = analyze({"kind": kind, "tickers": ["AAA", "BBB"], "start": "2024-01-01", "end": "2024-04-30"})
    assert response["result"]["shared_bars"] == 110 and key.call_count == 3
    assert [item["label"] for item in response["result"]["comparisons"]][-1] == "SPY buy-and-hold"

with patch("backend.trading_sim.fetch_twelve_data", return_value=sample_b) as benchmark_fetch, patch("backend.trading_sim.twelve_data_api_key", return_value="test"):
    first_benchmark = trading_sim.benchmark_points("SPY", None, dt.date(2024, 1, 1), dt.date(2024, 4, 30))
    second_benchmark = trading_sim.benchmark_points("SPY", None, dt.date(2024, 1, 1), dt.date(2024, 4, 30))
assert first_benchmark == second_benchmark and benchmark_fetch.call_count == 1

option = price_option(100, 100, 365, 20, 5, "call")
option_response = analyze({"kind": "option_pricing", "spot": "100", "strike": "100", "days_to_expiry": "365", "volatility_percent": "20", "risk_free_rate_percent": "5", "option_type": "call"})
assert option_response["result"]["call_price"] == option["call_price"]
try:
    analyze({"kind": "option_pricing", "spot": 100, "strike": 100, "days_to_expiry": 30.5, "volatility_percent": 20, "risk_free_rate_percent": 5, "option_type": "call"})
except ValueError:
    pass
else:
    raise AssertionError("Fractional expiry days must fail")
assert abs(option["call_price"] - 10.4506) < .0001
assert abs(option["put_price"] - 5.5735) < .0001
assert abs(option["greeks"]["delta"] - .636831) < .000001
assert abs(option["greeks"]["gamma"] - .018762) < .000001
assert len(option["scenario"]) == 31 and option["scenario"][0]["call"] < option["scenario"][-1]["call"]
assert price_option(100, 200, 30, 25, 4.5, "call")["scenario"][0]["spot"] == 140
with_dividends = price_option(100, 100, 365, 20, 5, "put", 3)
assert abs(with_dividends["call_price"] - with_dividends["put_price"] - (100 * math.exp(-.03) - 100 * math.exp(-.05))) < .0002
assert with_dividends["greeks"]["delta"] < 0 and with_dividends["greeks"]["rho_per_rate_point"] < 0
for bad in ((100, 100, 0, 20, 5, "call"), (100, 100, 30, 0, 5, "call"), (100, 100, 30, 20, 5, "other")):
    try:
        price_option(*bad)
    except ValueError:
        pass
    else:
        raise AssertionError("Invalid option inputs must fail")


def daily_request(kind, closes, **overrides):
    # Friday is followed by Monday, so the next close is not always tomorrow.
    dates = [dt.date(2024, 1, 4) + dt.timedelta(days=i + (2 if i >= 2 else 0)) for i in range(len(closes))]
    csv = "date,close\n" + "\n".join(f"{day},{close}" for day, close in zip(dates, closes))
    return {"kind": kind, "ticker": "DEMO", "start": "2024-01-04", "end": "2024-01-12", "csv": csv,
            "lookback": "2", "fee": "0", "slippage": "0", "benchmark_ticker": "", **overrides}


def rejects_analysis(payload, message):
    try:
        analyze(payload)
    except ValueError as exc:
        assert message in str(exc), str(exc)
    else:
        raise AssertionError(f"Expected analysis to reject {message}")


with patch("backend.trading_sim.twelve_data_api_key", side_effect=AssertionError("Unexpected provider lookup")):
    for kind, closes, expected in (
        ("momentum_trading", [100, 90, 110, 80, 120], [("2024-01-08", "2024-01-09", "BUY", 80), ("2024-01-09", "2024-01-10", "SELL", 120)]),
        ("trend_following", [100, 110, 90, 80, 70], [("2024-01-05", "2024-01-08", "BUY", 90), ("2024-01-08", "2024-01-09", "SELL", 80)]),
        ("mean_reversion", [100, 70, 68, 72, 100], [("2024-01-05", "2024-01-08", "BUY", 68), ("2024-01-09", "2024-01-10", "SELL", 100)]),
        ("breakout_trading", [100, 110, 120, 115, 100, 95, 130], [("2024-01-08", "2024-01-09", "BUY", 115), ("2024-01-10", "2024-01-11", "SELL", 95)]),
    ):
        request = daily_request(kind, closes, threshold_percent=10)
        response = analyze(request)
        daily = response["result"]
        assert response["kind"] == kind and response["source"] == "CSV import" and response["symbols"] == ["DEMO"]
        assert [(t["signal_date"], t["date"], t["side"], t["price"]) for t in daily["trades"]] == expected
        assert all(point["value"] == 10000 for point in daily["equity"] if point["date"] < expected[0][1])
        assert daily["risk_metrics"]["closed_trades"] == 1
        assert daily["benchmark"] is None and [item["label"] for item in daily["comparisons"]] == ["DEMO buy-and-hold"]
        rejects_analysis({**request, "end": "2024-01-08", "lookback": 3}, "daily closes")

    tied_mean = daily_request("trend_following", [10.04, 10.06, 10.05, 10, 8], lookback=3)
    assert not analyze(tied_mean)["result"]["trades"], "An equal close is not above the SMA"
    tied_discount = daily_request("mean_reversion", [11.77, 9.63, 10], threshold_percent=10)
    assert analyze(tied_discount)["result"]["metrics"]["trades"] == 1, "The entry discount is inclusive"
    unchanged_close = daily_request("trend_following", [100, 110, 16.22, 16.22])
    assert analyze(unchanged_close)["result"]["risk_metrics"]["win_rate"] == 0, "A break-even trade is not a win"

    momentum_request = daily_request("momentum_trading", [100, 90, 110, 80, 120])
    charged = analyze({**momentum_request, "fee": 50, "slippage": 150})["result"]
    assert charged["equity"][3]["value"] == 9803.92 and charged["metrics"]["ending_value"] == 14411.76
    small_gross_gain = analyze(daily_request("momentum_trading", [100, 90, 110, 80, 82], fee=100, slippage=100))["result"]
    assert small_gross_gain["risk_metrics"]["win_rate"] == 0
    open_position = analyze(daily_request("trend_following", [100, 110, 110]))["result"]
    assert len(open_position["trades"]) == 1 and open_position["risk_metrics"]["closed_trades"] == 0
    assert not analyze(daily_request("breakout_trading", [100] * 5))["result"]["trades"]
    offline_default = dict(momentum_request)
    del offline_default["benchmark_ticker"]
    assert analyze(offline_default)["result"]["benchmark"] is None
    benchmarked = analyze({**momentum_request, "benchmark_ticker": "REF", "benchmark_csv": daily_request("momentum_trading", [100, 102, 98, 109, 110])["csv"]})["result"]
    assert benchmarked["benchmark"] == "REF (CSV)" and benchmarked["risk_metrics"]["beta"] is not None
    short_benchmark = daily_request("momentum_trading", [100, 102, 98, 109])["csv"]
    rejects_analysis({**momentum_request, "benchmark_csv": short_benchmark}, "first and last closes")
    rejects_analysis({**momentum_request, "lookback": 20, "benchmark_ticker": "REF"}, "22 daily closes")
    longer_request = daily_request("trend_following", [100, 110, 90, 95, 103, 98, 120])
    reference_rows = daily_request("trend_following", [100, 101, 106, 101, 112, 108, 125])["csv"].splitlines()
    sparse_benchmark = "\n".join([reference_rows[0], *reference_rows[1::2]])
    sparse = analyze({**longer_request, "benchmark_csv": sparse_benchmark})["result"]
    assert sparse["comparisons"][0] == analyze(longer_request)["result"]["comparisons"][0]
    assert sparse["risk_metrics"]["beta"] is None and sparse["risk_metrics"]["treynor"] is None

    spy_from_csv = analyze({**momentum_request, "ticker": "SPY", "benchmark_ticker": "SPY"})["result"]
    for changes, message in (
        ({"lookback": 2.9}, "Lookback"), ({"lookback": True}, "Lookback"), ({"lookback": 501}, "Lookback"),
        ({"fee": -1}, "Commission"), ({"slippage": "nan"}, "Slippage"),
        ({"kind": "mean_reversion", "threshold_percent": 0}, "Entry discount"),
        ({"csv": "   "}, "CSV"), ({"ticker": None}, "Ticker"),
    ):
        rejects_analysis({**momentum_request, **changes}, message)

    market_request = {"kind": "market_making", "events": "80", "seed": "42", "max_inventory": "1", "fee": "10"}
    market = analyze(market_request)
    sim = market["result"]
    assert market == analyze(market_request)
    assert sim["equity"] != analyze({**market_request, "seed": 43})["result"]["equity"]
    assert sim["synthetic"] and len(sim["equity"]) == 81 and "risk_metrics" not in sim
    assert {fill["side"] for fill in sim["trades"]} == {"BUY", "SELL"}
    assert sim["metrics"]["trades"] == len(sim["trades"]) and len(sim["trades"]) < 80
    fills = {fill["event"]: fill for fill in sim["trades"]}
    assert len(fills) == len(sim["trades"])
    cash, inventory, fees = 10000.0, 0, 0.0
    for event, point in enumerate(sim["equity"]):
        assert "date" not in point and point["event"] == event and abs(point["inventory"]) <= 1
        if event in fills:
            fill = fills[event]
            assert "date" not in fill and math.isclose(fill["fee"], fill["price"] * .001)
            side = 1 if fill["side"] == "BUY" else -1
            prior_mid = sim["equity"][event - 1]["mid"]
            assert math.isclose(fill["price"], prior_mid * (1 - side * .001))
            assert side * fill["trade_price"] <= side * fill["price"]
            inventory += side
            cash -= side * fill["price"] + fill["fee"]
            fees += fill["fee"]
            assert fill["inventory"] == inventory
        assert point["inventory"] == inventory and point["value"] == round(cash + inventory * point["mid"], 2)
    assert sim["ending_inventory"] == inventory and math.isclose(sim["total_fees"], fees)
    free = analyze({**market_request, "fee": 0})["result"]
    assert abs(free["metrics"]["ending_value"] - sim["metrics"]["ending_value"] - fees) <= .01
    no_fills = analyze({**market_request, "spread_bps": 500})["result"]
    assert no_fills["trades"] == [] and no_fills["metrics"]["ending_value"] == 10000
    for changes, message in (
        ({"events": 9}, "Event count"), ({"events": 1001}, "Event count"),
        ({"seed": True}, "Seed"), ({"seed": 2**32}, "Seed"),
        ({"max_inventory": 1.5}, "Inventory cap"), ({"max_inventory": 51}, "Inventory cap"),
        ({"spread_bps": 0}, "Quoted spread"), ({"fee": 101}, "Commission"),
    ):
        rejects_analysis({**market_request, **changes}, message)

with patch("backend.trading_sim.fetch_twelve_data", return_value=prices_from_csv(momentum_request["csv"])), patch("backend.trading_sim.twelve_data_api_key", return_value="test-key") as key:
    analyze({**momentum_request, "benchmark_ticker": "SPY"})
assert key.call_count == 1, "A pasted CSV must not be cached as a provider benchmark"
assert [item["label"] for item in spy_from_csv["comparisons"]] == ["SPY buy-and-hold"]

provider_request = {key: value for key, value in momentum_request.items() if key != "csv"}
provider_body = b'{"values":[{"datetime":"2024-01-10","close":"120"},{"datetime":"2024-01-09","close":"80"},{"datetime":"2024-01-08","close":"110"},{"datetime":"2024-01-05","close":"90"},{"datetime":"2024-01-04","close":"100"}]}'
with patch("backend.trading_sim.twelve_data_api_key", return_value="test-key"), patch("backend.trading_sim.urllib.request.urlopen", return_value=io.BytesIO(provider_body)) as provider:
    from_provider = analyze(provider_request)
assert from_provider["source"] == "Twelve Data adjusted daily close" and from_provider["result"]["metrics"]["ending_value"] == 15000
assert parse_qs(urlparse(provider.call_args.args[0].full_url).query)["symbol"] == ["DEMO"]

print("self-check passed")
