import { useMemo, useState, type CSSProperties } from "react";
import { Download } from "lucide-react";
import { LineStyle, type SeriesMarker, type Time } from "lightweight-charts";
import TimeSeriesChart, {
  type TimeOverlay,
  type TimePoint,
} from "./TimeSeriesChart";
import type { BenchmarkSource } from "./sma-draft";
import StrategyLab from "./StrategyLab";
import StartDateSurface from "./StartDateSurface";
import { useMoney, type MarketMetadata } from "../market";
import "./sma-report.css";

type RiskMetrics = {
  closed_trades: number;
  win_rate: number | null;
  risk_reward: number | null;
  sharpe: number | null;
  sortino: number | null;
  beta: number | null;
  treynor: number | null;
};
type Comparison = { label: string; total_return: number; equity?: TimePoint[] };
type Price = TimePoint & { fast_sma: number | null; slow_sma: number | null };
type Fill = { date: string; side: string; price: number };
type RoundTrip = {
  entry_date: string;
  exit_date: string;
  entry_price: number;
  exit_price: number;
  shares: number;
  costs: number;
  net_pnl: number;
  net_return: number;
  holding_days: number;
  mae: number;
  mfe: number;
};
type Sensitivity = {
  fast: number[];
  slow: number[];
  cells: {
    fast: number;
    slow: number;
    total_return: number;
    sharpe: number | null;
  }[];
};

export type SmaRun = MarketMetadata & {
  ticker: string;
  fast?: number;
  slow?: number;
  from?: string;
  to?: string;
  source: string;
  parameters?: {
    start: string;
    end: string;
    capital: number;
    fee: number;
    slippage: number;
    benchmark_source: BenchmarkSource;
    benchmark_ticker: string | null;
  };
  result: {
    metrics: {
      total_return: number;
      annualized_return?: number;
      volatility?: number;
      sharpe?: number;
      max_drawdown?: number;
      trades?: number;
      exposure?: number;
    };
    risk_metrics?: RiskMetrics;
    benchmark?: string | null;
    comparisons?: Comparison[];
    equity?: TimePoint[];
    price_series?: Price[];
    trades?: Fill[];
    round_trips?: RoundTrip[];
    sensitivity?: Sensitivity;
  };
};

type Props = {
  run: SmaRun | null;
  onApplyWindows: (fast: number, slow: number) => void;
};
const months = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const modes = {
  equity: "Equity",
  price: "Price & SMA",
  rolling: "Rolling Sharpe",
} as const;
const colors = {
  strategy: "#10b981",
  primary: "#0ea5e9",
  reference: "#d97706",
  loss: "#f43f5e",
};
const blank = "—";
const noPoints: TimePoint[] = [];
const noOverlays: TimeOverlay[] = [];
const qty = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 });
const finite = (value: number | null | undefined): value is number =>
  value != null && Number.isFinite(value);
const percent = (
  value: number | null | undefined,
  digits = 2,
  signed = false,
) =>
  finite(value)
    ? `${signed && value > 0 ? "+" : ""}${(value * 100).toFixed(digits)}%`
    : blank;
const ratio = (value: number | null | undefined) =>
  finite(value) ? value.toFixed(2) : blank;
const percentAxis = (value: number) => percent(value, 1);
const polarity = (value: number | null) =>
  value == null || value === 0 ? "neutral" : value > 0 ? "gain" : "loss";
const latest = (points?: TimePoint[]) => points?.at(-1)?.value;
const windowPair = (run: SmaRun) =>
  run.fast != null && run.slow != null ? `${run.fast}/${run.slow}` : null;
const growth = (start: number, end: number) =>
  start > 0 && Number.isFinite(end / start) ? end / start - 1 : null;
const monthIndex = (date: string) =>
  Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
const monthKey = (year: string, month: number) =>
  `${year}-${String(month + 1).padStart(2, "0")}`;
const mean = (values: number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

function rollingSharpe(points: TimePoint[]) {
  const returns = points
    .slice(1)
    .map((point, index) => growth(points[index].value, point.value) ?? NaN);
  return points.map(({ date }, index) => {
    if (index < 126) return { date, value: null };
    const window = returns.slice(index - 126, index);
    if (window.every((value) => value === window[0]))
      return { date, value: null };
    const average = mean(window);
    const deviation = Math.sqrt(
      window.reduce((sum, value) => sum + (value - average) ** 2, 0) / 125,
    );
    const value = (average / deviation) * Math.sqrt(252);
    return { date, value: finite(value) ? value : null };
  });
}

function monthlyReturns(points: TimePoint[]) {
  if (!points.length) return [];
  const first = monthIndex(points[0].date);
  const lastDate = points.at(-1)!.date;
  const last = monthIndex(lastDate);
  const dayAfter = new Date(Date.parse(lastDate) + 86_400_000).toISOString();
  const partialLast = dayAfter.slice(5, 7) === lastDate.slice(5, 7);
  const closes = new Map(
    points.map((point) => [monthIndex(point.date), point]),
  );
  const years = [...new Set(points.map(({ date }) => date.slice(0, 4)))];
  return years.map((year) => {
    const cells = months.map((_, month) => {
      const index = Number(year) * 12 + month;
      const close = closes.get(index);
      const previous = closes.get(index - 1);
      const partial = index === first || (index === last && partialLast);
      const value =
        close && previous ? growth(previous.value, close.value) : null;
      const state =
        index < first || index > last
          ? "outside"
          : index === first
            ? "partial"
            : value == null
              ? "gap"
              : partial
                ? "partial"
                : "observed";
      const detail =
        state === "outside"
          ? "Outside the observed span"
          : index === first
            ? "First observed month; no prior month close"
            : !close
              ? "No observed close"
              : value == null
                ? "No usable close in the prior calendar month"
                : `${previous!.date} to ${close.date}`;
      return {
        value,
        state,
        partial,
        detail: `${detail}${index === last && partialLast ? "; run ends before calendar month-end" : ""}`,
      };
    });
    const included = cells.flatMap((cell, index) =>
      cell.value == null ? [] : [months[index]],
    );
    const compound = included.length
      ? cells.reduce((product, cell) => product * (1 + (cell.value ?? 0)), 1) -
        1
      : null;
    return { year, months: cells, compound, included };
  });
}

function comparePeriods(run: SmaRun) {
  const equity = run.result.equity;
  const [primary, candidate] = run.result.comparisons ?? [];
  const start = primary?.equity?.[0]?.date;
  const end = primary?.equity?.at(-1)?.date;
  if (!equity?.length || !start || !end || start === end) return null;
  const startEquity = equity.find((point) => point.date === start);
  const endEquity = equity.find((point) => point.date === end);
  const capital = primary.equity?.[0]?.value;
  if (!startEquity || !endEquity || !capital || !(startEquity.value > 0))
    return null;
  const reference =
    candidate?.label !== primary.label &&
    candidate?.equity?.[0]?.date === start &&
    candidate.equity.at(-1)?.date === end &&
    candidate.equity[0].value === capital
      ? candidate
      : undefined;
  const matchesRun = start === equity[0].date && end === equity.at(-1)?.date;
  const strategyReturn = matchesRun
    ? run.result.metrics.total_return
    : growth(startEquity.value, endEquity.value);
  const strategyEnd =
    matchesRun && startEquity.value === capital
      ? endEquity.value
      : strategyReturn == null
        ? null
        : capital * (1 + strategyReturn);
  return {
    primary,
    reference,
    start,
    end,
    capital,
    strategyReturn,
    strategyEnd,
    matchesRun,
    canOverlay: matchesRun && startEquity.value === capital,
  };
}
type Period = ReturnType<typeof comparePeriods>;

const buckets = [
  { max: -0.1, label: "< −10%", detail: "Below −10%", sign: "loss" },
  {
    max: -0.05,
    label: "−10…−5%",
    detail: "−10% inclusive to −5% exclusive",
    sign: "loss",
  },
  {
    max: 0,
    label: "−5…0%",
    detail: "−5% inclusive to 0% exclusive",
    sign: "loss",
  },
  { max: 0, label: "0%", detail: "Exactly 0%", sign: "neutral" },
  {
    max: 0.05,
    label: "0…+5%",
    detail: "Above 0% to +5% exclusive",
    sign: "gain",
  },
  {
    max: 0.12,
    label: "+5…+12%",
    detail: "+5% inclusive to +12% exclusive",
    sign: "gain",
  },
  { max: Infinity, label: "≥ +12%", detail: "+12% or higher", sign: "gain" },
];

function tradeDistribution(trips: RoundTrip[]) {
  const chronological = trips.toSorted((a, b) =>
    a.exit_date.localeCompare(b.exit_date),
  );
  const counts = buckets.map(() => 0);
  let wins = 0,
    losses = 0,
    winStreak = 0,
    lossStreak = 0;
  for (const trip of chronological) {
    const index =
      trip.net_return === 0
        ? 3
        : buckets.findIndex(({ max }) => trip.net_return < max);
    if (index >= 0) counts[index]++;
    wins = trip.net_pnl > 0 ? wins + 1 : 0;
    losses = trip.net_pnl < 0 ? losses + 1 : 0;
    winStreak = Math.max(winStreak, wins);
    lossStreak = Math.max(lossStreak, losses);
  }
  const n = trips.length;
  const returns = trips.map((trip) => trip.net_return);
  const average = mean(returns);
  const deviations = returns.map((value) => value - average);
  const sd = Math.sqrt(mean(deviations.map((value) => value ** 2)));
  const standardized = sd > 0 ? deviations.map((value) => value / sd) : [];
  const skew =
    n >= 3 && standardized.length
      ? (Math.sqrt(n * (n - 1)) / (n - 2)) *
        mean(standardized.map((value) => value ** 3))
      : null;
  const kurtosis =
    n >= 4 && standardized.length
      ? ((n - 1) / ((n - 2) * (n - 3))) *
        ((n + 1) * (mean(standardized.map((value) => value ** 4)) - 3) + 6)
      : null;
  return {
    counts,
    winStreak,
    lossStreak,
    skew,
    kurtosis,
    holding: mean(trips.map((trip) => trip.holding_days)),
  };
}

function Kpis({ run, period }: { run: SmaRun; period: Period }) {
  const { money } = useMoney();
  const { metrics, risk_metrics: risk, equity } = run.result;
  const closed = run.result.round_trips?.length ?? risk?.closed_trades;
  const endingEquity = latest(equity);
  const fullPeriod = period?.matchesRun ? period : null;
  const comparisons = [fullPeriod?.primary, fullPeriod?.reference].flatMap(
    (item) => (item ? [item] : []),
  );
  return (
    <dl className="sma-kpis" id="sma-kpis" aria-label="SMA performance metrics">
      <div className="sma-kpi">
        <dt>Total return</dt>
        <dd>{percent(metrics.total_return, 1)}</dd>
        <dd className="sma-meta">
          {finite(endingEquity)
            ? `${money(endingEquity)} ending equity`
            : "Ending equity unavailable"}
        </dd>
        {comparisons.length > 0 && (
          <dd className="sma-deltas">
            {comparisons.map((item) => {
              const difference = metrics.total_return - item.total_return;
              return (
                <span
                  key={item.label}
                  data-tone={polarity(difference)}
                  title={`Percentage-point difference vs ${item.label}`}
                >
                  {difference > 0 ? "+" : ""}
                  {(difference * 100).toFixed(1)} pp vs{" "}
                  {item.label.replace(/ buy-and-hold$/i, "")}
                </span>
              );
            })}
          </dd>
        )}
      </div>
      <div className="sma-kpi">
        <dt>CAGR</dt>
        <dd>{percent(metrics.annualized_return, 1)}</dd>
        <dd className="sma-meta">Compounded annual growth</dd>
      </div>
      <div className="sma-kpi">
        <dt>Max drawdown</dt>
        <dd data-tone={polarity(metrics.max_drawdown ?? null)}>
          {percent(metrics.max_drawdown, 1)}
        </dd>
        <dd className="sma-meta">Peak to trough</dd>
      </div>
      <div className="sma-kpi">
        <dt>Sharpe ratio</dt>
        <dd>{ratio(risk?.sharpe)}</dd>
        <dd className="sma-meta">Annualized · 0% risk-free</dd>
      </div>
      <div className="sma-kpi">
        <dt>Sortino ratio</dt>
        <dd>{ratio(risk?.sortino)}</dd>
        <dd className="sma-meta">Downside deviation adjusted</dd>
      </div>
      <div className="sma-kpi">
        <dt>Win rate · R:R</dt>
        <dd>
          {percent(risk?.win_rate, 1)}{" "}
          <small>· {ratio(risk?.risk_reward)}</small>
        </dd>
        <dd className="sma-meta">
          {closed != null
            ? `${closed} closed round-trip ${closed === 1 ? "trade" : "trades"}`
            : "Closed round trips"}
        </dd>
      </div>
    </dl>
  );
}

function ChartDeck({ run, period }: { run: SmaRun; period: Period }) {
  const { money, priceMoney } = useMoney();
  const [mode, setMode] = useState<keyof typeof modes>("equity");
  const [show, setShow] = useState({
    strategy: true,
    primary: true,
    reference: true,
    fills: true,
  });
  const [dataOpen, setDataOpen] = useState(false);
  const equity = run.result.equity ?? noPoints;
  const prices = run.result.price_series;
  const capital = run.parameters?.capital ?? equity[0]?.value;
  const comparisonOverlays = useMemo(() => {
    if (!period?.canOverlay) return noOverlays;
    return [period.primary, period.reference].flatMap((item, index) => {
      if (!item?.equity) return [];
      const id = index === 0 ? "primary" : "reference";
      return [
        {
          name: item.label,
          color: colors[id],
          points: item.equity,
          visible: index === 0 ? show.primary : show.reference,
          lineStyle: index === 0 ? LineStyle.Dashed : LineStyle.Dotted,
        },
      ];
    });
  }, [period, show.primary, show.reference]);
  const priceOverlays = useMemo(
    () =>
      prices
        ? [
            {
              name: `${run.fast == null ? "Fast" : `${run.fast}d`} SMA`,
              color: colors.primary,
              lineStyle: LineStyle.Dashed,
              points: prices.flatMap(({ date, fast_sma }) =>
                finite(fast_sma) ? [{ date, value: fast_sma }] : [],
              ),
            },
            {
              name: `${run.slow == null ? "Slow" : `${run.slow}d`} SMA`,
              color: colors.reference,
              lineStyle: LineStyle.Dotted,
              points: prices.flatMap(({ date, slow_sma }) =>
                finite(slow_sma) ? [{ date, value: slow_sma }] : [],
              ),
            },
          ]
        : noOverlays,
    [prices, run],
  );
  const rolling = useMemo(
    () => (mode === "rolling" ? rollingSharpe(equity) : []),
    [equity, mode],
  );
  const availableRolling = useMemo(
    () =>
      rolling.flatMap(({ date, value }) =>
        value == null ? [] : [{ date, value }],
      ),
    [rolling],
  );
  const markers = useMemo(() => {
    if (
      !show.fills ||
      mode === "rolling" ||
      (mode === "equity" && !show.strategy)
    )
      return undefined;
    const dates = new Set(
      (mode === "equity" ? equity : prices)?.map((point) => point.date),
    );
    return run.result.trades?.flatMap(({ date, side }): SeriesMarker<Time>[] =>
      dates.has(date) && (side === "BUY" || side === "SELL")
        ? [
            {
              time: date,
              position: side === "BUY" ? "belowBar" : "aboveBar",
              shape: side === "BUY" ? "arrowUp" : "arrowDown",
              color: side === "BUY" ? colors.strategy : colors.loss,
            },
          ]
        : [],
    );
  }, [run, mode, show.fills, show.strategy, equity, prices]);
  const drawdown = useMemo(() => {
    if (mode !== "equity") return undefined;
    let peak = capital ?? 0;
    return equity.map(({ date, value }) => {
      peak = Math.max(peak, value);
      return { date, value: peak > 0 ? value / peak - 1 : 0 };
    });
  }, [capital, equity, mode]);
  const series =
    mode === "equity"
      ? equity
      : mode === "price"
        ? (prices ?? noPoints)
        : availableRolling;
  const overlays =
    mode === "equity"
      ? comparisonOverlays
      : mode === "price"
        ? priceOverlays
        : noOverlays;
  const formatter =
    mode === "rolling" ? ratio : mode === "price" ? priceMoney : money;
  const title =
    mode === "equity"
      ? "Strategy equity"
      : mode === "price"
        ? `${run.ticker} close`
        : "Rolling 126-return Sharpe";
  const missingDates = useMemo(() => {
    const firstDate = availableRolling[0]?.date;
    return firstDate
      ? rolling.flatMap(({ date, value }) =>
          value == null && date > firstDate ? [date] : [],
        )
      : [];
  }, [availableRolling, rolling]);
  // shortcut: use points for internal gaps until the chart library can break its line there.
  const onlyPoints =
    availableRolling.length === 1 ||
    missingDates.some((date) => date < availableRolling.at(-1)!.date);
  const levels = useMemo(
    () =>
      mode === "equity" && finite(capital)
        ? [
            {
              price: capital,
              title: run.parameters ? "Starting capital" : "First equity",
            },
          ]
        : mode === "rolling"
          ? [{ price: 0, title: "0" }]
          : [],
    [capital, mode, run],
  );
  const chartOptions = useMemo(
    () => ({
      primaryVisible: mode !== "equity" || show.strategy,
      drawdown,
      markers,
      onlyPoints,
      missingDates,
    }),
    [mode, show.strategy, drawdown, markers, onlyPoints, missingDates],
  );
  const toggle = (
    key: keyof typeof show,
    label: string,
    enabled: boolean,
    end?: number,
    color?: string,
    endpointsDiffer = false,
  ) => (
    <button
      type="button"
      data-series-toggle={key}
      aria-label={label}
      aria-pressed={enabled && show[key]}
      disabled={!enabled}
      title={
        endpointsDiffer
          ? "Only available for the shared period below, not the full run span"
          : !enabled
            ? `${label} unavailable`
            : undefined
      }
      onClick={() =>
        setShow((current) => ({ ...current, [key]: !current[key] }))
      }
    >
      {color && (
        <i
          className="sma-line-key"
          data-line={key}
          style={{ color }}
          aria-hidden="true"
        />
      )}
      {label}
      {finite(end) ? <span> ({money(end)})</span> : null}
    </button>
  );
  const noFill = !run.result.trades?.length;
  const observed =
    run.from && run.to
      ? `${run.from} to ${run.to}`
      : "Observed dates not recorded";
  return (
    <section
      className="sma-panel sma-chart-panel"
      id="sma-chart"
      aria-label="SMA chart"
    >
      <div className="sma-panel-top">
        <div className="sma-segments" role="group" aria-label="Chart mode">
          {(Object.keys(modes) as (keyof typeof modes)[]).map((key) => (
            <button
              key={key}
              type="button"
              data-chart-mode={key}
              aria-pressed={mode === key}
              onClick={() => setMode(key)}
            >
              {modes[key]}
            </button>
          ))}
        </div>
        <div
          className="sma-chart-legend"
          role="group"
          aria-label="Chart series"
        >
          {mode === "equity" ? (
            <>
              {toggle(
                "strategy",
                "Strategy",
                !!equity.length,
                latest(equity),
                colors.strategy,
              )}
              {toggle(
                "primary",
                `${run.ticker} B&H`,
                !!period?.canOverlay,
                period?.canOverlay ? latest(period.primary.equity) : undefined,
                colors.primary,
                !!period && !period.canOverlay,
              )}
              {toggle(
                "reference",
                period?.reference?.label.replace(/ buy-and-hold$/i, "") ??
                  "Reference",
                !!period?.canOverlay && !!period.reference,
                period?.canOverlay
                  ? latest(period.reference?.equity)
                  : undefined,
                colors.reference,
                !!period?.reference && !period.canOverlay,
              )}
            </>
          ) : (
            <>
              <span>
                <i
                  className="sma-line-key"
                  style={{
                    color:
                      mode === "rolling" ? colors.primary : colors.strategy,
                  }}
                  aria-hidden="true"
                />
                {mode === "rolling" ? "126 close-to-close returns" : title}
              </span>
              {overlays.map((item, index) => (
                <span key={item.name}>
                  <i
                    className="sma-line-key"
                    data-line={index === 0 ? "primary" : "reference"}
                    style={{ color: item.color }}
                    aria-hidden="true"
                  />
                  {item.name}
                </span>
              ))}
            </>
          )}
          {mode !== "rolling" &&
            toggle(
              "fills",
              "Fills",
              !noFill && (mode === "price" || show.strategy),
            )}
        </div>
      </div>
      {series.length ? (
        <>
          <TimeSeriesChart
            key={mode}
            title={title}
            primary={series}
            kind={mode === "equity" ? "area" : "line"}
            overlays={overlays}
            levels={levels}
            formatter={formatter}
            color={mode === "rolling" ? colors.primary : colors.strategy}
            height={mode === "equity" ? 394 : 330}
            sma={chartOptions}
          />
          {mode === "equity" &&
            !show.strategy &&
            !overlays.some((item) => item.visible) && (
              <p className="sma-meta">
                No equity series selected. Drawdown is still shown.
              </p>
            )}
          <div className="sma-chart-foot">
            <p>
              {mode === "price"
                ? "SMAs use the prior completed windows."
                : mode === "rolling"
                  ? "Sample standard deviation · 252 sessions/year · 0% risk-free. Undefined windows are not plotted."
                  : `${observed}${finite(capital) ? ` · ${run.parameters ? "Started at" : "First equity"} ${money(capital)}` : ""}`}
              {mode === "equity" && period && !period.canOverlay && (
                <>
                  {" "}
                  ·{" "}
                  <a href="#sma-attribution-heading">
                    See the shared-period comparison
                  </a>
                </>
              )}
            </p>
            <details
              className="sma-chart-data"
              onToggle={(event) => setDataOpen(event.currentTarget.open)}
            >
              <summary>Chart data</summary>
              {dataOpen && (
                <ChartData
                  title={title}
                  points={mode === "rolling" ? rolling : series}
                  overlays={overlays}
                  drawdown={drawdown}
                  formatter={formatter}
                  primaryVisible={chartOptions.primaryVisible}
                  fills={markers?.length ? run.result.trades : undefined}
                />
              )}
            </details>
          </div>
        </>
      ) : (
        <div className="sma-empty sma-chart-empty">
          {mode === "rolling"
            ? "Rolling Sharpe is unavailable. It needs 126 close-to-close returns and nonzero volatility."
            : "No recorded values for this chart."}
        </div>
      )}
    </section>
  );
}

function ChartData({
  title,
  points,
  overlays,
  drawdown,
  formatter,
  primaryVisible,
  fills,
}: {
  title: string;
  points: { date: string; value: number | null }[];
  overlays: TimeOverlay[];
  drawdown?: TimePoint[];
  formatter: (value: number) => string;
  primaryVisible: boolean;
  fills?: Fill[];
}) {
  const { priceMoney } = useMoney();
  const columns = overlays
    .filter((item) => item.visible !== false)
    .map((item) => ({
      name: item.name,
      values: new Map(item.points.map(({ date, value }) => [date, value])),
      format: formatter,
    }));
  if (primaryVisible)
    columns.unshift({
      name: title,
      values: new Map(
        points.flatMap(({ date, value }) =>
          value == null ? [] : [[date, value]],
        ),
      ),
      format: formatter,
    });
  const fillsByDate = new Map(fills?.map((fill) => [fill.date, fill]));
  if (drawdown)
    columns.push({
      name: "Drawdown",
      values: new Map(drawdown.map(({ date, value }) => [date, value])),
      format: percentAxis,
    });
  return (
    <div
      className="sma-table-scroll sma-chart-data-scroll"
      tabIndex={0}
      role="region"
      aria-label="Scrollable chart data"
    >
      <table className="sma-table">
        <caption className="sr-only">{title} data</caption>
        <thead>
          <tr>
            <th scope="col">Date</th>
            {columns.map((column) => (
              <th scope="col" key={column.name}>
                {column.name}
              </th>
            ))}
            {fills && <th scope="col">Fills</th>}
          </tr>
        </thead>
        <tbody>
          {points.map(({ date }) => (
            <tr key={date}>
              <th scope="row">{date}</th>
              {columns.map((column) => {
                const value = column.values.get(date);
                return (
                  <td key={column.name}>
                    {finite(value) ? column.format(value) : blank}
                  </td>
                );
              })}
              {fills && (
                <td>
                  {fillsByDate.has(date)
                    ? `${fillsByDate.get(date)!.side} ${priceMoney(fillsByDate.get(date)!.price)}`
                    : blank}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Attribution({ run, period }: { run: SmaRun; period: Period }) {
  const { money } = useMoney();
  const risk = run.result.risk_metrics;
  const pair = windowPair(run);
  const referenceLabel =
    run.parameters?.benchmark_source === "csv"
      ? run.result.benchmark
      : undefined;
  const bars = period
    ? [
        {
          label: period.primary.label,
          value: period.primary.total_return,
          end: latest(period.primary.equity),
          color: colors.primary,
        },
        {
          label: pair ? `SMA (${pair}) Strategy` : "SMA Strategy",
          value: period.strategyReturn,
          end: period.strategyEnd,
          color: colors.strategy,
        },
        ...(period.reference
          ? [
              {
                label: referenceLabel ?? period.reference.label,
                value: period.reference.total_return,
                end: latest(period.reference.equity),
                color: colors.reference,
              },
            ]
          : []),
      ]
    : [];
  const limit = Math.max(0, ...bars.map((bar) => Math.abs(bar.value ?? 0)));
  const recordedBenchmark =
    run.parameters?.benchmark_source &&
    (period?.reference || run.parameters.benchmark_source === "primary");
  const benchmarkName = recordedBenchmark
    ? (run.result.benchmark ?? run.parameters?.benchmark_ticker)
    : null;
  const statistics = [
    ["Jensen’s alpha", blank],
    [
      benchmarkName ? `Market beta (${benchmarkName})` : "Market beta",
      recordedBenchmark ? ratio(risk?.beta) : blank,
    ],
    ["Treynor ratio", recordedBenchmark ? ratio(risk?.treynor) : blank],
    ["Information ratio", blank],
    ["Up / down capture", blank],
    ["Time in market", percent(run.result.metrics.exposure, 1)],
  ];
  return (
    <article aria-labelledby="sma-attribution-heading">
      <h3 id="sma-attribution-heading">Benchmark attribution</h3>
      <p className="sma-meta">
        {period
          ? `Shared closes: ${period.start} to ${period.end} · rebased to ${money(period.capital)}`
          : "Strategy and buy-and-hold on the same dates"}
      </p>
      {bars.length ? (
        <ul className="sma-attribution-bars">
          {bars.map((item) => (
            <li key={item.label}>
              <div>
                <span>{item.label}</span>
                <strong>
                  {percent(item.value, 1, true)}{" "}
                  {finite(item.end) && <small>({money(item.end)})</small>}
                </strong>
              </div>
              <div className="sma-attribution-track" aria-hidden="true">
                <i
                  data-negative={(item.value ?? 0) < 0}
                  style={{
                    background: item.color,
                    width: `${limit ? (Math.abs(item.value ?? 0) / limit) * 50 : 0}%`,
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="sma-empty">
          No comparable performance for shared dates was recorded.
        </div>
      )}
      <dl className="sma-mini-grid">
        {statistics.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd title={value === blank ? "Unavailable" : undefined}>{value}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

function Distribution({ run }: { run: SmaRun }) {
  const trips = run.result.round_trips;
  const stats = useMemo(
    () => (trips?.length ? tradeDistribution(trips) : null),
    [trips],
  );
  const maximum = stats ? Math.max(...stats.counts) : 1;
  return (
    <article aria-labelledby="sma-distribution-heading">
      <h3 id="sma-distribution-heading">Trade return distribution</h3>
      <p className="sma-meta">
        Closed round-trip returns, net of execution costs
      </p>
      {stats ? (
        <ol
          className="sma-histogram"
          aria-label="Closed trade return distribution"
        >
          {buckets.map((bucket, index) => (
            <li
              key={bucket.label}
              aria-label={`${bucket.detail}: ${stats.counts[index]} trades`}
              title={`${bucket.detail}: ${stats.counts[index]} trades`}
            >
              <div className="sma-histogram-column">
                <strong>{stats.counts[index]}</strong>
                <i
                  data-tone={bucket.sign}
                  style={{
                    height: `${(stats.counts[index] / maximum) * 64}px`,
                  }}
                />
              </div>
              <span>{bucket.label}</span>
            </li>
          ))}
        </ol>
      ) : (
        <div className="sma-empty sma-histogram-empty">
          {!trips
            ? "Round trips were not recorded for this saved run."
            : "No closed round trips in this run."}
        </div>
      )}
      <dl className="sma-mini-grid">
        <div>
          <dt>Skew</dt>
          <dd>{ratio(stats?.skew)}</dd>
        </div>
        <div>
          <dt>Average holding</dt>
          <dd>
            {stats
              ? `${Number(stats.holding.toFixed(1))} ${stats.holding === 1 ? "day" : "days"}`
              : blank}
          </dd>
        </div>
        <div>
          <dt>Excess kurtosis</dt>
          <dd>{ratio(stats?.kurtosis)}</dd>
        </div>
        <div>
          <dt>Max win streak</dt>
          <dd data-tone="gain">
            {stats ? `${stats.winStreak} trades` : blank}
          </dd>
        </div>
        <div>
          <dt>Max loss streak</dt>
          <dd data-tone="loss">
            {stats ? `${stats.lossStreak} trades` : blank}
          </dd>
        </div>
      </dl>
    </article>
  );
}

function dataTint(
  value: number | null,
  threshold = 0.08,
): CSSProperties | undefined {
  return value
    ? ({
        "--sma-intensity":
          Math.min(26, 10 + (16 * Math.abs(value)) / threshold) + "%",
      } as CSSProperties)
    : undefined;
}

function Seasonality({ run }: { run: SmaRun }) {
  const data = useMemo(
    () => monthlyReturns(run.result.equity ?? noPoints),
    [run],
  );
  const pair = windowPair(run);
  return (
    <details className="sma-section" id="sma-seasonality">
      <summary>
        <h2 id="sma-seasonality-heading">Monthly returns</h2>
      </summary>
      <div className="sma-section-body">
        <div className="sma-panel-top">
          <p className="sma-meta">
            {run.ticker}
            {pair ? ` · ${pair} SMA` : ""} · change between adjacent months’
            last observed equity closes
          </p>
          <div className="sma-heat-legend">
            <span data-tone="loss">Loss</span>
            <span data-tone="neutral">0.0%</span>
            <span data-tone="gain">Gain</span>
          </div>
        </div>
        <div
          className="sma-table-scroll"
          role="region"
          aria-label="Scrollable monthly returns"
          tabIndex={0}
        >
          <table className="sma-table sma-matrix">
            <caption className="sr-only">
              Monthly strategy returns by year
            </caption>
            <thead>
              <tr>
                <th scope="col">Year</th>
                {months.map((month) => (
                  <th scope="col" key={month}>
                    {month}
                  </th>
                ))}
                <th scope="col">Compounded</th>
              </tr>
            </thead>
            <tbody>
              {data.length ? (
                data.map((row) => (
                  <tr key={row.year}>
                    <th scope="row">{row.year}</th>
                    {row.months.map((cell, index) => (
                      <td
                        key={index}
                        data-month={monthKey(row.year, index)}
                        data-state={cell.state}
                        title={cell.detail}
                      >
                        <span
                          className="sma-heat-cell"
                          data-tone={polarity(cell.value)}
                          style={dataTint(cell.value)}
                        >
                          {cell.state === "gap"
                            ? "Gap"
                            : percent(cell.value, 1, true)}
                          {cell.partial ? "*" : ""}
                          <span className="sr-only">
                            {" "}
                            {cell.value == null
                              ? `Unavailable: ${cell.detail}`
                              : cell.detail}
                          </span>
                        </span>
                      </td>
                    ))}
                    <td>
                      <span
                        className="sma-heat-cell"
                        data-tone={polarity(row.compound)}
                        style={dataTint(row.compound, 0.25)}
                        title={
                          row.included.length
                            ? `Compounded months: ${row.included.join(", ")}`
                            : "No usable month returns"
                        }
                      >
                        {percent(row.compound, 1, true)}{" "}
                        <small>{row.included.length}/12 mo.</small>
                        {row.included.length > 0 && (
                          <span className="sr-only">
                            {" "}
                            ({row.included.join(", ")})
                          </span>
                        )}
                      </span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={14} className="sma-empty">
                    No recorded equity values to calculate monthly returns.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {data.length > 0 && (
          <p className="sma-meta sma-table-note">
            Gap: no usable adjacent month return · — outside coverage or
            unavailable · * partial edge coverage · Compounded uses only the
            months shown with returns, not the full year.
          </p>
        )}
      </div>
    </details>
  );
}

function SensitivityGrid({ run, onApplyWindows }: Props & { run: SmaRun }) {
  const grid = run.result.sensitivity;
  const cells = new Map(
    grid?.cells.map((cell) => [`${cell.fast}/${cell.slow}`, cell]),
  );
  return (
    <details className="sma-section" id="sma-grid">
      <summary>
        <h2 id="sma-grid-heading">Parameter sensitivity</h2>
      </summary>
      <div className="sma-section-body">
        <div className="sma-panel-top">
          <p className="sma-meta">
            In-sample Sharpe and total return. Applying a cell changes the draft
            only.
          </p>
          <p className="sma-meta">
            Run pair: {windowPair(run) ?? "not recorded"}
          </p>
        </div>
        {grid?.cells.length ? (
          <div
            className="sma-table-scroll"
            role="region"
            aria-label="Scrollable sensitivity grid"
            tabIndex={0}
          >
            <table className="sma-table sma-matrix sma-sensitivity">
              <caption className="sr-only">
                Sensitivity by fast and slow window
              </caption>
              <thead>
                <tr>
                  <th scope="col">Fast / Slow</th>
                  {grid.slow.map((slow) => (
                    <th scope="col" key={slow}>
                      {slow}d
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {grid.fast.map((fast) => (
                  <tr key={fast}>
                    <th scope="row">{fast}d</th>
                    {grid.slow.map((slow) => {
                      const cell = cells.get(`${fast}/${slow}`);
                      return (
                        <td key={slow}>
                          <button
                            type="button"
                            className="sma-heat-cell"
                            data-tone={polarity(cell?.total_return ?? null)}
                            style={dataTint(cell?.total_return ?? null, 0.25)}
                            data-current={
                              run.fast === fast && run.slow === slow
                            }
                            disabled={!cell}
                            aria-label={
                              cell
                                ? `Apply ${fast}/${slow} windows`
                                : `${fast}/${slow} unavailable`
                            }
                            aria-description={
                              cell
                                ? `Sharpe ${cell.sharpe == null ? "unavailable" : ratio(cell.sharpe)}, return ${percent(cell.total_return, 2, true)}`
                                : undefined
                            }
                            onClick={() => onApplyWindows(fast, slow)}
                          >
                            <strong>{cell ? ratio(cell.sharpe) : blank}</strong>
                            {cell && (
                              <small>
                                {percent(cell.total_return, 1, true)}
                              </small>
                            )}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="sma-empty">
            No grid was recorded. Enable “Include sensitivity grid” before
            running a supported window.
          </div>
        )}
      </div>
    </details>
  );
}

type TripRow = { id: number; trip: RoundTrip };
type FillRow = { id: number; fill: Fill };
type LedgerRow = TripRow | FillRow;
const tripHeaders = [
  "Trade #",
  "Entry Date",
  "Exit Date",
  "Side",
  "Entry",
  "Exit",
  "Shares",
  "Net P&L",
  "Return",
  "Hold",
  "MAE / MFE",
];
const fillHeaders = ["Fill #", "Date", "Side", "Price"];
const csvValue = (value: string | number) =>
  typeof value === "number"
    ? String(value)
    : /^[a-zA-Z0-9_]+(?:-[a-zA-Z0-9_]+)*$/.test(value)
      ? value
      : `"${(/^[=+\-@\s]/.test(value) ? "'" + value : value).replaceAll('"', '""')}"`;

function ledgerCsv(rows: LedgerRow[], closed: boolean) {
  const headers = closed
    ? "trade_id,entry_date,exit_date,side,entry_price,exit_price,shares,costs,net_pnl,net_return,holding_days,mae,mfe"
    : "fill_id,date,side,price";
  return (
    [
      headers,
      ...rows.map((row) => {
        if ("fill" in row)
          return [row.id, row.fill.date, row.fill.side, row.fill.price]
            .map(csvValue)
            .join(",");
        const { trip } = row;
        return [
          row.id,
          trip.entry_date,
          trip.exit_date,
          "LONG",
          trip.entry_price,
          trip.exit_price,
          trip.shares,
          trip.costs,
          trip.net_pnl,
          trip.net_return,
          trip.holding_days,
          trip.mae,
          trip.mfe,
        ]
          .map(csvValue)
          .join(",");
      }),
    ].join("\r\n") + "\r\n"
  );
}

function TradeLedger({ run }: { run: SmaRun }) {
  const { money, priceMoney, signedMoney } = useMoney();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"All" | "Winners" | "Losers">("All");
  const [sort, setSort] = useState<"date_desc" | "pnl_desc" | "ret_desc">(
    "date_desc",
  );
  const trips = run.result.round_trips;
  const fills = run.result.trades;
  const missing = trips == null && fills == null;
  const closed = trips != null;
  const rows = useMemo(() => {
    const needle = query.trim();
    const matches = (id: number, ...dates: string[]) =>
      needle.startsWith("#")
        ? `#${id}` === needle
        : `${id}`.includes(needle) ||
          dates.some((date) => date.includes(needle));
    if (!trips)
      return (
        fills
          ?.map((fill, index) => ({ id: index + 1, fill }))
          .filter(({ id, fill }) => matches(id, fill.date))
          .sort((a, b) => b.fill.date.localeCompare(a.fill.date)) ?? []
      );
    return trips
      .map((trip, index) => ({ id: index + 1, trip }))
      .filter(
        ({ id, trip }) =>
          matches(id, trip.entry_date, trip.exit_date) &&
          (filter === "All" ||
            (filter === "Winners" ? trip.net_pnl > 0 : trip.net_pnl < 0)),
      )
      .sort(
        (a, b) =>
          (sort === "pnl_desc"
            ? b.trip.net_pnl - a.trip.net_pnl
            : sort === "ret_desc"
              ? b.trip.net_return - a.trip.net_return
              : 0) || b.trip.exit_date.localeCompare(a.trip.exit_date),
      );
  }, [trips, fills, query, filter, sort]);
  function download() {
    const url = URL.createObjectURL(
      new Blob([ledgerCsv(rows, closed)], { type: "text/csv;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = closed ? "sma-trades.csv" : "sma-fills.csv";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const headers = closed ? tripHeaders : fillHeaders;
  const currentSort = !closed
    ? "Date"
    : sort === "pnl_desc"
      ? "Net P&L"
      : sort === "ret_desc"
        ? "Return"
        : "Exit Date";
  return (
    <details className="sma-section" id="sma-ledger">
      <summary>
        <h2 id="sma-ledger-heading">Trade ledger</h2>
      </summary>
      <div className="sma-section-body">
        <div className="sma-panel-top">
          <p className="sma-meta">
            {missing
              ? "Execution details are unavailable for this saved run."
              : closed
                ? `Fills execute at the next observed close. MAE / MFE use closes only.${run.parameters ? ` Slippage: ${run.parameters.slippage} bps per side.` : ""}`
                : "Legacy fills only. Round-trip P&L and close-only excursions were not recorded."}
          </p>
          <div className="sma-ledger-tools">
            <input
              type="search"
              id="trade-search-input"
              aria-label="Filter trades by date or ID"
              placeholder="Filter date or #…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <div
              className="sma-segments"
              role="group"
              aria-label="Trade outcome"
            >
              {(["All", "Winners", "Losers"] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={(closed ? filter : "All") === item}
                  disabled={!closed && item !== "All"}
                  onClick={() => setFilter(item)}
                >
                  {item}
                </button>
              ))}
            </div>
            <select
              id="trade-sort-select"
              aria-label="Sort trades"
              value={closed ? sort : "date_desc"}
              disabled={!closed}
              onChange={(event) => setSort(event.target.value as typeof sort)}
            >
              <option value="date_desc">Sort: Latest</option>
              <option value="pnl_desc">Sort: Highest P&amp;L</option>
              <option value="ret_desc">Sort: Return %</option>
            </select>
            <button
              className="sma-export"
              id="export-trades-btn"
              type="button"
              onClick={download}
              disabled={!rows.length}
            >
              <Download size={13} aria-hidden="true" /> Export CSV
            </button>
          </div>
        </div>
        <div
          className="sma-table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Scrollable execution ledger"
        >
          <table
            className="sma-table sma-ledger"
            data-ledger-view={closed ? "round-trips" : "fills"}
          >
            <caption className="sr-only">
              {closed ? "Closed round trips" : "Legacy fills"}
            </caption>
            <thead>
              <tr>
                {headers.map((header, index) => (
                  <th
                    key={header}
                    scope="col"
                    data-numeric={index >= (closed ? 4 : 3)}
                    aria-sort={
                      header === currentSort ? "descending" : undefined
                    }
                  >
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.length ? (
                rows.map((row) =>
                  "trip" in row ? (
                    <tr key={row.id} data-trade-id={row.id}>
                      <th scope="row">#{row.id}</th>
                      <td>{row.trip.entry_date}</td>
                      <td>{row.trip.exit_date}</td>
                      <td>
                        <span className="sma-side" data-tone="gain">
                          LONG
                        </span>
                      </td>
                      <td>{priceMoney(row.trip.entry_price)}</td>
                      <td>{priceMoney(row.trip.exit_price)}</td>
                      <td>{qty.format(row.trip.shares)}</td>
                      <td
                        data-tone={polarity(row.trip.net_pnl)}
                        title={`${money(row.trip.costs)} combined costs`}
                      >
                        {signedMoney(row.trip.net_pnl)}
                      </td>
                      <td data-tone={polarity(row.trip.net_return)}>
                        {percent(row.trip.net_return, 2, true)}
                      </td>
                      <td>{row.trip.holding_days}d</td>
                      <td>
                        <span data-tone={polarity(row.trip.mae)}>
                          {percent(row.trip.mae)}
                        </span>{" "}
                        /{" "}
                        <span data-tone={polarity(row.trip.mfe)}>
                          {percent(row.trip.mfe, 2, true)}
                        </span>
                      </td>
                    </tr>
                  ) : (
                    <tr key={row.id} data-fill-id={row.id}>
                      <th scope="row">#{row.id}</th>
                      <td>{row.fill.date}</td>
                      <td>
                        <span
                          className="sma-side"
                          data-tone={
                            row.fill.side === "BUY"
                              ? "gain"
                              : row.fill.side === "SELL"
                                ? "loss"
                                : "neutral"
                          }
                        >
                          {row.fill.side}
                        </span>
                      </td>
                      <td>{priceMoney(row.fill.price)}</td>
                    </tr>
                  ),
                )
              ) : (
                <tr>
                  <td colSpan={headers.length} className="sma-empty">
                    {missing
                      ? "Fills were not recorded for this saved run."
                      : trips?.length || (!trips && fills?.length)
                        ? "No rows match these filters."
                        : closed
                          ? "No closed round trips in this run."
                          : "No fills were recorded."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {!missing && (
          <p className="sma-meta sma-table-note" role="status">
            {rows.length} of{" "}
            {closed ? (trips?.length ?? 0) : (fills?.length ?? 0)}{" "}
            {closed ? "closed trades" : "fills"} · {currentSort} descending
          </p>
        )}
      </div>
    </details>
  );
}

export default function SmaReport({ run, onApplyWindows }: Props) {
  const period = useMemo(() => (run ? comparePeriods(run) : null), [run]);
  if (!run)
    return (
      <div className="sma-report">
        <StartDateSurface run={null} />
        <div className="sma-panel sma-report-empty">
          <h2>No SMA results yet</h2>
          <p className="sma-meta">
            Run an SMA backtest to see strategy performance and trades, or open
            a saved run from History.
          </p>
        </div>
      </div>
    );
  return (
    <div className="sma-report">
      <Kpis run={run} period={period} />
      <ChartDeck run={run} period={period} />
      <StartDateSurface
        key={JSON.stringify([
          run.ticker,
          run.market,
          run.currency,
          run.source,
          run.provider,
          run.price_basis,
          run.parameters,
          run.fast,
          run.slow,
          run.result.price_series,
        ])}
        run={run}
      />
      <StrategyLab
        key={JSON.stringify([
          run.ticker,
          run.source,
          run.parameters,
          run.result.price_series?.map((p) => [p.date, p.value]),
        ])}
        run={run}
      />
      <div className="sma-details">
        <details className="sma-section" id="sma-tear-sheet">
          <summary>
            <h2>Benchmark and trade statistics</h2>
          </summary>
          <div className="sma-section-body sma-tear-sheet">
            <Attribution run={run} period={period} />
            <Distribution run={run} />
          </div>
        </details>
        <Seasonality run={run} />
        <SensitivityGrid run={run} onApplyWindows={onApplyWindows} />
        <TradeLedger run={run} />
      </div>
    </div>
  );
}
