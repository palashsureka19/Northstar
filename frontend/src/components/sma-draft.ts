export const providerStart = "2020-01-01";
export const today = new Date().toISOString().slice(0, 10);
export type BenchmarkSource =
  "csv" | "twelve_data" | "yfinance" | "primary" | null;

export const initialSma = {
  ticker: "AAPL",
  fast: "20",
  slow: "50",
  capital: "10000",
  fee: "5",
  slippage: "5",
  start: providerStart,
  end: today,
  range: "Max",
  source: "provider" as "provider" | "csv",
  csv: "",
  useBenchmark: true,
  benchmarkTicker: "SPY",
  benchmarkCsv: "",
  benchmarkCsvTicker: "",
  savedBenchmarkSource: null as BenchmarkSource,
  includeGrid: false,
};
export type SmaDraft = typeof initialSma;

export function benchmarkRerunHint(draft: SmaDraft) {
  if (!draft.useBenchmark || draft.benchmarkCsv) return "";
  if (draft.savedBenchmarkSource === "csv")
    return "Paste the saved benchmark CSV again in Advanced settings";
  const reference = draft.benchmarkTicker.trim().toUpperCase();
  if (
    draft.source === "csv" &&
    (draft.savedBenchmarkSource === "twelve_data" ||
      draft.savedBenchmarkSource === "yfinance")
  )
    return `The saved ${reference} reference uses ${draft.savedBenchmarkSource === "yfinance" ? "Yahoo Finance" : "Twelve Data"}, which this CSV run won’t fetch. Paste a replacement benchmark CSV in Advanced settings`;
  if (
    draft.savedBenchmarkSource === "primary" &&
    reference !== draft.ticker.trim().toUpperCase()
  )
    return `Restore the primary ticker to ${reference}, paste a replacement benchmark CSV in Advanced settings`;
  return "";
}

export function presetStart(end: string, years: number | null, csv = "") {
  if (years == null) {
    if (!csv) return providerStart;
    return (
      csv
        .match(/^\s*\d{4}-\d{2}-\d{2}(?=\s*,)/gm)
        ?.map((date) => date.trim())
        .filter((date) => date <= end)
        .sort()[0] ?? ""
    );
  }
  if (!end) return "";
  const [year, month, day] = end.split("-").map(Number);
  const target = year - years;
  if (target < 1) return "";
  const lastDay = new Date(Date.UTC(target + 400, month, 0)).getUTCDate();
  return `${String(target).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
}
