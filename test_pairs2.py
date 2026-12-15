import math
import statistics

# Simulate pairs trading that could trigger bankruptcy
# Two assets with volatile daily returns that could cause gross <= 0

# Create returns that will trigger the condition
# If position=1 and a_return - b_return < -2, gross < 0

# Let's simulate a scenario where the spread widens significantly
# Asset A drops sharply while Asset B stays flat

n_days = 50
# Asset A: normal drift then sharp drop
prices_a = [100.0]
for i in range(1, n_days):
    # Most days: small positive return, then a crash day
    if i == 30:
        # Sharp crash
        prices_a.append(prices_a[-1] * 0.7)  # 30% drop
    else:
        prices_a.append(prices_a[-1] * 1.005)  # 0.5% daily drift

# Asset B: mild upward drift, no crash
prices_b = [100.0]
for i in range(1, n_days):
    prices_b.append(prices_b[-1] * 1.003)  # 0.3% daily drift

# Calculate daily returns
returns_a = [prices_a[i] / prices_a[i-1] - 1 for i in range(1, len(prices_a))]
returns_b = [prices_b[i] / prices_b[i-1] - 1 for i in range(1, len(prices_b))]

# Simulate pairs trading algorithm
position = 1  # Start long spread
value = 10000.0
equity = [{"date": 0, "value": value}]
bankrupt = False
closed_trade_returns = []

for i in range(len(returns_a)):
    a_return = returns_a[i]
    b_return = returns_b[i]

    # Pairs trading formula
    gross = 1 + position * 0.5 * (a_return - b_return)

    print(f"Day {i}: a_return={a_return:.4f}, b_return={b_return:.4f}, a-b={(a_return-b_return):.4f}, gross={gross:.4f}, position={position}, value={value:.2f}")

    if gross <= 0 or not math.isfinite(gross):
        if position:
            closed_trade_returns.append(-1.0)
        value, position, bankrupt = 0.0, 0, True
        print(f"  -> BANKRUPTCY triggered! gross={gross:.4f}")

    if bankrupt:
        equity.append({"date": i, "value": 0.0})
        continue

    value *= gross
    equity.append({"date": i, "value": round(value, 2)})

print(f"\nFinal value: {value}")
print(f"Total return: {(value / 10000 - 1) * 100:.1f}%")
print(f"Bankrupt: {bankrupt}")
print(f"Equity has zeros: {any(e['value'] == 0 for e in equity)}")