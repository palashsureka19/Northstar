import { useMoney } from "../market";
import { useState, type ReactNode } from "react";
import MonteCarloChart from "./MonteCarloChart";
import TimeSeriesChart, { type TimePoint } from "./TimeSeriesChart";
import "./research-panels.css";

type Props = {
  kind: "markov" | "monte_carlo" | "graham";
  data: Record<string, unknown>;
  symbols: string[];
  inputs: Record<string, FormDataEntryValue>;
};

type Values = Props["data"];
type State = "low" | "high";
type RegimePoint = TimePoint & { regime: State };
type FanPoint = { day: number; p5: number; p50: number; p95: number };

const states = ["low", "high"] as const;
const stateLabels = { low: "Low Volatility", high: "High Volatility" };
const numeric = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const unavailable = "Unavailable";
const count = (value: unknown) =>
  numeric(value) ? value.toLocaleString("en-US") : unavailable;
const percent = (value: unknown) =>
  numeric(value) ? `${(value * 100).toFixed(2)}%` : unavailable;
const pointsLabel = (value: number) =>
  `${value.toLocaleString("en-US", { maximumFractionDigits: 4 })}%`;

function stateKey(value: unknown): State | undefined {
  const label = typeof value === "string" ? value.toLowerCase() : "";
  if (label === "low" || label === "low volatility") return "low";
  if (label === "high" || label === "high volatility") return "high";
}

function Metric({
  label,
  value,
  note,
  emphasis = false,
}: {
  label: string;
  value: ReactNode;
  note: string;
  emphasis?: boolean;
}) {
  return (
    <div className={`research-metric${emphasis ? " research-emphasis" : ""}`}>
      <dt>{label}</dt>
      <dd className="research-value">{value}</dd>
      <dd className="research-note">{note}</dd>
    </div>
  );
}

function TableRegion({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div
      className="research-table-scroll"
      role="region"
      aria-label={`${label} (scrollable)`}
      tabIndex={0}
    >
      <table aria-label={label}>{children}</table>
    </div>
  );
}

function RegimeChart({
  series,
  threshold,
  symbol,
}: {
  series: RegimePoint[];
  threshold: unknown;
  symbol: string;
}) {
  const [showData, setShowData] = useState(false);
  return (
    <div className="research-chart">
      <TimeSeriesChart
        title={`${symbol ? `${symbol} / ` : ""}20-Day Realized Volatility`}
        primary={series}
        kind="line"
        formatter={percent}
        rangeControls={false}
        showDelta={false}
        height={254}
        color="#10b981"
        subtitle="Annualized volatility · above the median threshold is high volatility"
        levels={
          numeric(threshold)
            ? [{ price: threshold, title: "Median", color: "#f59e0b" }]
            : []
        }
      />
      <details
        className="research-chart-data"
        onToggle={(event) => setShowData(event.currentTarget.open)}
      >
        <summary>Realized volatility data</summary>
        {showData && (
          <TableRegion label="Realized volatility data">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">20-Day Realized Vol</th>
                <th scope="col">Regime</th>
              </tr>
            </thead>
            <tbody>
              {series.map((point) => (
                <tr key={point.date}>
                  <th scope="row">{point.date}</th>
                  <td>{percent(point.value)}</td>
                  <td>{stateLabels[point.regime] ?? unavailable}</td>
                </tr>
              ))}
            </tbody>
          </TableRegion>
        )}
      </details>
    </div>
  );
}

function MarkovPanel({ data, symbol }: { data: Values; symbol: string }) {
  const series = Array.isArray(data.regime_series)
    ? (data.regime_series as RegimePoint[])
    : [];
  const matrix = Array.isArray(data.transition_matrix)
    ? (data.transition_matrix as number[][])
    : [];
  const days = data.state_days as Partial<Record<State, number>> | undefined;
  const returnedOrder = Array.isArray(data.state_order)
    ? data.state_order.map(stateKey)
    : [];
  const [first, second] = returnedOrder;
  const order = first && second && first !== second ? [first, second] : states;
  const current = stateKey(data.current_regime);
  const outgoing = { low: 0, high: 0 };
  for (let index = 1; index < series.length; index++) {
    const prior = stateKey(series[index - 1].regime);
    if (prior && stateKey(series[index].regime)) outgoing[prior]++;
  }
  const rate = (from: State, to: State) =>
    outgoing[from]
      ? matrix[order.indexOf(from)]?.[order.indexOf(to)]
      : undefined;
  const persistence = current ? rate(current, current) : undefined;

  return (
    <>
      <dl className="research-metrics">
        <Metric
          label="Current Regime"
          value={current ? stateLabels[current] : unavailable}
          note={series.at(-1)?.date ?? "Latest classified close"}
          emphasis
        />
        <Metric
          label="20-Day Realized Vol"
          value={percent(data.current_volatility)}
          note="Annualized standard deviation"
        />
        <Metric
          label="Median Threshold"
          value={percent(data.median_volatility)}
          note="Boundary between states"
        />
        <Metric
          label="Regime Persistence"
          value={percent(persistence)}
          note={
            numeric(persistence)
              ? "Observed same-state transition rate"
              : "No observed transition rate for this state"
          }
        />
      </dl>
      {series.length ? (
        <RegimeChart
          series={series}
          threshold={data.median_volatility}
          symbol={symbol}
        />
      ) : (
        <p className="research-card research-note">
          Realized volatility history is unavailable.
        </p>
      )}
      <div className="research-split">
        <section className="research-card">
          <h2>Markov State Transition Matrix</h2>
          <TableRegion label="Markov State Transition Matrix">
            <thead>
              <tr>
                <th scope="col">From / To</th>
                {order.map((state) => (
                  <th scope="col" key={state}>
                    {stateLabels[state]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {order.map((from) => (
                <tr key={from}>
                  <th scope="row">{stateLabels[from]}</th>
                  {order.map((to) => (
                    <td
                      key={to}
                      className={
                        from === to && numeric(rate(from, to))
                          ? "research-diagonal"
                          : undefined
                      }
                    >
                      {percent(rate(from, to))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </TableRegion>
          <p className="research-note">
            Rows show observed transitions between consecutive closes. A row is
            unavailable if no transition starts in that state.
          </p>
        </section>
        <section className="research-card">
          <h2>Observed Regime Days</h2>
          <dl className="research-state-counts">
            {order.map((state) => (
              <div key={state}>
                <dt>{stateLabels[state]}</dt>
                <dd>
                  <strong>{count(days?.[state])}</strong>
                  {numeric(days?.[state]) && " days"}
                </dd>
              </div>
            ))}
          </dl>
          <p className="research-note">
            Counts start after the 20-day return window. These are observed
            volatility states, not forecasts.
          </p>
        </section>
      </div>
    </>
  );
}

function MonteCarloPanel({ data }: { data: Values }) {
  const { money2 } = useMoney();
  const money = (value: unknown) =>
    numeric(value) ? money2(value) : unavailable;
  const fan = Array.isArray(data.fan) ? (data.fan as FanPoint[]) : [];
  const terminal = fan.at(-1);
  const history = Array.isArray(data.history)
    ? (data.history as TimePoint[])
    : [];
  const trajectories = Array.isArray(data.trajectories)
    ? (data.trajectories as number[][])
    : [];
  // The API returns primary buy-and-hold first, then the optional reference on shared dates.
  const reference = Array.isArray(data.comparisons)
    ? (data.comparisons[1] as
        { label: string; equity?: TimePoint[] } | undefined)
    : undefined;
  const equity = reference?.equity;
  const benchmark =
    reference &&
    equity?.length === history.length &&
    equity.every((point, index) => point.date === history[index].date)
      ? { label: reference.label, equity }
      : undefined;
  const finalDay = numeric(terminal?.day)
    ? `At day ${terminal.day}`
    : "Final checkpoint";
  const pathsNote = numeric(data.paths)
    ? `Of ${count(data.paths)} simulated paths`
    : "Simulated paths below starting value";
  return (
    <>
      <dl className="research-metrics">
        <Metric
          label="Loss Scenarios"
          value={percent(data.probability_of_loss)}
          note={pathsNote}
        />
        <Metric
          label="Median End Value"
          value={money(terminal?.p50)}
          note={finalDay}
          emphasis
        />
        <Metric
          label="95th Percentile"
          value={money(terminal?.p95)}
          note={finalDay}
        />
        <Metric
          label="5th Percentile"
          value={money(terminal?.p5)}
          note={finalDay}
        />
      </dl>
      <section
        className="research-card research-chart"
        aria-label="Historical value and bootstrap scenarios"
      >
        {fan.length ? (
          <MonteCarloChart
            fan={fan}
            history={history}
            trajectories={trajectories}
            benchmark={benchmark}
          />
        ) : (
          <p className="research-note">
            Simulation checkpoints are unavailable.
          </p>
        )}
        {reference && !benchmark && (
          <p className="research-note">
            {reference.label} is compared below on shared closes, not overlaid
            on the full history.
          </p>
        )}
        <p className="research-note research-scenario-note">
          <strong>Scenarios only, not a probability forecast.</strong> Daily
          returns are sampled from the selected history. Day 0 is its last
          observed close{history.length ? ` (${history.at(-1)?.date})` : ""},
          not the current date.
        </p>
        <dl className="research-assumptions">
          <div>
            <dt>Starting value</dt>
            <dd>{money(data.starting_value)}</dd>
          </div>
          <div>
            <dt>Horizon</dt>
            <dd>
              {count(data.horizon)}
              {numeric(data.horizon) && " trading days"}
            </dd>
          </div>
          <div>
            <dt>Simulated paths</dt>
            <dd>{count(data.paths)}</dd>
          </div>
        </dl>
        {fan.length > 0 && (
          <details className="research-chart-data">
            <summary>Simulation checkpoints</summary>
            <TableRegion label="Simulation checkpoints">
              <thead>
                <tr>
                  <th scope="col">Day</th>
                  <th scope="col">P5</th>
                  <th scope="col">P50</th>
                  <th scope="col">P95</th>
                </tr>
              </thead>
              <tbody>
                {fan.map((point) => (
                  <tr key={point.day}>
                    <th scope="row">{count(point.day)}</th>
                    <td>{money(point.p5)}</td>
                    <td>{money(point.p50)}</td>
                    <td>{money(point.p95)}</td>
                  </tr>
                ))}
              </tbody>
            </TableRegion>
          </details>
        )}
      </section>
    </>
  );
}

function submittedNumber(value: FormDataEntryValue | undefined) {
  return typeof value === "string" && value.trim() ? Number(value) : NaN;
}

function GrahamPanel({
  data,
  inputs,
}: {
  data: Values;
  inputs: Props["inputs"];
}) {
  const { money2 } = useMoney();
  const money = (value: unknown) =>
    numeric(value) ? money2(value) : unavailable;
  const eps = submittedNumber(inputs.eps);
  const growth = submittedNumber(inputs.growth_percent);
  const yieldBasis = submittedNumber(inputs.aaa_yield_percent);
  const estimate = numeric(data.estimated_value)
    ? data.estimated_value
    : undefined;
  const price = numeric(data.market_price) ? data.market_price : undefined;
  const valid =
    Number.isFinite(eps) &&
    eps > 0 &&
    growth >= 0 &&
    growth <= 30 &&
    Number.isFinite(yieldBasis) &&
    yieldBasis > 0;
  const growths = [-4, -2, 0, 2, 4]
    .map((offset) => growth + offset)
    .filter((value) => value >= 0 && value <= 30);
  const yields = [-2, -1, 0, 1, 2].map(
    (offset) => yieldBasis + offset * Math.min(0.5, yieldBasis / 3),
  );
  const maxValue = Math.max(estimate ?? 0, price ?? 0);

  return (
    <>
      <dl className="research-metrics research-metrics-three">
        <Metric
          label="Estimated Value"
          value={money(estimate)}
          note="Modified Graham formula"
          emphasis
        />
        <Metric
          label="Market Price"
          value={money(price)}
          note="Submitted reference price"
        />
        <Metric
          label="Margin of Safety"
          value={percent(data.margin_of_safety)}
          note="Relative to the estimated value"
        />
      </dl>
      <section className="research-card">
        <h2>Valuation Comparison</h2>
        <div className="research-value-comparison">
          {[
            { label: "Intrinsic value", value: estimate },
            { label: "Reference price", value: price },
          ].map(({ label, value }) => (
            <div key={label}>
              <div>
                <span>{label}</span>
                <strong>{money(value)}</strong>
              </div>
              {value !== undefined && maxValue > 0 && (
                <div className="research-bar" aria-hidden="true">
                  <span style={{ width: `${(value / maxValue) * 100}%` }} />
                </div>
              )}
            </div>
          ))}
        </div>
        {valid && (
          <p className="research-formula">
            {money(eps)} × (8.5 + 2 × {growth}) × 4.4 ÷ {yieldBasis} ={" "}
            <strong>{money(estimate)}</strong>
          </p>
        )}
        <p className="research-note">
          Uses the submitted EPS, growth and AAA yield. This is a screening
          estimate, not a price forecast.
        </p>
      </section>
      <section className="research-card">
        <h2>Intrinsic Value Sensitivity Matrix</h2>
        {valid ? (
          <>
            <p className="research-note">
              Growth vs. AAA bond yield at {money(eps)} EPS. The outlined cell
              uses the submitted growth and yield.
            </p>
            <TableRegion label="Intrinsic Value Sensitivity Matrix">
              <thead>
                <tr>
                  <th scope="col">Growth / Yield</th>
                  {yields.map((value) => (
                    <th scope="col" key={value}>
                      {pointsLabel(value)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {growths.map((g) => (
                  <tr key={g}>
                    <th scope="row">{pointsLabel(g)}</th>
                    {yields.map((y) => {
                      const submitted = g === growth && y === yieldBasis;
                      const value =
                        submitted && estimate !== undefined
                          ? estimate
                          : (eps * (8.5 + 2 * g) * 4.4) / y;
                      const relation =
                        numeric(value) && price !== undefined && value !== price
                          ? value > price
                            ? "above"
                            : "below"
                          : undefined;
                      return (
                        <td
                          key={y}
                          data-submitted={submitted ? true : undefined}
                          data-price-relation={relation}
                          title={
                            submitted ? "Submitted growth and yield" : undefined
                          }
                        >
                          {money(value)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </TableRegion>
            {price !== undefined && (
              <p className="research-note">
                Cell shading compares each estimate with the submitted{" "}
                {money(price)} reference price: green above, rose below.
              </p>
            )}
          </>
        ) : (
          <p className="research-note">
            Sensitivity is unavailable without the original submitted EPS,
            growth and yield.
          </p>
        )}
      </section>
    </>
  );
}

export default function ResearchPanels({ kind, data, symbols, inputs }: Props) {
  return (
    <div className="research-results" data-research={kind}>
      {kind === "markov" ? (
        <MarkovPanel data={data} symbol={symbols[0] ?? ""} />
      ) : kind === "monte_carlo" ? (
        <MonteCarloPanel data={data} />
      ) : (
        <GrahamPanel data={data} inputs={inputs} />
      )}
    </div>
  );
}
