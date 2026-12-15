# Graham dashboard restart handoff

The Graham paper strategy now holds only long positions or cash. This replaces the earlier 50%-sized short, which could still go bankrupt during an overvalued rally.

## Resume steps

1. From the repo root, confirm the Graham strategy no longer shorts and run `python selfcheck.py`. Identify the **current** listener with `Get-NetTCPConnection -LocalPort 8765 -State Listen`. Before stopping anything, verify the process command line points to this repo's `trading_sim.py`. If it uses a relative script path, also compare the served `GET /` body with this repo's `frontend/dist/index.html`. Don't reuse an old PID or stop an unrelated process or one handling an active request. If the smoke test below already passes on port 8765, no restart is needed.
2. Once the stop is permitted, stop only the verified dashboard process. If the port is already free, skip the stop. Launch `python -u trading_sim.py` from the repo root in the background, using the existing interpreter and configuration where possible. Verify the new listener is on `127.0.0.1:8765` and the dashboard loads. Don't change the bind address, `.env`, or `trading_sim.sqlite3`. If the stop is denied again, report the blocker instead of retrying through another tool.
3. POST the synthetic fixture below to `http://127.0.0.1:8765/api/analyze` with `Content-Type: application/json`. Expect HTTP 200, `source: "CSV import"`, no trades, `next_signal: "FLAT"`, and `result.strategy.metrics` showing `ending_value: 10000`, `total_return: 0`, and `bankrupt: false`. Both CSV fields keep the test offline. Do not use `/api/run`, which saves a run. Leave the verified dashboard running.

## Offline smoke-test fixture

```json
{
  "kind": "graham_strategy",
  "ticker": "TEST",
  "start": "2024-01-02",
  "end": "2024-01-09",
  "eps": 5,
  "growth_percent": 5,
  "aaa_yield_percent": 4.4,
  "fee": 0,
  "slippage": 0,
  "csv": "date,close\n2024-01-02,120\n2024-01-03,120\n2024-01-04,180\n2024-01-05,240\n2024-01-08,300\n2024-01-09,360",
  "benchmark_ticker": "BENCH",
  "benchmark_csv": "date,close\n2024-01-02,100\n2024-01-03,101\n2024-01-04,102\n2024-01-05,101\n2024-01-08,103\n2024-01-09,104"
}
```
