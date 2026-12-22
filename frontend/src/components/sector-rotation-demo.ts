// Deterministic offline fallback for the Market Watch sector rotation map.
// It mirrors the backend payload shape and is always labelled as synthetic demo data.

export type RotationSector = { key: string; name: string; color: string };
export type RotationBenchmark = { key: string; name: string; symbol?: string };
export type RotationSeries = { key: string; rs: number[]; momentum: number[] };
export type RotationBenchmarkFrame = {
  key: string;
  name: string;
  series: RotationSeries[];
};
export type RotationTimeframe = {
  label: string;
  momentum_window: number;
  dates: string[];
  benchmarks: Record<string, RotationBenchmarkFrame>;
};
export type RotationPayload = {
  kind: "sector_rotation";
  demo: boolean;
  market: string;
  currency: string;
  provider: string;
  provider_source?: string | null;
  source: string;
  fallback: boolean;
  stale: boolean;
  fetched_at: string | null;
  stale_since?: string;
  as_of: string;
  from: string;
  to: string;
  baseline_date: string;
  price_basis: string;
  provider_price_basis?: string | null;
  session_basis: string;
  momentum_window: number;
  weekly_momentum_window: number;
  normalization: string;
  method: string;
  benchmarks: RotationBenchmark[];
  sectors: RotationSector[];
  excluded_placeholder_rows?: number;
  timeframes: { daily: RotationTimeframe; weekly: RotationTimeframe };
};

const SECTORS: [string, string][] = [
  ["NIFTYBANK", "Bank"],
  ["NIFTYFINANCIALSERVICES", "Financial Services"],
  ["NIFTYAUTO", "Auto"],
  ["NIFTYFMCG", "FMCG"],
  ["NIFTYIT", "IT"],
  ["NIFTYPHARMA", "Pharma"],
  ["NIFTYENERGY", "Energy"],
  ["NIFTYMETAL", "Metal"],
  ["NIFTYREALTY", "Realty"],
  ["NIFTYINFRA", "Infrastructure"],
  ["NIFTYPSUBANK", "PSU Bank"],
  ["NIFTYCONSUMERDURABLES", "Consumer Durables"],
];
const BENCHMARKS: [string, string][] = [
  ["NIFTY50", "Nifty 50"],
  ["NIFTY100", "Nifty 100"],
  ["NIFTY500", "Nifty 500"],
];
const PALETTE = [
  "#338ced",
  "#e76624",
  "#00a888",
  "#d28e05",
  "#e24d8b",
  "#0aac23",
  "#9887ef",
  "#eb6263",
  "#5bc8e8",
  "#b5cf4c",
  "#c58fe8",
  "#c2a17f",
];
const DEMO_END = "2026-12-09";

function isoDay(date: Date) {
  return date.toISOString().slice(0, 10);
}
function mondayKey(date: Date) {
  const day = date.getUTCDay() || 7;
  return isoDay(new Date(date.getTime() - (day - 1) * 86400000));
}
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gaussian(random: () => number) {
  let u = 0;
  let v = 0;
  while (u === 0) u = random();
  while (v === 0) v = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
function round4(value: number) {
  return Math.round(value * 10000) / 10000;
}
function weekdaysEnding(end: string, count: number) {
  const days: Date[] = [];
  const cursor = new Date(`${end}T00:00:00Z`);
  while (days.length < count) {
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) days.push(new Date(cursor));
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return days.reverse();
}
function framesFor(
  dates: string[],
  closesBySymbol: Record<string, number[]>,
  symbols: string[],
  benchmark: string,
  window: number,
) {
  const frameDates: string[] = [];
  const series = new Map<string, RotationSeries>(
    symbols.map((key) => [key, { key, rs: [], momentum: [] }]),
  );
  const baseRatio: Record<string, number> = {};
  for (const symbol of symbols)
    baseRatio[symbol] = closesBySymbol[symbol][0] / closesBySymbol[benchmark][0];
  for (let index = window; index < dates.length; index += 1) {
    frameDates.push(dates[index]);
    for (const symbol of symbols) {
      const ratio = closesBySymbol[symbol][index] / closesBySymbol[benchmark][index];
      const prior =
        closesBySymbol[symbol][index - window] /
        closesBySymbol[benchmark][index - window];
      series.get(symbol)!.rs.push(round4((100 * ratio) / baseRatio[symbol]));
      series
        .get(symbol)!
        .momentum.push(round4(100 * (ratio / prior - 1)));
    }
  }
  return { dates: frameDates, series: symbols.map((key) => series.get(key)!) };
}

function buildDemoPayload(momentumWindow: number): RotationPayload {
  const window = Math.min(60, Math.max(5, Math.round(momentumWindow)));
  const weeklyWindow = Math.max(2, Math.round(window / 5));
  const days = weekdaysEnding(DEMO_END, 160);
  const dayStrings = days.map(isoDay);
  const random = seeded(20261222);
  const benchmark: number[] = [];
  let level = 22000;
  for (let index = 0; index < days.length; index += 1) {
    level *= 1 + gaussian(random) * 0.007 + 0.0004;
    benchmark.push(Number(level.toFixed(2)));
  }
  const closes: Record<string, number[]> = {
    NIFTY50: benchmark,
    NIFTY100: benchmark.map((value) => Number((value * 1.08).toFixed(2))),
    NIFTY500: benchmark.map((value) => Number((value * 1.16).toFixed(2))),
  };
  for (const [key] of SECTORS) {
    const phase = random() * 6.28;
    const cycleLength = 30 + random() * 35;
    const drift = -0.0002 + random() * 0.0007;
    let ratio = 1;
    closes[key] = benchmark.map((base, index) => {
      const cycle = 0.0028 * Math.sin(index / cycleLength + phase);
      ratio *= 1 + drift + cycle + gaussian(random) * 0.0035;
      ratio = Math.max(0.4, ratio);
      return Number((base * ratio * 0.42).toFixed(2));
    });
  }

  const symbols = SECTORS.map(([key]) => key);
  const benchmarkKeys = BENCHMARKS.map(([key]) => key);
  const dailyByBenchmark: Record<string, RotationBenchmarkFrame> = {};
  for (const [key, name] of BENCHMARKS) {
    const frames = framesFor(dayStrings, closes, symbols, key, window);
    dailyByBenchmark[key] = { key, name, series: frames.series };
  }
  // Weekly frames use the last aligned session of each ISO week.
  const weekIndexes: number[] = [];
  const seen = new Map<string, number>();
  dayStrings.forEach((day, index) => {
    const week = mondayKey(new Date(`${day}T00:00:00Z`));
    if (seen.has(week)) weekIndexes[seen.get(week)!] = index;
    else {
      seen.set(week, weekIndexes.length);
      weekIndexes.push(index);
    }
  });
  const weekDates = weekIndexes.map((index) => dayStrings[index]);
  const weeklyCloses: Record<string, number[]> = {};
  for (const key of [...symbols, ...benchmarkKeys])
    weeklyCloses[key] = weekIndexes.map((index) => closes[key][index]);
  const weeklyByBenchmark: Record<string, RotationBenchmarkFrame> = {};
  let weeklyDates: string[] = [];
  for (const [key, name] of BENCHMARKS) {
    const frames = framesFor(weekDates, weeklyCloses, symbols, key, weeklyWindow);
    weeklyByBenchmark[key] = { key, name, series: frames.series };
    if (key === "NIFTY50") weeklyDates = frames.dates;
  }
  const dailyDates = dayStrings.slice(window);

  return {
    kind: "sector_rotation",
    demo: true,
    market: "IN",
    currency: "INR",
    provider: "synthetic",
    provider_source: "Synthetic demo series; not market data",
    source: "Synthetic demo series; not market data",
    fallback: false,
    stale: false,
    fetched_at: null,
    as_of: DEMO_END,
    from: dayStrings[0],
    to: DEMO_END,
    baseline_date: dayStrings[0],
    price_basis: "price_index_close",
    provider_price_basis: "synthetic",
    session_basis: "Weekday synthetic sessions",
    momentum_window: window,
    weekly_momentum_window: weeklyWindow,
    normalization:
      "100 = sector to benchmark close ratio at the first aligned session",
    method:
      "Custom aligned relative-strength and momentum calculation; not Relative Rotation Graph (RRG).",
    benchmarks: BENCHMARKS.map(([key, name]) => ({ key, name, symbol: key })),
    sectors: SECTORS.map(([key, name], index) => ({
      key,
      name,
      color: PALETTE[index % PALETTE.length],
    })),
    timeframes: {
      daily: {
        label: "Daily",
        momentum_window: window,
        dates: dailyDates,
        benchmarks: dailyByBenchmark,
      },
      weekly: {
        label: "Weekly",
        momentum_window: weeklyWindow,
        dates: weeklyDates,
        benchmarks: weeklyByBenchmark,
      },
    },
  };
}

export function demoRotationPayload(momentumWindow = 20): RotationPayload {
  return buildDemoPayload(momentumWindow);
}

function finiteArray(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((item) => typeof item === "number" && Number.isFinite(item))
  );
}

// Verify the minimum shape needed for a safe render before trusting API JSON.
export function parseRotationPayload(value: unknown): RotationPayload {
  if (!value || typeof value !== "object") throw new Error("Missing rotation payload");
  const payload = value as RotationPayload;
  if (payload.kind !== "sector_rotation") throw new Error("Unexpected analysis kind");
  if (!Array.isArray(payload.sectors) || !payload.sectors.length)
    throw new Error("Rotation payload has no sectors");
  if (!Array.isArray(payload.benchmarks) || !payload.benchmarks.length)
    throw new Error("Rotation payload has no benchmarks");
  if (typeof payload.source !== "string" || typeof payload.method !== "string")
    throw new Error("Rotation payload is missing provenance");
  for (const timeframe of ["daily", "weekly"] as const) {
    const data = payload.timeframes?.[timeframe];
    if (!data || !Array.isArray(data.dates) || !finiteArray([data.momentum_window]))
      throw new Error(`Rotation ${timeframe} timeframe is incomplete`);
    for (const benchmark of payload.benchmarks) {
      const frame = data.benchmarks?.[benchmark.key];
      if (!frame || !Array.isArray(frame.series)) throw new Error("Missing benchmark frames");
      for (const sector of payload.sectors) {
        const series = frame.series.find((item) => item.key === sector.key);
        if (
          !series ||
          series.rs.length !== data.dates.length ||
          series.momentum.length !== data.dates.length ||
          !finiteArray(series.rs) ||
          !finiteArray(series.momentum)
        )
          throw new Error("Rotation frame lengths are inconsistent");
      }
    }
  }
  return payload;
}
