import math
import statistics

# Test with extremely volatile returns to trigger gross <= 0

n_days = 40

# Asset A: normal then extreme crash
prices_a = [100.0]
for i in range(1, n_days):
    if i < 30:
        prices_a.append(prices_a[-1] * 1.005)  # 0.5% daily drift
    elif i == 30:
        prices_a.append(prices_a[-1] * 0.4)  # 60% crash - extreme!
    else:
        prices_a.append(prices_a[-1] * 1.005)  # recovery drift

# Asset B: mild upward drift, no crash
prices_b = [100.0]
for i in range(1, n_days):
    prices_b.append(prices_b[-1] * 1.003)  # 0.3% daily drift

# Calculate daily returns
returns_a = [prices_a[i] / prices_a[i-1] - 1 for i in range(1, len(prices_a))]
returns_b = [prices_b[i] / prices_b[i-1] - 1 for i in range(1, len(prices_b))]

# Simulate pairs trading algorithm with position sizing
position = 1
value = 10000.0
equity = [{"date": 0, "value": value}]
bankrupt = False
closed_trade_returns = []

for i in range(len(returns_a)):
    a_return = returns_a[i]
    b_return = returns_b[i]

    # Pairs trading formula from strategies.py
    gross = 1 + position * 0.5 * (a_return - b_return)

    bankrupt_before = bankrupt

    if gross <= 0 or not math.isfinite(gross):
        if position:
            closed_trade_returns.append(-1.0)
        value, position, bankrupt = 0.0, 0, True

    if bankrupt and not bankrupt_before:
        print(f"-> BANKRUPTCY at day {i}: gross={gross:.4f}, a_return={a_return:.4f}, b_return={b_return:.4f}, a-b={a_return-b_return:.4f}")

    if bankrupt:
        equity.append({"date": i, "value": 0.0})
        continue

    value *= gross
    equity.append({"date": i, "value": round(value, 2)})

print(f"\nFinal value: {value}")
print(f"Total return: {(value / 10000 - 1) * 100:.1f}%")
print(f"Bankrupt: {bankrupt}")
print(f"Max drawdown: {min([e['value'] for e in equity]) / 10000 - 1 if equity else 0:.2%}")
print(f"Equity has zeros: {any(e['value'] == 0 for e in equity)}")
print(f"Equity values: { [e['value'] for e in equity]}")