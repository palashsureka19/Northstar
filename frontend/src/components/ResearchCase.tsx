import { ControlField } from "./ConfigControls";
import { useEffect, useRef, useState } from "react";
import { Link2, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import TimeSeriesChart from "./TimeSeriesChart";
import "./research-case.css";

type Row = {
  label: string;
  values: number[];
  total_return: number;
  max_drawdown: number;
  fills: number;
  cost_bps: number;
};
type CaseData = {
  synthetic: boolean;
  dates: string[];
  slippage: number;
  fee_bps: number;
  rows: Row[];
  source: string;
  assumptions: string;
};
const pct = (value: number) =>
  `${value >= 0 ? "+" : ""}${(value * 100).toFixed(1)}%`;
const usd = (value: number) =>
  `$${value.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
const CASE = "five-v1";

function caseData(value: unknown): CaseData | null {
  const data = value as Partial<CaseData>;
  if (
    data?.synthetic !== true ||
    !Array.isArray(data.dates) ||
    typeof data.slippage !== "number" ||
    !Array.isArray(data.rows)
  )
    return null;
  const valid = data.rows.every(
    (row) =>
      row &&
      typeof row.label === "string" &&
      Array.isArray(row.values) &&
      row.values.length === data.dates!.length &&
      row.values.every(Number.isFinite) &&
      Number.isFinite(row.total_return) &&
      Number.isFinite(row.max_drawdown) &&
      Number.isInteger(row.fills) &&
      Number.isInteger(row.cost_bps),
  );
  return valid && data.rows.length > 1 ? (data as CaseData) : null;
}

function sharedSlippage() {
  const params = new URLSearchParams(window.location.search);
  if (params.get("case") !== CASE) return null;
  const raw = params.get("slippage");
  return raw !== null && /^\d{1,3}$/.test(raw) && Number(raw) <= 100
    ? Number(raw)
    : null;
}

const linkFor = (slippage: number) =>
  new URL(
    `/?workspace=dashboard&case=${CASE}&slippage=${slippage}`,
    window.location.origin,
  ).href;

export default function ResearchCase() {
  const [data, setData] = useState<CaseData>();
  const [mode, setMode] = useState<"preloaded" | "recalculated">("preloaded");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [slippage, setSlippage] = useState("5");
  const [picked, setPicked] = useState(1);
  const [status, setStatus] = useState("");
  const request = useRef(0);

  async function calculate(slip: number, appliedSlippage = data?.slippage) {
    const id = ++request.current;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "five_v1", slippage: slip }),
      });
      const body = await response.json().catch(() => null);
      if (id !== request.current) return;
      const next = caseData(body?.result);
      if (!response.ok || !next)
        throw new Error(
          typeof body?.error === "string"
            ? body.error
            : "Unable to recalculate this case.",
        );
      setData(next);
      setMode("recalculated");
      window.history.replaceState(null, "", linkFor(slip));
    } catch (cause) {
      if (id === request.current) {
        setError(
          cause instanceof Error
            ? cause.message
            : "Cannot reach the analysis API. Try again.",
        );
        if (appliedSlippage !== undefined) setSlippage(String(appliedSlippage));
      }
    } finally {
      if (id === request.current) setBusy(false);
    }
  }

  useEffect(() => {
    const pending = request;
    let active = true;
    fetch(`/${CASE}.json`)
      .then((response) => {
        if (!response.ok) throw new Error("Case unavailable");
        return response.json() as Promise<unknown>;
      })
      .then((snapshot) => {
        const base = caseData(snapshot);
        if (!base) throw new Error("Case unavailable");
        if (!active) return;
        setData(base);
        setSlippage(String(base.slippage));
        const shared = sharedSlippage();
        if (shared === null) return;
        setSlippage(String(shared));
        if (shared !== base.slippage) void calculate(shared, base.slippage);
      })
      .catch(() => {
        if (active) setError("Case snapshot unavailable. Reload to retry.");
      });
    return () => {
      active = false;
      pending.current++;
    };
  }, []);

  function apply() {
    const value = Number(slippage);
    if (!/^\d{1,3}$/.test(slippage.trim()) || value > 100) {
      setError("Slippage must be a whole number from 0 to 100 bps.");
      return;
    }
    if (value === data?.slippage && mode === "recalculated") return;
    void calculate(value);
  }

  async function copyLink() {
    if (!/^\d{1,3}$/.test(slippage.trim()) || Number(slippage) > 100) {
      setStatus(
        "Enter a whole number from 0 to 100 bps before copying the link.",
      );
      return;
    }
    const link = linkFor(Number(slippage));
    try {
      await navigator.clipboard.writeText(link);
      setStatus(`Link copied. Opening it reproduces ${slippage} bps per side.`);
    } catch {
      setStatus(`Copy unavailable. This link reproduces the case: ${link}`);
    }
  }

  if (error && !data)
    return (
      <section
        className="research-case"
        aria-label="Five strategies versus buy and hold"
      >
        <h2>Five strategies versus buy and hold</h2>
        <p role="alert">{error}</p>
      </section>
    );
  if (!data)
    return (
      <section
        className="research-case"
        aria-label="Five strategies versus buy and hold"
      >
        <h2>Five strategies versus buy and hold</h2>
        <p role="status">Loading the preloaded case…</p>
      </section>
    );

  const benchmark = data.rows[0];
  const strategy = data.rows[Math.min(picked, data.rows.length - 1)];
  const points = (values: number[]) =>
    values.map((value, i) => ({ date: data.dates[i], value }));
  return (
    <section
      className="research-case"
      aria-labelledby="case-title"
      aria-busy={busy}
    >
      <header className="case-head">
        <div>
          <h2 id="case-title">Five strategies versus buy and hold</h2>
          <p>
            Could any rule beat holding a synthetic index? All six curves share{" "}
            {data.dates[0]} to {data.dates.at(-1)} over {data.dates.length}{" "}
            synthetic closes; no market data is used.
          </p>
        </div>
        <span
          className={mode === "recalculated" ? "case-pill is-new" : "case-pill"}
        >
          {busy
            ? "RECALCULATING"
            : mode === "recalculated"
              ? "RECALCULATED OUTPUT"
              : "PRELOADED SNAPSHOT"}
        </span>
      </header>

      <div className="case-controls">
        <ControlField htmlFor="case-slippage" label="Slippage (bps per side)">
          <Input
            id="case-slippage"
            type="number"
            min={0}
            max={100}
            step={1}
            inputMode="numeric"
            value={slippage}
            onChange={(event) => setSlippage(event.target.value)}
          />
        </ControlField>
        <Button type="button" disabled={busy} onClick={apply}>
          <SlidersHorizontal size={15} aria-hidden="true" />
          Run experiment
        </Button>
        <Button type="button" variant="outline" onClick={() => void copyLink()}>
          <Link2 size={14} aria-hidden="true" />
          Copy this configuration
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={() => {
            setSlippage("5");
            void calculate(5);
          }}
        >
          Reset to 5 bps
        </Button>
      </div>
      <p className="case-note">
        Commission stays {data.fee_bps} bps per side and the benchmark stays
        fixed; only strategy slippage changes, so each row is measured against
        the same baseline.
      </p>
      {error && (
        <p role="alert" className="case-error">
          {error}
        </p>
      )}

      <div
        className="case-table-wrap"
        role="region"
        aria-label="Strategy results table"
        tabIndex={0}
      >
        <table className="case-table">
          <caption className="sr-only">
            Net return, maximum drawdown, per-side costs and fills per curve at{" "}
            {data.slippage} bps slippage
          </caption>
          <thead>
            <tr>
              <th scope="col">Curve</th>
              <th scope="col">Net return</th>
              <th scope="col">Max drawdown</th>
              <th scope="col">Costs / side</th>
              <th scope="col">Fills</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row, index) => (
              <tr
                key={row.label}
                className={index === picked ? "is-selected" : undefined}
              >
                <th scope="row">
                  {index === 0 ? (
                    <>
                      {row.label}
                      <small>benchmark · not selectable</small>
                    </>
                  ) : (
                    <button
                      type="button"
                      aria-pressed={index === picked}
                      onClick={() => setPicked(index)}
                    >
                      {row.label}
                    </button>
                  )}
                </th>
                <td
                  data-label="Net return"
                  className={row.total_return >= 0 ? "is-gain" : "is-loss"}
                >
                  <span className="case-cell-label" aria-hidden="true">
                    Net return:{" "}
                  </span>
                  {pct(row.total_return)}
                </td>
                <td data-label="Max drawdown">
                  <span className="case-cell-label" aria-hidden="true">
                    Max drawdown:{" "}
                  </span>
                  {pct(row.max_drawdown)}
                </td>
                <td data-label="Costs / side">
                  <span className="case-cell-label" aria-hidden="true">
                    Costs per side:{" "}
                  </span>
                  {row.cost_bps} bps
                </td>
                <td data-label="Fills">
                  <span className="case-cell-label" aria-hidden="true">
                    Fills:{" "}
                  </span>
                  {row.fills}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <TimeSeriesChart
        title={strategy.label}
        primary={points(strategy.values)}
        color="#338ced"
        kind="line"
        formatter={usd}
        height={250}
        showDelta
        rangeControls={false}
        overlays={[
          {
            name: `${benchmark.label} · ${pct(benchmark.total_return)}`,
            points: points(benchmark.values),
            color: "#e76624",
            lineStyle: 2,
          },
        ]}
      />
      <p className="case-note">
        {data.source} {data.assumptions} Selecting a row changes the chart only.
      </p>
      <p role="status" className="case-share-status">
        {status}
      </p>
    </section>
  );
}
