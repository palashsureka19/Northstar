# Northstar public demo — design brief

**Goal:** A portfolio visitor sees Northstar working on arrival and understands what the research tool does in one interaction. Extend the obsidian-and-mint identity in `DESIGN.md`; do not redesign the local workbench.

## The two views

1. **Compare.** Open on Momentum versus buy-and-hold with no setup. A four-strategy table shows net return, max drawdown, and fills. Selecting a row changes the strategy plotted; changing costs updates the chart and results. Explain the assumptions beneath the results.
2. **Intraday Map.** Five weekday rows by 13 half-hour regular-session windows. Toggle signed **Median return** and **Typical move** (median absolute return). Selecting a cell reveals the time window, sample count, median, and middle 50% of observed moves. Label both views **Simulated prices**. Do not imply forecasts or a historical track record.

## Analytical rules

- Reuse the four daily-close strategies. Give them sufficient pre-period warmup, then score the same 120 closes from $10,000. The first scored close can signal; the earliest fill is the next available close. No forced sale at the end. Buy-and-hold uses the same dates and excludes costs; label this. Cost presets are 0, 10, and 25 total bps per side (commission/slippage 0/0, 5/5, 5/20); default 10.
- Real intraday analysis requires real intraday bars; daily closes cannot recover it. V1 accepts 30-minute `timestamp,open,close` CSV with offset-aware ISO 8601 bar-start timestamps. Group by weekdays and slots from 09:30 to 15:30 in `America/New_York`. Use only complete regular sessions; omit early closes and sessions with missing bars, reject duplicates and malformed prices. Report exclusions and counts.
- Slot return is `(close / open - 1) * 10_000` bps. Compute medians and quartiles across sessions within each cell. Fewer than 10 valid sessions means show no estimate, not zero. The map describes the input period; it does not establish persistence or tradability.

## Boundaries and acceptance

- Preview a separate static build with reproducible, labeled sample data: no live data, credentials, uploads, local API, or database. Real data requires redistribution clearance before any public use.
- Preserve the local app, SMA-only History, and the original database and Git index. Keep the Pairs refresh parked. No staging, publication, or deployment without separate approval.
- At 1440 × 900 the chart and cost control are visible on arrival. At phone widths the chart comes before its settings, and there is no page-level sideways scroll. The heatmap may scroll inside a named region; provide numeric values, a legend, and keyboard and touch access. No decorative glow or splash screen.
