# Graph Report - Trading Sim (2026-12-09)

## Corpus Check

- 49 application and test source files scanned in code-only mode.
- Scope: current checkout, including the reviewed compact dashboard and verification.

## Summary

- 598 nodes · 1491 edges · 20 communities (16 shown, 4 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 28 edges (avg confidence: 0.86)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)

- northstar_browser.cjs
- trading_sim.py
- northstar_fixture.py
- ResearchPanels.tsx
- SmaReport.tsx
- App.tsx
- IntradayMap.tsx
- sample
- seasonality_from_csv
- App
- ResearchDashboard.tsx
- ref_react
- button.tsx
- EquityAnalysisView
- HostedChecks
- percent
- OptionsChart.tsx
- Props
- CommandPalette

## God Nodes (most connected - your core abstractions)

1. `App()` - 44 edges
2. `seasonality_from_csv()` - 29 edges
3. `analyze()` - 27 edges
4. `research_and_intraday()` - 24 edges
5. `sma_report()` - 23 edges
6. `SeasonalityTests` - 22 edges
7. `draft_and_history()` - 22 edges
8. `main()` - 21 edges
9. `button()` - 20 edges
10. `view()` - 20 edges

## Surprising Connections (you probably didn't know these)

- `HostedChecks` --uses--> `handler` [INFERRED]
  tests/vercel_selfcheck.py → api/workbench.py
- `main()` --uses--> `handler` [INFERRED]
  tests/northstar_fixture.py → api/workbench.py
- `backtest()` --calls--> `summarize_risk()` [EXTRACTED]
  trading_sim.py → risk_metrics.py
- `rejects_analysis()` --calls--> `analyze()` [EXTRACTED]
  selfcheck.py → trading_sim.py
- `analyze()` --calls--> `seasonality_from_csv()` [EXTRACTED]
  trading_sim.py → intraday_map.py

## Import Cycles

- None detected.

## Communities (20 total, 4 thin omitted)

### Community 0 - "northstar_browser.cjs"

Cohesion: 0.09
Nodes (76): advanced(), assert, benchmark_controls(), button(), capture(), caseIndex, chartTable(), { chromium } (+68 more)

### Community 1 - "trading_sim.py"

Cohesion: 0.07
Nodes (34): _normal_cdf(), price_option(), _values(), closed_returns_from_orders(), _daily_returns(), summarize_risk(), rejects_analysis(), _above_computed_level() (+26 more)

### Community 2 - "northstar_fixture.py"

Cohesion: 0.05
Nodes (14): handler, IntradayHTTPTests, snapshot(), export_project(), deny_outbound(), main(), seed_legacy(), twelve_data_response() (+6 more)

### Community 3 - "ResearchPanels.tsx"

Cohesion: 0.06
Nodes (50): ResearchPanels, FrontierChart(), FrontierPoint, percent(), Props, atDay(), dollars(), FanPoint (+42 more)

### Community 4 - "SmaReport.tsx"

Cohesion: 0.07
Nodes (54): Attribution(), buckets, ChartData(), ChartDeck(), toggle(), colors, comparePeriods(), Comparison (+46 more)

### Community 5 - "App.tsx"

Cohesion: 0.07
Nodes (30): Analysis, AnalysisView(), apiKinds, Comparison, comparisonColors, CsvTarget, dailyLookbacks, EquityAnalysis (+22 more)

### Community 6 - "IntradayMap.tsx"

Cohesion: 0.10
Nodes (26): IntradayMap, formatReturn(), intervals, IntradayMap(), analyze(), schedulePreview(), IntradayResult, isResult() (+18 more)

### Community 7 - "sample"

Cohesion: 0.19
Nodes (5): csv_text(), sample(), SmaEngineTests, SmaHttpTests, backtest()

### Community 8 - "seasonality_from_csv"

Cohesion: 0.15
Nodes (5): _mean_return(), _return_as_float(), seasonality_from_csv(), paired_bars(), SeasonalityTests

### Community 9 - "App"

Cohesion: 0.13
Nodes (21): api(), App(), applyCsv(), editResearchDraft(), invalidateWorkspaceRequests(), loadHistory(), loadSavedRun(), lookupFundamentals() (+13 more)

### Community 10 - "ResearchDashboard.tsx"

Cohesion: 0.12
Nodes (12): MarketWatch, featured, formatReturn(), pct, Props, RecentRun, ResearchDashboard(), indiaIndices (+4 more)

### Community 11 - "ref_react"

Cohesion: 0.18
Nodes (12): BenchmarkField(), Props, benchmarkRerunHint(), BenchmarkSource, initialSma, presetStart(), providerStart, SmaDraft (+4 more)

### Community 12 - "button.tsx"

Cohesion: 0.17
Nodes (9): HistoryDrawer(), NumberField(), Badge(), badgeVariants, Button(), buttonVariants, Input(), Label() (+1 more)

### Community 13 - "EquityAnalysisView"

Cohesion: 0.23
Nodes (11): comparisonOverlays(), EquityAnalysisView(), PairsSignals(), sigma(), TimeSeriesChart, TradeTable(), Card(), CardContent() (+3 more)

### Community 15 - "percent"

Cohesion: 0.40
Nodes (4): ComparisonCards(), formatReturn(), percent(), RiskMetricsView()

### Community 16 - "OptionsChart.tsx"

Cohesion: 0.50
Nodes (4): dollars(), OptionScenario, OptionsChart(), Props

## Knowledge Gaps

- **4 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions

_Questions this graph is uniquely positioned to answer:_

- **Why does `seasonality_from_csv()` connect `seasonality_from_csv` to `trading_sim.py`, `northstar_fixture.py`?**
  _High betweenness centrality (0.021) - this node is a cross-community bridge._
- **Should `northstar_browser.cjs` be split into smaller, more focused modules?**
  _Cohesion score 0.08700410396716826 - nodes in this community are weakly interconnected._
- **Why does `analyze()` connect `trading_sim.py` to `seasonality_from_csv`, `northstar_fixture.py`?**
  _High betweenness centrality (0.017) - this node is a cross-community bridge._
- **Should `trading_sim.py` be split into smaller, more focused modules?**
  _Cohesion score 0.06653683868873743 - nodes in this community are weakly interconnected._
- **Why does `App()` connect `App` to `ResearchPanels.tsx`, `App.tsx`, `IntradayMap.tsx`, `ResearchDashboard.tsx`, `ref_react`, `button.tsx`, `EquityAnalysisView`, `percent`, `CommandPalette`, `main.tsx`?**
  _High betweenness centrality (0.017) - this node is a cross-community bridge._
- **Should `northstar_fixture.py` be split into smaller, more focused modules?**
  _Cohesion score 0.054274084124830396 - nodes in this community are weakly interconnected._
- **Should `ResearchPanels.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.05961426066627703 - nodes in this community are weakly interconnected._
