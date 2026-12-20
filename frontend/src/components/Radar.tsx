import { useEffect, useMemo, useState } from "react";
import TimeSeriesChart, {
  type TimeOverlay,
  type TimePoint,
} from "./TimeSeriesChart";
import "./radar.css";

type Rank = { name: string; momentum: number };
type Rebalance = {
  start: string;
  signal: string;
  fill: string;
  holdings: string[];
  entered: string[];
  exited: string[];
  ranks: Rank[];
  rotation_cost: number;
  basket_cost: number;
};
type RadarData = {
  demo: boolean;
  source: string;
  basis: string;
  updated_at: string;
  as_of: string;
  cost_bps: number;
  curve: { date: string; rotation: number; basket: number }[];
  rebalances: Rebalance[];
};
const number = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const pct = (value: number) => `${(value * 100).toFixed(2)}%`;
const day = (value: string) =>
  new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(`${value.slice(0, 10)}T00:00:00Z`));
const time = (value: string) =>
  new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(value));
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const isDate = (value: unknown) =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(`${value}T00:00:00Z`));
function isRadarData(value: unknown): value is RadarData {
  if (!isRecord(value)) return false;
  const data = value as Partial<RadarData>;
  return (
    typeof data.demo === "boolean" &&
    typeof data.source === "string" &&
    typeof data.basis === "string" &&
    typeof data.updated_at === "string" &&
    Number.isFinite(Date.parse(data.updated_at)) &&
    isDate(data.as_of) &&
    typeof data.cost_bps === "number" &&
    Number.isFinite(data.cost_bps) &&
    data.cost_bps >= 0 &&
    data.cost_bps <= 1000 &&
    Array.isArray(data.curve) &&
    data.curve.length > 0 &&
    data.curve.every(
      (point) =>
        isRecord(point) &&
        isDate(point.date) &&
        typeof point.rotation === "number" &&
        Number.isFinite(point.rotation) &&
        point.rotation > 0 &&
        typeof point.basket === "number" &&
        Number.isFinite(point.basket) &&
        point.basket > 0,
    ) &&
    Array.isArray(data.rebalances) &&
    data.rebalances.length > 0 &&
    data.rebalances.every(
      (event) =>
        isRecord(event) &&
        isDate(event.start) &&
        isDate(event.signal) &&
        isDate(event.fill) &&
        Array.isArray(event.holdings) &&
        event.holdings.length === 2 &&
        event.holdings.every((name) => typeof name === "string") &&
        Array.isArray(event.entered) &&
        event.entered.every((name) => typeof name === "string") &&
        Array.isArray(event.exited) &&
        event.exited.every((name) => typeof name === "string") &&
        typeof event.rotation_cost === "number" &&
        Number.isFinite(event.rotation_cost) &&
        event.rotation_cost >= 0 &&
        typeof event.basket_cost === "number" &&
        Number.isFinite(event.basket_cost) &&
        event.basket_cost >= 0 &&
        Array.isArray(event.ranks) &&
        event.ranks.length >= 2 &&
        event.ranks.every(
          (rank) =>
            isRecord(rank) &&
            typeof rank.name === "string" &&
            typeof rank.momentum === "number" &&
            Number.isFinite(rank.momentum),
        ),
    )
  );
}

function netReturns(
  curve: RadarData["curve"],
  key: "rotation" | "basket",
): TimePoint[] {
  return curve.map((point) => ({
    date: point.date,
    value: (point[key] - 1) * 100,
  }));
}
function costShare(
  cost: number,
  curve: RadarData["curve"],
  key: "rotation" | "basket",
  fill: string,
) {
  const before =
    [...curve].reverse().find((point) => point.date < fill)?.[key] ?? 1;
  return cost / before;
}

export default function Radar() {
  const [data, setData] = useState<RadarData | null>(null);
  const [error, setError] = useState(false);
  const [stale, setStale] = useState(false);
  const [index, setIndex] = useState(0);
  const current = data?.rebalances[index];
  const rotation = useMemo(
    () => (data ? netReturns(data.curve, "rotation") : []),
    [data],
  );
  const basket = useMemo(
    () => (data ? netReturns(data.curve, "basket") : []),
    [data],
  );
  const overlays: TimeOverlay[] = useMemo(
    () => [
      {
        name: "Equal-weight sector basket",
        color: "#3b94ed",
        lineStyle: 2,
        points: basket,
      },
    ],
    [basket],
  );

  useEffect(() => {
    let active = true;
    fetch("/radar.json")
      .then((response) => {
        if (!response.ok) throw new Error("Radar unavailable");
        return response.json() as Promise<unknown>;
      })
      .then((snapshot) => {
        if (!isRadarData(snapshot)) throw new Error("Invalid Radar snapshot");
        if (!active) return;
        setData(snapshot);
        const timestamp = Date.parse(snapshot.updated_at);
        setStale(
          !Number.isFinite(timestamp) ||
            Date.now() - timestamp > 36 * 60 * 60 * 1000,
        );
        setIndex(Math.max(0, snapshot.rebalances.length - 1));
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const focus = (id: string) => {
    const target = document.getElementById(id);
    target?.scrollIntoView({ behavior: "smooth", block: "center" });
    target?.focus({ preventScroll: true });
  };

  if (error)
    return (
      <section className="radar-state" aria-labelledby="radar-title">
        <h2 id="radar-title">Northstar Radar</h2>
        <p role="status">
          Radar snapshot unavailable. The dashboard’s other workspaces are still
          ready.
        </p>
      </section>
    );
  if (!data)
    return (
      <section className="radar-state" aria-labelledby="radar-title">
        <h2 id="radar-title">Northstar Radar</h2>
        <p role="status">Loading static rotation snapshot…</p>
      </section>
    );
  if (!current || !data.curve.length)
    return (
      <section className="radar-state" aria-labelledby="radar-title">
        <h2 id="radar-title">Northstar Radar</h2>
        <p role="status">No complete rotation snapshot is available yet.</p>
      </section>
    );

  const first = data.rebalances[0];
  const formattedUpdated = time(data.updated_at);
  const target = current.ranks.slice(0, 2);
  const chartFormatter = (value: number) => `${value.toFixed(1)}%`;
  const rotationReturn = rotation.at(-1)?.value ?? 0;
  const basketReturn = basket.at(-1)?.value ?? 0;
  const spread = rotationReturn - basketReturn;
  const prior = data.rebalances[index - 1];
  const rankMoves = target.map(({ name }) => {
    const rank = current.ranks.findIndex((item) => item.name === name) + 1;
    const previousRank =
      prior?.ranks.findIndex((item) => item.name === name) ?? -1;
    return prior && previousRank >= 0
      ? `${name} #${previousRank + 1} → #${rank}`
      : `${name} #${rank}`;
  });
  const rotationCostShare = costShare(
    current.rotation_cost,
    data.curve,
    "rotation",
    current.fill,
  );
  const basketCostShare = costShare(
    current.basket_cost,
    data.curve,
    "basket",
    current.fill,
  );
  const changes =
    current.entered.length || current.exited.length
      ? `Entered ${current.entered.join(", ") || "none"} · exited ${current.exited.join(", ") || "none"}`
      : "Holdings unchanged";
  return (
    <section className="radar" aria-labelledby="radar-title">
      <header className="radar-head">
        <div>
          <h2 id="radar-title">Northstar Radar</h2>
          <p>
            Monthly sector rotation · three-month momentum, two equal-weight
            holdings
          </p>
        </div>
        <div className="radar-status" aria-label="Snapshot status">
          <span className={data.demo ? "radar-pill is-demo" : "radar-pill"}>
            {data.demo ? "DEMO DATA" : "PUBLISHED SNAPSHOT"}
          </span>
          {stale && <span className="radar-pill is-stale">STALE</span>}
          <span>As of {day(data.as_of)}</span>
        </div>
      </header>
      <div
        className="radar-series-results"
        aria-label="Net returns over identical dates"
      >
        <p>
          <span>Rotation · solid</span>
          <strong>{rotationReturn.toFixed(2)}%</strong>
          <small>
            {day(data.curve[0].date)} – {day(data.curve.at(-1)!.date)}
          </small>
        </p>
        <p>
          <span>Sector basket · dashed</span>
          <strong>{basketReturn.toFixed(2)}%</strong>
          <small>
            {day(data.curve[0].date)} – {day(data.curve.at(-1)!.date)}
          </small>
        </p>
        <p>
          <span>Return gap</span>
          <strong>
            {spread >= 0 ? "+" : ""}
            {spread.toFixed(2)} pp
          </strong>
          <small>Rotation minus equal-weight basket</small>
        </p>
      </div>
      <p className="radar-method">
        {data.basis} · {data.source} · Last successful snapshot:{" "}
        {formattedUpdated} UTC · {data.cost_bps} bps per side. Benchmark uses
        the same dates, rebalance schedule and transaction costs.
      </p>
      <div className="radar-grid">
        <div className="radar-chart" id="radar-performance" tabIndex={-1}>
          <TimeSeriesChart
            title="Rotation (solid) vs sector basket (dashed)"
            primary={rotation}
            overlays={overlays}
            formatter={chartFormatter}
            color="#10b981"
            changeMode="start"
            showDelta={false}
            rangeControls={false}
            height={300}
            subtitle={`${day(data.curve[0].date)} to ${day(data.curve.at(-1)!.date)} · both start at 0% · after transaction costs`}
          />
        </div>
        <section
          className="radar-insights"
          aria-labelledby="radar-changes-title"
        >
          <h3 id="radar-changes-title">What changed?</h3>
          <p>
            {changes} at the {day(current.fill)} fill.
          </p>
          <button type="button" onClick={() => focus("radar-rankings")}>
            <strong>Rank movement</strong>
            <span>{rankMoves.join(" · ")}</span>
          </button>
          <button type="button" onClick={() => focus("radar-rankings")}>
            <strong>Top two targets</strong>
            <span>
              {target
                .map((item) => `${item.name} ${pct(item.momentum)}`)
                .join(" · ")}
            </span>
          </button>
          <button type="button" onClick={() => focus("radar-costs")}>
            <strong>Execution cost</strong>
            <span>
              {number.format(rotationCostShare * 10000)} bps of pre-fill NAV ·
              same fill as benchmark
            </span>
          </button>
          <p className="radar-note">
            Three-month momentum observed {day(current.signal)}; filled on the
            next supplied session, {day(current.fill)}.
          </p>
        </section>
      </div>
      <section className="radar-replay" aria-labelledby="radar-replay-title">
        <div className="radar-replay-head">
          <div>
            <h3 id="radar-replay-title">Rebalance replay</h3>
            <p>
              Move through each signal date to inspect the ranking and portfolio
              changes.
            </p>
          </div>
          <output htmlFor="radar-replay-slider">
            {index + 1} / {data.rebalances.length} · Fill {day(current.fill)}
          </output>
        </div>
        <label className="radar-slider-label" htmlFor="radar-replay-slider">
          Rebalance date
        </label>
        <input
          id="radar-replay-slider"
          type="range"
          min="0"
          max={data.rebalances.length - 1}
          step="1"
          value={index}
          onChange={(event) => setIndex(Number(event.target.value))}
          aria-valuetext={`Rebalance ${index + 1} of ${data.rebalances.length}, filled ${day(current.fill)}`}
        />
        <div className="radar-change-row">
          <div>
            <span>Entered</span>
            <strong>
              {current.entered.length ? current.entered.join(", ") : "None"}
            </strong>
          </div>
          <div>
            <span>Exited</span>
            <strong>
              {current.exited.length ? current.exited.join(", ") : "None"}
            </strong>
          </div>
          <div>
            <span>Holdings</span>
            <strong>{current.holdings.join(" · ")}</strong>
          </div>
        </div>
        <div
          className="radar-table-scroll"
          id="radar-rankings"
          role="region"
          aria-label="Momentum ranking"
          tabIndex={-1}
        >
          <table>
            <caption>
              Three-month momentum ranking at {day(current.signal)};
              equal-weight targets are ranks one and two.
            </caption>
            <thead>
              <tr>
                <th scope="col">Rank</th>
                <th scope="col">Sector</th>
                <th scope="col">Momentum</th>
                <th scope="col">Target</th>
              </tr>
            </thead>
            <tbody>
              {current.ranks.map((rank, rankIndex) => (
                <tr
                  key={rank.name}
                  className={rankIndex < 2 ? "is-target" : undefined}
                >
                  <th scope="row">{rankIndex + 1}</th>
                  <td>{rank.name}</td>
                  <td>{pct(rank.momentum)}</td>
                  <td>{rankIndex < 2 ? "50%" : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="radar-costs" id="radar-costs" tabIndex={-1}>
          At this rebalance: rotation {number.format(rotationCostShare * 10000)}{" "}
          bps of pre-fill NAV · equal-weight basket{" "}
          {number.format(basketCostShare * 10000)} bps of pre-fill NAV. Same{" "}
          {data.cost_bps} bps-per-side assumption and fill timing.
        </p>
      </section>
      <footer className="radar-footnote">
        First eligible signal: {day(first.signal)} · {data.basis} · Not an
        investable sector fund or a forecast.
      </footer>
    </section>
  );
}
