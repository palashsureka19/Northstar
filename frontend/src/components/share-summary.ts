import type { WorkspaceLimit } from "./workspace-limits";

export type ShareReport = {
  facts: readonly string[];
  result: Record<string, unknown>;
  details?: readonly string[];
};

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const rates = new Set([
  "total_return",
  "annualized_return",
  "annual_return",
  "annual_volatility",
  "volatility",
  "current_volatility",
  "median_volatility",
  "max_drawdown",
  "win_rate",
  "exposure",
  "probability_of_loss",
  "weight_first",
]);
const formatPercent = new Intl.NumberFormat("en-US", {
  style: "percent",
  maximumSignificantDigits: 6,
}).format;
const formatNumber = new Intl.NumberFormat("en-US", {
  maximumSignificantDigits: 9,
}).format;
const formatMoney = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 2,
}).format;
const dollars = new Set([
  "starting_value",
  "ending_value",
  "estimated_value",
  "market_price",
  "call_price",
  "put_price",
  "total_fees",
  "p5",
  "p50",
  "p95",
]);
const measures = new Set([
  "sharpe",
  "sortino",
  "beta",
  "treynor",
  "risk_reward",
  "trades",
  "closed_trades",
  "bankrupt",
  "paths",
  "horizon",
  "day",
  "low",
  "high",
  "shared_bars",
  "synthetic",
  "seed",
  "events",
  "max_inventory",
  "ending_inventory",
  "spread_bps",
  "fee_bps",
  "delta",
  "gamma",
  "vega_per_vol_point",
  "theta_per_day",
  "rho_per_rate_point",
  "eps",
  "growth_percent",
  "aaa_yield_percent",
  "margin_of_safety_percent",
  "min_count",
  "bar_count",
  "observation_count",
  "interval_minutes",
]);
const label = (key: string) =>
  key.charAt(0).toUpperCase() + key.slice(1).replaceAll("_", " ");
const oneLine = (value: string) => value.replace(/[\r\n\t]+/g, " ");

function scalarRows(data: Record<string, unknown>) {
  return Object.entries(data).flatMap(([key, value]) => {
    if (!rates.has(key) && !dollars.has(key) && !measures.has(key)) return [];
    const display =
      value === null
        ? "Unavailable"
        : typeof value === "boolean"
          ? value
            ? "Yes"
            : "No"
          : typeof value === "number" && Number.isFinite(value)
            ? rates.has(key)
              ? formatPercent(value)
              : dollars.has(key)
                ? formatMoney(value)
                : formatNumber(value)
            : null;
    return display === null ? [] : [`${label(key)}: ${display}`];
  });
}

export function downloadSummary(
  workspace: string,
  title: string,
  guide: WorkspaceLimit,
  report: ShareReport,
) {
  const { result } = report;
  const strategy = record(result.strategy);
  const metrics = {
    ...record(result.metrics ?? strategy.metrics),
    ...record(result.risk_metrics ?? strategy.risk_metrics),
  };
  if (workspace === "sma")
    metrics.sharpe = record(result.risk_metrics).sharpe ?? null;
  const equity = result.equity ?? strategy.equity;
  if (metrics.ending_value == null && Array.isArray(equity))
    metrics.ending_value = record(equity.at(-1)).value;
  const rows = scalarRows({ ...result, ...metrics });
  const extras = [
    "valuation",
    "maximum_sharpe",
    "minimum_volatility",
    "call_greeks",
    "put_greeks",
    "state_days",
  ];
  for (const key of extras) {
    const fields = scalarRows(record(result[key]));
    if (fields.length) rows.push("", label(key), ...fields);
  }
  if (Array.isArray(result.fan)) {
    const terminal = scalarRows(record(result.fan.at(-1)));
    if (terminal.length)
      rows.push("", "Terminal path percentiles", ...terminal);
  }
  if (Array.isArray(result.comparisons)) {
    const comparisons = result.comparisons.flatMap((value) => {
      const { label, total_return, equity } = record(value);
      if (
        typeof label !== "string" ||
        typeof total_return !== "number" ||
        !Number.isFinite(total_return)
      )
        return [];
      const start = Array.isArray(equity) && record(equity[0]).date;
      const end = Array.isArray(equity) && record(equity.at(-1)).date;
      const dates =
        typeof start === "string" &&
        typeof end === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(start) &&
        /^\d{4}-\d{2}-\d{2}$/.test(end)
          ? ` (${start} to ${end})`
          : "";
      return [`${oneLine(label)}: ${formatPercent(total_return)}${dates}`];
    });
    if (comparisons.length)
      rows.push("", "Buy-and-hold references", ...comparisons);
  }
  const text = [
    `Northstar — ${title}`,
    "",
    ...report.facts.map(oneLine),
    "",
    "Results",
    ...rows,
    ...(report.details ?? []),
    "",
    "Method & limits",
    guide.method,
    ...guide.limits.map((limit) => `- ${limit}`),
    "",
    "Summary only. Raw imports and full chart and trade data are not included.",
    "",
  ].join("\n");
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/plain;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `northstar-${workspace}-summary.txt`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
