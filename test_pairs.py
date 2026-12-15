import math
import statistics

# Simulate a simple pairs trading scenario
# Two assets with small daily returns
prices_a = [(i, 100 + i*0.5) for i in range(100)]  # Asset A with slight upward drift
prices_b = [(i, 100 + i*0.3) for i in range(100)]  # Asset B with slight upward drift, different drift

# Calculate daily returns
returns_a = [prices_a[i][1] / prices_a[i-1][1] - 1 for i in range(1, len(prices_a))]
returns_b = [prices_b[i][1] / prices_b[i-1][1] - 1 for i in range(1, len(prices_b))]

# Simulate pairs trading with the algorithm
position = 0
value = 10000.0
equity = [{"date": 0, "value": value}]
bankrupt = False
closed_trade_returns = []

for i in range(1, min(len(prices_a), len(prices_b))):
    a_return = returns_a[i-1]
    b_return = returns_b[i-1]

    # Simplified: no spread z-score, just hold position=1
    gross = 1 + position * 0.5 * (a_return - b_return)

    if gross <= 0 or not math.isfinite(gross):
        if position:
            closed_trade_returns.append(-1.0)
        value, position, bankrupt = 0.0, 0, True

    if bankrupt:
        equity.append({"date": i, "value": 0.0})
        continue

    value *= gross
    equity.append({"date": i, "value": round(value, 2)})

print(f"Final value: {value}")
print(f"Total return: {(value / 10000 - 1) * 100:.1f}%")
print(f"Bankrupt: {bankrupt}")
print(f"Equity last 5: {equity[-5:]}")