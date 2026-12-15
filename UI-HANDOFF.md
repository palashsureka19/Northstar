# Northstar UI Match Handoff
## 2026-12-08 continuation
- Shell, grouped sidebar, compact configuration cards, KPI ribbon, options results, and History drawer are implemented in the React workbench. SMA and Monte Carlo secondary parameters live in expandable settings; the primary inputs and Run button share one desktop row.
- Pairs results now show a blue Z-score line, pair badge, legend, signal filters, and spread value from the backtest. Options X-axis uses the scenario's actual range. Numeric money, percent, and signal cells show a dash for non-finite values.
- History Load retrieves the stored run by ID, restores its visible result and SMA inputs, and does not create a new run. The API remains bound to localhost.
- All rendered graphs now use `lightweight-charts`: SMA, equity, regimes, Pairs, Monte Carlo, Frontier, and Options. The Frontier 3D orbit was removed. Monte Carlo draws up to 40 evenly sampled paths and shows percentile lines from all simulated paths. Options scenarios span 70–130% of strike.
- Recharts and Plotly packages and unused chart wrappers were removed. The minified main bundle is about 503 kB; Vite still reports its 500 kB chunk warning.
- Verified: `python selfcheck.py`; `npm run build`; `npm run lint` (four existing React warnings); Playwright synthetic chart flows at 1920px and 390px with no chart errors, history Load, sidebar rail, Options toggles, and Pairs filters. All nine modules were checked at 390px without horizontal overflow.


## User's acceptance criteria

Match `northstar_strategy_workbench.html` and the user's screenshots exactly across the workbench, not approximately. The user explicitly corrected this several times. Treat the references as the visual spec; do not redesign, simplify, or substitute a similar layout.

Screens to match:

- Pairs trading: latest screenshot at 1920×733, with the compact one-row toolbar, six KPI cards in one row, 65/35 Z-score chart and signal log split, grouped sidebar and exact spacing/colors.
- Options pricing: user's screenshot with one-row inputs, call/put prices side by side, three-row break-even/value panel, price sensitivity card, and Call Greeks / Put Greeks tabs.
- History drawer: user's screenshot with dimmed backdrop, 430px right panel, title/count, ticker search, All/Gains/Losses filters, Group duplicates toggle, and run rows with return/date/Load.
- Navigation and remaining strategy screens should follow the same mockup shell and visual system.

The mockup file is `northstar_strategy_workbench.html`. Compare screenshots at the same viewport and scroll position as the user references.

## Current state

- `frontend/src/App.tsx` now defaults to Pairs, groups navigation, has the compact Pairs controls (including ticker swap, editable benchmark, quick ranges and CSV toggle), has the signal chart/log split, and implements a filterable/groupable history drawer.
- `frontend/src/index.css` contains appended reference-matching layout rules. It has many dense legacy rules; inspect computed styles in browser before adding more overrides.
- `options_model.py` returns call and put Greeks while preserving the old selected-option `greeks` field. Options UI has paired prices, break-even/value rows, mode controls and Greek-side tabs.
- Pairs benchmark defaults to SPY to preserve the user's earlier explicit S&P 500 requirement. The screenshot uses QQQ; keep SPY unless the user changes that choice.
- Local app server was restarted on `127.0.0.1:8765` to load the options-model change. It returned HTTP 200.
- `frontend/node_modules/playwright` is available locally as an extraneous install; do not add it to package manifests.

## Known visual gaps to fix on resume

- Pairs screen still needs closer matching: make the chart line blue like the screenshot; add the pair badge, rolling-window subtitle and signal legend; add All/Entries/Exits controls and the Spread Val table column. Current signal table is simpler than the reference. Keep the screenshot's empty-log state when there are no signals.
- Compare exact positions and heights at 1920×733. Last Playwright geometry showed all six KPI cards share one row; controls share one row. Content begins lower in the full page because the reference screenshot is cropped below the global header—compare equivalent crops/scroll positions.
- Options screenshot needs a clean viewport-top capture. The last full-page capture was scrolled to the Greek controls (Playwright auto-scroll), which made the sticky header appear mid-image; it was not a valid top-of-page comparison.
- History UI structure is close, but recheck it over the SMA screen as shown in the reference, not over Options.
- `EquityAnalysisView` remains below Pairs results; confirm it does not intrude into the reference viewport.

## Verification already done

- `npm run build` passed after the UI and dual-Greek changes; it reports the existing large Plotly chunk warning.
- Playwright at 1920×900 verified one-row Pairs controls and six aligned KPIs, Options Greek toggle changes the displayed delta after restarting the server, History has all requested controls, and there were no browser errors.
- A synthetic local Playwright response was intercepted for Pairs; no market-data request was made during this visual check.
- `python selfcheck.py` passed before the most recent options-model change; rerun it after resuming.
- Temporary QA/rewrite scripts were removed. No screenshot artifacts were added to the repository.

## Resume sequence

1. Read this file, then inspect `frontend/src/App.tsx`, the final rules in `frontend/src/index.css`, `frontend/src/components/TimeSeriesChart.tsx`, `options_model.py`, and the reference HTML sections around Pairs, Options and History.
2. Finish the listed visual gaps with the supplied screenshots open as the direct comparison target.
3. Build, run `python selfcheck.py`, and use Playwright at the exact reference viewports/scroll positions. Do not use desktop UI.
4. Do not mark the UI task complete until the screens have been visually compared against every supplied screenshot.
