import type { SmaRun } from "./SmaReport";

export type ComparisonEntry = { id: number; created: string; run: SmaRun };
type ComparisonRow = { key: string; label: string; values: string[] };
const missing = "Not recorded";
const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value : null;
const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const number = (value: unknown) => finite(value) ? String(value) : missing;
const ratio = (value: unknown) => finite(value) ? value.toFixed(2) : missing;
const percent = (value: unknown) => finite(value) ? `${(value * 100).toFixed(2)}%` : missing;
const bps = (value: unknown) => finite(value) ? `${value} bps per execution` : missing;

function benchmark(run: SmaRun): string | null {
  const params = run.parameters;
  if (!params || params.benchmark_source === undefined || params.benchmark_ticker === undefined) return null;
  if (params.benchmark_source === null && params.benchmark_ticker === null) return "None";
  if (!text(params.benchmark_source)) return null;
  if (params.benchmark_ticker !== null && !text(params.benchmark_ticker)) return null;
  return `${params.benchmark_source} / ${params.benchmark_ticker ?? "No ticker"}`;
}

function capital(run: SmaRun): string {
  if (!finite(run.parameters?.capital)) return missing;
  const amount = run.parameters.capital.toLocaleString("en-US", {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  });
  return text(run.currency) ? `${run.currency} ${amount}` : `${amount} (currency not recorded)`;
}

type Metadata = { label: string; read: (run: SmaRun) => unknown };
const metadata: Metadata[] = [
  { label: "Ticker", read: run => text(run.ticker) },
  { label: "Market", read: run => text(run.market) },
  { label: "Currency", read: run => text(run.currency) },
  { label: "Price source", read: run => text(run.source) },
  { label: "Requested start date", read: run => text(run.parameters?.start) },
  { label: "Requested end date", read: run => text(run.parameters?.end) },
  { label: "Observed start date", read: run => text(run.from) },
  { label: "Observed end date", read: run => text(run.to) },
  { label: "Starting capital", read: run => finite(run.parameters?.capital) ? run.parameters.capital : null },
  { label: "Fee", read: run => finite(run.parameters?.fee) ? run.parameters.fee : null },
  { label: "Slippage", read: run => finite(run.parameters?.slippage) ? run.parameters.slippage : null },
  { label: "Benchmark configuration", read: benchmark },
];

export function comparisonWarnings(entries: ComparisonEntry[]): string[] {
  if (entries.length === 0) return [];
  const differing: string[] = [];
  const unrecorded = entries.map((entry) => ({ id: entry.id, labels: [] as string[] }));
  for (const { label, read } of metadata) {
    const values = entries.map(({ run }) => read(run));
    values.forEach((value, index) => {
      if (value == null) unrecorded[index].labels.push(label);
    });
    if (new Set(values.filter(value => value != null)).size > 1) differing.push(label);
  }
  return [
    ...(differing.length ? [`Differs between saved runs: ${differing.join(", ")}.`] : []),
    ...unrecorded
      .filter(({ labels }) => labels.length)
      .map(({ id, labels }) => `Comparability not verified — not recorded for run #${id}: ${labels.join(", ")}.`),
  ];
}

export function buildComparisonRows(entries: ComparisonEntry[]): ComparisonRow[] {
  const row = (key: string, label: string, read: (entry: ComparisonEntry) => string): ComparisonRow =>
    ({ key, label, values: entries.map(read) });
  const runRow = (key: string, label: string, read: (run: SmaRun) => string) =>
    row(key, label, entry => read(entry.run));
  return [
    runRow("total_return", "Total return", run => percent(run.result.metrics.total_return)),
    runRow("max_drawdown", "Maximum drawdown", run => percent(run.result.metrics.max_drawdown)),
    runRow("sharpe", "Sharpe (saved metrics)", run => ratio(run.result.metrics.sharpe)),
    // Backend metrics.trades counts every BUY/SELL execution, including an unclosed entry.
    runRow("trades", "Execution count", run => number(run.result.metrics.trades)),
    runRow("closed_trades", "Closed trades", run => number(run.result.risk_metrics?.closed_trades)),
    runRow("annualized_return", "Annualized return", run => percent(run.result.metrics.annualized_return)),
    runRow("volatility", "Annualized volatility", run => percent(run.result.metrics.volatility)),
    runRow("exposure", "Exposure", run => percent(run.result.metrics.exposure)),
    runRow("win_rate", "Win rate", run => percent(run.result.risk_metrics?.win_rate)),
    runRow("risk_reward", "Risk/reward ratio", run => ratio(run.result.risk_metrics?.risk_reward)),
    runRow("risk_sharpe", "Sharpe (risk metrics)", run => ratio(run.result.risk_metrics?.sharpe)),
    runRow("sortino", "Sortino ratio", run => ratio(run.result.risk_metrics?.sortino)),
    runRow("beta", "Beta", run => ratio(run.result.risk_metrics?.beta)),
    runRow("treynor", "Treynor ratio", run => ratio(run.result.risk_metrics?.treynor)),
    runRow("ticker", "Ticker", run => text(run.ticker) ?? missing),
    runRow("market", "Market", run => text(run.market) ?? missing),
    runRow("currency", "Currency", run => text(run.currency) ?? missing),
    runRow("source", "Price source", run => text(run.source) ?? missing),
    runRow("fast", "Fast SMA window (sessions)", run => number(run.fast)),
    runRow("slow", "Slow SMA window (sessions)", run => number(run.slow)),
    runRow("requested_start", "Requested start date", run => text(run.parameters?.start) ?? missing),
    runRow("requested_end", "Requested end date", run => text(run.parameters?.end) ?? missing),
    runRow("observed_start", "Observed start date", run => text(run.from) ?? missing),
    runRow("observed_end", "Observed end date", run => text(run.to) ?? missing),
    runRow("capital", "Starting capital", capital),
    runRow("fee", "Fee (basis points per execution)", run => bps(run.parameters?.fee)),
    runRow("slippage", "Slippage (basis points per execution)", run => bps(run.parameters?.slippage)),
    runRow("benchmark", "Benchmark configuration (source / ticker)", run => benchmark(run) ?? missing),
    row("id", "Saved run ID", entry => number(entry.id)),
    row("created", "Saved at", entry => text(entry.created) ?? missing),
  ];
}
