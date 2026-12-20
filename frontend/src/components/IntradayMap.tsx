import { ControlGroup, ControlField, FormActions } from "./ConfigControls";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { ShareReport } from "./share-summary";
import { isHosted } from "../hosting";
import "./intraday-map.css";

const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const intervals = [15, 30, 60] as const;
const kind = "intraday_seasonality";
const previewDelayMs = 350;
const percent = new Intl.NumberFormat("en-US", {
  style: "percent",
  signDisplay: "exceptZero",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const scientificPercent = new Intl.NumberFormat("en-US", {
  style: "percent",
  signDisplay: "exceptZero",
  notation: "scientific",
  maximumFractionDigits: 2,
});

type IntradayResult = {
  interval_minutes: (typeof intervals)[number];
  min_count: number;
  bar_count: number;
  observation_count: number;
  from: string;
  to: string;
  slots: string[];
  cells: {
    weekday: number;
    time: string;
    count: number;
    mean_return: number | null;
  }[];
};

type State =
  | { phase: "idle" | "waiting" | "loading" }
  | { phase: "error"; message: string; invalidCsv?: boolean }
  | { phase: "ready"; result: IntradayResult };

function isResult(value: unknown, interval: number): value is IntradayResult {
  if (!value || typeof value !== "object") return false;
  const result = value as IntradayResult;
  const date = /^\d{4}-\d{2}-\d{2}$/;
  if (
    result.interval_minutes !== interval ||
    result.min_count !== 3 ||
    !Number.isSafeInteger(result.bar_count) ||
    result.bar_count < 2 ||
    !Number.isSafeInteger(result.observation_count) ||
    result.observation_count < 1 ||
    typeof result.from !== "string" ||
    !date.test(result.from) ||
    typeof result.to !== "string" ||
    !date.test(result.to) ||
    !Array.isArray(result.slots) ||
    !result.slots.length ||
    !Array.isArray(result.cells) ||
    !result.cells.length
  )
    return false;
  const slots = new Set(result.slots);
  return (
    slots.size === result.slots.length &&
    result.slots.every(
      (time) =>
        typeof time === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time),
    ) &&
    result.cells.every(
      (cell) =>
        cell &&
        Number.isInteger(cell.weekday) &&
        cell.weekday >= 0 &&
        cell.weekday < weekdays.length &&
        slots.has(cell.time) &&
        Number.isSafeInteger(cell.count) &&
        cell.count > 0 &&
        (cell.count < result.min_count
          ? cell.mean_return === null
          : Number.isFinite(cell.mean_return)),
    )
  );
}

function formatReturn(value: number) {
  const magnitude = Math.abs(value);
  // Keep small nonzero returns distinct from a measured zero.
  return (
    magnitude > 0 && (magnitude < 0.00005 || magnitude >= 10)
      ? scientificPercent
      : percent
  ).format(value);
}

export default function IntradayMap({
  onReportChange,
}: {
  onReportChange: (report?: ShareReport) => void;
}) {
  const id = useId();
  const [state, setState] = useState<State>({ phase: "idle" });
  const request = useRef<AbortController | null>(null);
  const previewTimer = useRef<number | undefined>(undefined);
  const result = state.phase === "ready" ? state.result : null;
  const loading = state.phase === "loading";
  const error = state.phase === "error" ? state : null;
  const cells = new Map(
    result?.cells.map((cell) => [`${cell.weekday}:${cell.time}`, cell]),
  );

  useEffect(
    () => () => {
      window.clearTimeout(previewTimer.current);
      request.current?.abort();
    },
    [],
  );

  function schedulePreview(event: FormEvent<HTMLFormElement>) {
    const form = event.currentTarget;
    window.clearTimeout(previewTimer.current);
    request.current?.abort();
    const input = form.elements.namedItem("csv");
    const hasCsv =
      input instanceof HTMLTextAreaElement && Boolean(input.value.trim());
    onReportChange();
    setState({ phase: hasCsv ? "waiting" : "idle" });
    if (hasCsv)
      previewTimer.current = window.setTimeout(() => {
        void analyze(form);
      }, previewDelayMs);
  }

  async function analyze(form: HTMLFormElement) {
    window.clearTimeout(previewTimer.current);
    request.current?.abort();
    onReportChange();
    const data = new FormData(form);
    const csv = String(data.get("csv") ?? "");
    const interval = Number(data.get("interval_minutes"));
    if (!csv.trim()) {
      setState({
        phase: "error",
        message: "Paste a CSV with timestamp,close columns.",
        invalidCsv: true,
      });
      return;
    }

    const controller = new AbortController();
    request.current = controller;
    setState({ phase: "loading" });
    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({ kind, interval_minutes: interval, csv }),
      });
      const payload = (await response.json().catch(() => null)) as {
        kind?: unknown;
        result?: unknown;
        error?: unknown;
      } | null;
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setState({
          phase: "error",
          invalidCsv: response.status === 400 || response.status === 413,
          message:
            typeof payload?.error === "string"
              ? payload.error
              : "Intraday analysis could not be completed. Try again.",
        });
      } else if (
        payload?.kind !== kind ||
        !isResult(payload.result, interval)
      ) {
        setState({
          phase: "error",
          message:
            "The intraday analysis returned an invalid report. Try again.",
        });
      } else {
        const result = payload.result;
        setState({ phase: "ready", result });
        onReportChange({
          facts: [
            "Source: Intraday CSV import",
            `Observed dates: ${result.from} to ${result.to}`,
          ],
          result,
          details: [
            "",
            "Observed cells (weekday, close time, mean return, count)",
            ...result.cells.map(
              (cell) =>
                `${weekdays[cell.weekday]} ${cell.time}: ${cell.mean_return === null ? "Unavailable" : formatReturn(cell.mean_return)} (n=${cell.count})`,
            ),
          ],
        });
      }
    } catch {
      if (!controller.signal.aborted)
        setState({
          phase: "error",
          message: "Could not reach the analysis server. Try again.",
        });
    }
  }

  return (
    <div className="intraday-workspace">
      <section className="intraday-panel" aria-labelledby={`${id}-heading`}>
        <header className="intraday-panel-head">
          <div>
            <h1 id={`${id}-heading`}>Intraday Seasonality</h1>
            <p>
              Compare average intraday returns by weekday and bar-close time.
            </p>
          </div>
          <span className="intraday-source">Previews after you edit</span>
        </header>
        <form
          method="post"
          action="/api/analyze"
          className="intraday-form control-form"
          aria-labelledby={`${id}-heading`}
          onChange={schedulePreview}
          onSubmit={(event) => {
            event.preventDefault();
            void analyze(event.currentTarget);
          }}
        >
          <ControlGroup title="Intraday sample">
            <div className="intraday-field">
              <Label htmlFor={`${id}-csv`}>Paste CSV (timestamp,close)</Label>
              <Textarea
                id={`${id}-csv`}
                name="csv"
                rows={3}
                placeholder="timestamp,close"
                required
                spellCheck={false}
                aria-invalid={error?.invalidCsv || undefined}
                aria-describedby={`${id}-help${error?.invalidCsv ? ` ${id}-error` : ""}`}
              />
              <p id={`${id}-help`}>
                Use one instrument. Enter ISO bar-close timestamps with{" "}
                <code>Z</code> or a UTC offset, for example{" "}
                <code>2024-01-08T09:30+05:30</code>. Dates and times are kept as
                supplied; no exchange timezone is inferred.
                {isHosted &&
                  " Pasted prices are sent to the hosted API automatically after edits."}
              </p>
            </div>
          </ControlGroup>
          {error && (
            <p className="intraday-error" id={`${id}-error`} role="alert">
              {error.message}
            </p>
          )}
          <FormActions>
            <ControlField htmlFor={`${id}-interval`} label="Bar interval">
              <select
                id={`${id}-interval`}
                name="interval_minutes"
                defaultValue={15}
              >
                {intervals.map((interval) => (
                  <option key={interval} value={interval}>
                    {interval} minutes
                  </option>
                ))}
              </select>
            </ControlField>
            <Button
              className="intraday-submit"
              type="submit"
              disabled={loading}
            >
              <Play aria-hidden="true" size={14} fill="currentColor" />
              Analyze
            </Button>
          </FormActions>
        </form>
      </section>
      <section className="intraday-panel intraday-report">
        <header className="intraday-panel-head">
          <div>
            <h2 id={`${id}-matrix`}>Intraday returns matrix (%)</h2>
            <p role="status">
              {result ? (
                <>
                  Imported <time dateTime={result.from}>{result.from}</time> –{" "}
                  <time dateTime={result.to}>{result.to}</time>
                  {` · ${result.interval_minutes}-minute cadence · ${result.bar_count} closes · ${result.observation_count} eligible intervals`}
                </>
              ) : loading ? (
                "Analyzing intraday closes…"
              ) : state.phase === "waiting" ? (
                "Updating after your edit…"
              ) : error ? (
                "Edit your inputs or select Analyze to retry."
              ) : (
                "Paste intraday closes to build the matrix automatically."
              )}
            </p>
          </div>
          {result && (
            <ul className="intraday-legend" aria-label="Mean return color key">
              <li className="intraday-negative">Negative</li>
              <li className="intraday-zero">Zero return</li>
              <li className="intraday-positive">Positive</li>
            </ul>
          )}
        </header>
        {result && (
          <>
            <div
              className="intraday-scroll"
              tabIndex={0}
              role="region"
              aria-labelledby={`${id}-matrix`}
              aria-describedby={`${id}-counts`}
            >
              <table className="intraday-table">
                <caption className="sr-only">
                  Mean returns by weekday and bar close
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Weekday</th>
                    {result.slots.map((time) => (
                      <th scope="col" key={time}>
                        {time}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {weekdays.map((day, index) => (
                    <tr key={day}>
                      <th scope="row">{day}</th>
                      {result.slots.map((time) => {
                        const cell = cells.get(`${index}:${time}`);
                        const mean = cell?.mean_return ?? null;
                        const count = `n=${cell?.count ?? 0}`;
                        const value = mean === null ? "—" : formatReturn(mean);
                        const detail =
                          mean !== null
                            ? `${value} mean return`
                            : cell
                              ? "unavailable (below minimum samples)"
                              : "unobserved";
                        const label = `${day} ${time}, ${detail}, ${count}`;
                        const color =
                          mean === null
                            ? "unavailable"
                            : mean === 0
                              ? "zero"
                              : mean > 0
                                ? "positive"
                                : "negative";
                        return (
                          <td key={time} aria-label={label} title={label}>
                            <span className={`intraday-cell intraday-${color}`}>
                              <strong>{value}</strong>
                              <small>{count}</small>
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p id={`${id}-counts`} className="intraday-note">
              Mean return is shown for at least {result.min_count} observations
              per cell. A dash means unavailable; <code>n=0</code> means
              unobserved.
            </p>
            <p className="intraday-note">
              Columns use ending bar-close times from the CSV. Gaps, overnight
              intervals, and pairs that cross an offset change are excluded.
            </p>
          </>
        )}
      </section>
    </div>
  );
}
