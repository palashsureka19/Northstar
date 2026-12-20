"""Deterministic checks for realized trade and daily equity risk measures."""

from strategies.risk_metrics import closed_returns_from_orders, summarize_risk

equity = [
    {"date": "2024-01-01", "value": 100},
    {"date": "2024-01-02", "value": 110},
    {"date": "2024-01-03", "value": 99},
    {"date": "2024-01-04", "value": 109},
    {"date": "2024-01-05", "value": 106},
]
benchmark = [
    {"date": "2024-01-01", "value": 100},
    {"date": "2024-01-02", "value": 105},
    {"date": "2024-01-03", "value": 100},
    {"date": "2024-01-04", "value": 104},
    {"date": "2024-01-05", "value": 101},
]
result = summarize_risk(equity, [.1, -.05, .2, -.1], benchmark)
assert result["closed_trades"] == 4
assert result["win_rate"] == .5
assert result["risk_reward"] == 2
assert result["sharpe"] is not None and result["sortino"] is not None
assert result["beta"] is not None and result["treynor"] is not None
assert summarize_risk(equity)["treynor"] is None
assert summarize_risk(equity, [.1])["risk_reward"] is None
orders = [{"date": "2024-01-02", "side": "BUY"}, {"date": "2024-01-03", "side": "SELL"}]
assert abs(closed_returns_from_orders(equity, orders, {"BUY"}, {"SELL"})[0] + .01) < 1e-12
try:
    closed_returns_from_orders(equity, [orders[0], {"date": "2024-01-03", "side": "BUY"}], {"BUY"}, {"SELL"})
except ValueError:
    pass
else:
    raise AssertionError("Direct reversals need engine-recorded trade returns")

flat = [{"date": f"2024-01-0{i}", "value": 100} for i in range(1, 5)]
assert summarize_risk(flat)["sharpe"] is None
assert summarize_risk(flat)["sortino"] is None
for bad in ([{"date": "2024-01-01", "value": 100}, {"date": "2024-01-01", "value": 101}],):
    try:
        summarize_risk(bad)
    except ValueError:
        pass
    else:
        raise AssertionError("Duplicate equity dates must fail")
print("risk self-check passed")
