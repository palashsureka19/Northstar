import { useMoney } from "../market";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { SmaRun } from "./SmaReport";
import ResearchSurface from "./ResearchSurface";
import TimeSeriesChart from "./TimeSeriesChart";
import "./strategy-lab.css";

type Pair = { fast: number; slow: number };
type Stats = {
  total_return: number;
  max_drawdown: number;
  trades: number;
  slippage: number;
};
type Cell = Pair & Stats & { excess: number };
type Run = Stats & { values: number[] };
type Period = {
  dates: string[];
  base: Run;
  stress: Run;
  passive: number[];
  passive_stats: Omit<Stats, "slippage">;
};
type Result = {
  cells: Cell[];
  window_count: number;
  selected: Pair;
  train: Period;
  holdout: Period;
};
const pct = (v: number) => `${(v * 100).toFixed(2)}%`;
const pp = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(3)} pp`;
const formatPair = (pair: Pair) => `${pair.fast} / ${pair.slow}`;

export default function StrategyLab({ run }: { run: SmaRun }) {
  const { money2: usd } = useMoney();
  const [result, setResult] = useState<Result>();
  const [period, setPeriod] = useState<"train" | "holdout">("train");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(0);
  const p = run.parameters,
    prices = run.result.price_series;
  const available =
    p && prices && prices.length >= 120 && prices.length <= 5000;
  const chart = useRef<HTMLDivElement>(null);

  async function calculate(pair?: Pair) {
    if (!available) return;
    const id = ++request.current;
    setBusy(true);
    setError("");
    try {
      const csv =
        "date,close\n" +
        prices.map((price) => `${price.date},${price.value}`).join("\n");
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "strategy_lab",
          csv,
          capital: p.capital,
          fee: p.fee,
          slippage: p.slippage,
          ...pair,
        }),
      });
      const data = await response.json();
      if (id !== request.current) return;
      if (!response.ok || !data.result)
        throw new Error(data.error || "Unable to calculate the sweep.");
      setResult({ ...data.result, cells: result?.cells ?? data.result.cells });
      if (pair) chart.current?.scrollIntoView({ block: "nearest" });
    } catch (cause) {
      if (id === request.current)
        setError(
          cause instanceof Error
            ? cause.message
            : "Cannot reach Strategy Lab. Try again.",
        );
    } finally {
      if (id === request.current) setBusy(false);
    }
  }

  const selected = result?.selected,
    sample = result?.[period];
  const points = (values: number[]) =>
    values.map((value, i) => ({ date: sample!.dates[i], value }));
  const leader = result?.cells.reduce((a, b) => (b.excess > a.excess ? b : a));
  return (
    <section
      className="sma-panel strategy-lab"
      aria-label="Strategy Lab"
      aria-busy={busy}
    >
      <div className="sma-panel-top">
        <h2>Strategy Lab</h2>
        {!result && available && (
          <Button
            type="button"
            disabled={busy}
            onClick={() => void calculate()}
          >
            {busy ? "Testing windows…" : "Open Strategy Lab"}
          </Button>
        )}
      </div>
      <p>
        {available
          ? `${run.ticker} · ${run.source} · ${usd(p.capital)} · Commission ${p.fee} bps + slippage ${p.slippage} bps per side. Uses this report’s closes without saving another run.`
          : "Run an SMA backtest with 120–5,000 closes to compare windows and slippage."}
      </p>
      {error && <p role="alert">{error}</p>}
      {result && selected && sample && leader && p && (
        <>
          <p>
            {result.window_count} window pairs · 100 warm-up closes. Rank on the
            first 70% of remaining dates only ({result.train.dates[0]} –{" "}
            {result.train.dates.at(-1)}). Highest training excess:{" "}
            <strong>{formatPair(leader)}</strong>. Holdout is for inspection,
            not selection.
          </p>
          <div className="lab-results" ref={chart}>
            <div className="sma-panel-top">
              <h3 aria-live="polite">
                {busy
                  ? "Calculating…"
                  : `SMA ${formatPair(selected)} · slippage comparison`}
              </h3>
              <div className="sma-segments">
                {(["train", "holdout"] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={key === period}
                    onClick={() => setPeriod(key)}
                  >
                    {key === "train" ? "Training" : "Holdout"}
                  </button>
                ))}
              </div>
            </div>
            <p>
              {sample.dates[0]} – {sample.dates.at(-1)} · Each period starts
              with {usd(p.capital)} in cash after 100 warm-up closes. SMA
              signals use prior closes and fill at the next close. Buy-and-hold
              buys on the first evaluated close with the same base commission +
              slippage ({p.fee + p.slippage} bps entry cost). Open positions are
              marked at the final close, with no forced exit.
            </p>
            <p>
              The stress curve changes slippage only; commission and the
              base-cost buy-and-hold reference stay fixed.
            </p>
            <table aria-label="SMA slippage comparison">
              <thead>
                <tr>
                  <th scope="col">Series / slippage</th>
                  <th scope="col">Net return</th>
                  <th scope="col">Max drawdown</th>
                  <th scope="col">Fills</th>
                </tr>
              </thead>
              <tbody>
                {[sample.base, sample.stress].map((item) => (
                  <tr key={item.slippage}>
                    <th scope="row">SMA · {item.slippage} bps</th>
                    <td>{pct(item.total_return)}</td>
                    <td>{pct(item.max_drawdown)}</td>
                    <td>{item.trades}</td>
                  </tr>
                ))}
                <tr>
                  <th scope="row">Buy &amp; hold · base costs</th>
                  <td>{pct(sample.passive_stats.total_return)}</td>
                  <td>{pct(sample.passive_stats.max_drawdown)}</td>
                  <td>{sample.passive_stats.trades}</td>
                </tr>
              </tbody>
            </table>
            <TimeSeriesChart
              title={`SMA · ${sample.base.slippage} bps`}
              primary={points(sample.base.values)}
              color="#10b981"
              kind="line"
              formatter={usd}
              height={250}
              showDelta={false}
              rangeControls={false}
              overlays={[
                {
                  name: `SMA · ${sample.stress.slippage} bps`,
                  points: points(sample.stress.values),
                  color: "#3b94ed",
                  lineStyle: 2,
                },
                {
                  name: `Buy & hold · base costs · ${pct(sample.passive.at(-1)! / p.capital - 1)}`,
                  points: points(sample.passive),
                  color: "#c89247",
                  lineStyle: 1,
                },
              ]}
            />
          </div>
          <details
            className="sma-section"
            aria-label="Explore training window pairs"
          >
            <summary>Explore training window pairs</summary>
            <div className="sma-section-body">
              <ResearchSurface
                title="Training · net excess over buy-and-hold"
                xLabel="Fast (closes)"
                yLabel="Slow (closes)"
                zLabel="Excess (pp)"
                formatZ={pp}
                cells={result.cells.map((c) => ({
                  x: c.fast,
                  y: c.slow,
                  z: c.excess * 100,
                  detail: `Drawdown ${pct(c.max_drawdown)} · ${c.trades} fills`,
                }))}
                selected={{ x: selected.fast, y: selected.slow }}
                onSelect={(fast, slow) => void calculate({ fast, slow })}
              />
            </div>
          </details>
        </>
      )}
    </section>
  );
}
