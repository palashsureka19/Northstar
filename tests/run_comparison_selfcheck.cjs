const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { stripTypeScriptTypes } = require('node:module');
const filename = path.resolve(__dirname, '../frontend/src/components/run-comparison.ts');
const output = stripTypeScriptTypes(fs.readFileSync(filename, 'utf8')).replace(/^export /gm, '');
const { buildComparisonRows, comparisonWarnings } = new Function(`${output}\nreturn { buildComparisonRows, comparisonWarnings };`)();
const make = (id = 1) => ({ id, created: '2026-12-20T10:00:00Z', run: {
  ticker: 'AAPL', market: 'US', currency: 'USD', source: 'CSV import', fast: 20, slow: 50,
  from: '2020-01-02', to: '2020-12-30', parameters: {
    start: '2020-01-01', end: '2020-12-31', capital: 10000, fee: 5, slippage: 10,
    benchmark_source: null, benchmark_ticker: null,
  }, result: { metrics: { total_return: 0.125, annualized_return: 0.15, volatility: 0.2,
    sharpe: 1.25, max_drawdown: -0.08, trades: 3, exposure: 0.5 },
    risk_metrics: { closed_trades: 1, win_rate: 0, risk_reward: null, sharpe: 1.2,
      sortino: 1.3, beta: 0.8, treynor: 0.1 } },
} });
const rows = (...entries) => Object.fromEntries(buildComparisonRows(entries).map(row => [row.key, row.values]));
const a = make(), b = make(2);
assert.deepEqual(comparisonWarnings([a, b]), []);
b.run.fast = 10; b.run.slow = 40;
assert.deepEqual(comparisonWarnings([a, b]), [], 'SMA windows intentionally differ');
let r = rows(a, b);
assert.deepEqual(r.total_return, ['12.50%', '12.50%']);
assert.deepEqual(r.max_drawdown, ['-8.00%', '-8.00%']);
assert.equal(r.capital[0], 'USD 10,000.00');
assert.equal(r.fee[0], '5 bps per execution');
assert.equal(r.slippage[0], '10 bps per execution');
assert.equal(r.benchmark[0], 'None');
assert.equal(r.requested_start[0], '2020-01-01');
assert.equal(r.observed_start[0], '2020-01-02');
assert.equal(r.trades[0], '3'); assert.equal(r.closed_trades[0], '1');
assert.equal(r.win_rate[0], '0.00%');
for (const [field, value, expected] of [
  ['ticker', 'MSFT', /ticker/i], ['currency', 'INR', /currency/i],
  ['market', 'IN', /market/i], ['source', 'Yahoo Finance', /source/i],
  ['from', '2020-02-01', /observed/i], ['to', '2020-11-01', /observed/i],
]) {
  const changed = make(2); changed.run[field] = value;
  assert(comparisonWarnings([a, changed]).some(w => expected.test(w)), field);
}
for (const [field, value, expected] of [
  ['start', '2019-01-01', /requested/i], ['end', '2021-01-01', /requested/i],
  ['capital', 20000, /capital/i], ['fee', 0, /fee/i], ['slippage', 0, /slippage/i],
  ['benchmark_source', 'csv', /benchmark/i],
]) {
  const changed = make(2); changed.run.parameters[field] = value;
  assert(comparisonWarnings([a, changed]).some(w => expected.test(w)), field);
}
const legacy = make(3); delete legacy.run.parameters; delete legacy.run.currency;
assert(comparisonWarnings([legacy, legacy]).some(w => /Comparability not verified/.test(w)));
assert.equal(rows(legacy).benchmark[0], 'Not recorded');
assert.equal(rows(legacy).capital[0], 'Not recorded');
const unknown = make(); delete unknown.run.parameters.benchmark_source;
assert.equal(rows(unknown).benchmark[0], 'Not recorded');
assert(comparisonWarnings([a, unknown]).some(w => /Comparability not verified.*benchmark/i.test(w)));
const zeros = make();
for (const key of Object.keys(zeros.run.result.metrics)) zeros.run.result.metrics[key] = 0;
zeros.run.parameters.fee = 0; zeros.run.parameters.slippage = 0;
r = rows(zeros);
assert.equal(r.total_return[0], '0.00%'); assert.equal(r.trades[0], '0');
assert.equal(r.fee[0], '0 bps per execution');
for (const value of [undefined, null, NaN, Infinity, -Infinity]) {
  const invalid = make(); invalid.run.result.metrics.total_return = value;
  invalid.run.result.metrics.trades = value; invalid.run.parameters.capital = value;
  r = rows(invalid);
  assert.equal(r.total_return[0], 'Not recorded'); assert.equal(r.trades[0], 'Not recorded');
  assert.equal(r.capital[0], 'Not recorded');
  assert(comparisonWarnings([a, invalid]).some(w => /Comparability not verified.*capital/i.test(w)));
}
const noCurrency = make(); delete noCurrency.run.currency;
assert.equal(rows(noCurrency).capital[0], '10,000.00 (currency not recorded)');
assert.deepEqual(rows(b, a).id, ['2', '1'], 'column order follows entries');
assert.equal(buildComparisonRows([a]).find(row => row.key === 'trades').label, 'Execution count');
const noRisk = make(); delete noRisk.run.result.risk_metrics;
assert.equal(rows(noRisk).closed_trades[0], 'Not recorded');
const benchmarkCsv = make(); benchmarkCsv.run.parameters.benchmark_source = 'csv';
assert.equal(rows(benchmarkCsv).benchmark[0], 'csv / No ticker');
assert(comparisonWarnings([a, benchmarkCsv]).some(w => /Differs between saved runs: Benchmark configuration/.test(w)));
const missingTicker = make(); delete missingTicker.run.parameters.benchmark_ticker;
assert.equal(rows(missingTicker).benchmark[0], 'Not recorded');
const closeCapital = make(); closeCapital.run.parameters.capital += 0.001;
assert(comparisonWarnings([a, closeCapital]).some(w => /Differs between saved runs: .*Starting capital/.test(w)), 'compare recorded numbers before display rounding');
const snapshot = JSON.stringify([a,b]); buildComparisonRows([a,b]); comparisonWarnings([a,b]);
assert.equal(JSON.stringify([a,b]), snapshot, 'helpers do not mutate snapshots');
assert.deepEqual(comparisonWarnings([]), []);
assert(buildComparisonRows([]).every(row => row.values.length === 0));
assert.equal(new Set(buildComparisonRows([a]).map(row => row.key)).size, buildComparisonRows([a]).length);
console.log('run comparison selfcheck passed: equal, mismatch, legacy, benchmark, dates, zero, nonfinite, order and immutability');
