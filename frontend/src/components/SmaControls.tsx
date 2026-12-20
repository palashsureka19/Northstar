import { Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { FormEvent } from "react";

import { benchmarkRerunHint, presetStart, type SmaDraft } from "./sma-draft";
import BenchmarkField from "./BenchmarkField";
import { markets, marketDay, type Market } from "../market";
import {
  ControlGroup,
  ControlField,
  NumberField,
  FormActions,
} from "./ConfigControls";
import { isHosted } from "../hosting";

export function RangePresets({
  selected,
  onSelect,
}: {
  selected: string;
  onSelect: (label: string, years: number | null) => void;
}) {
  return (
    <div className="quick-ranges" role="group" aria-label="Date presets">
      {(
        [
          ["1Y", 1],
          ["3Y", 3],
          ["5Y", 5],
          ["Max", null],
        ] as const
      ).map(([label, years]) => (
        <button
          key={label}
          type="button"
          aria-pressed={selected === label}
          onClick={() => onSelect(label, years)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function SourceToggle({
  csv,
  onProvider,
  onCsv,
}: {
  csv: boolean;
  onProvider: () => void;
  onCsv: () => void;
}) {
  return (
    <div className="source-switch" role="group" aria-label="Price data source">
      <button type="button" aria-pressed={!csv} onClick={onProvider}>
        Provider
      </button>
      <button
        type="button"
        aria-pressed={csv}
        aria-haspopup="dialog"
        onClick={onCsv}
      >
        Paste CSV
      </button>
    </div>
  );
}

type Props = {
  market: Market;
  currency: string;
  draft: SmaDraft;
  update: (patch: Partial<SmaDraft>) => void;
  onPaste: (target: "primary" | "benchmark") => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  loading: boolean;
  error: string;
  replayNote: string;
};
export default function SmaControls({
  market,
  currency,
  draft,
  update,
  onPaste,
  onSubmit,
  loading,
  error,
  replayNote,
}: Props) {
  const today = marketDay(market);
  const imported = draft.source === "csv";
  const csvLabel =
    imported ||
    Boolean(draft.benchmarkCsv) ||
    draft.savedBenchmarkSource === "csv";
  const hint = benchmarkRerunHint(draft);
  const savedReferenceNote = hint
    ? `${draft.savedBenchmarkSource === "csv" ? "Paste the saved comparison’s benchmark CSV again in Advanced settings" : hint}, or `
    : draft.useBenchmark && imported && draft.savedBenchmarkSource === "primary"
      ? `Saved reference reuses ${draft.benchmarkTicker} prices from the primary CSV. `
      : "";
  return (
    <section className="config-card sma-config" aria-labelledby="sma-title">
      <div className="config-head">
        <div className="config-title">
          <h1 id="sma-title">SMA crossover</h1>
          <p>
            Trend following backtest ·{" "}
            {imported ? "Daily closes from CSV" : "Provider daily closes"}
          </p>
        </div>
        <SourceToggle
          csv={imported}
          onProvider={() => update({ source: "provider", range: "" })}
          onCsv={() => onPaste("primary")}
        />
      </div>
      <form className="sma-form control-form" onSubmit={onSubmit}>
        <ControlGroup title="Instrument & sample" className="sma-sample">
          <ControlField
            htmlFor="sma-ticker"
            label="Primary ticker"
            size="ticker"
          >
            <Input
              id="sma-ticker"
              list="market-tickers"
              value={draft.ticker}
              onChange={(event) =>
                update({ ticker: event.target.value.toUpperCase() })
              }
              maxLength={20}
              required
            />
            <button
              type="button"
              className="market-preset"
              onClick={() =>
                update({
                  ticker: markets[market].tickers[0],
                  benchmarkTicker: markets[market].benchmark,
                  savedBenchmarkSource: null,
                })
              }
            >
              Use {markets[market].label} ticker preset
            </button>
          </ControlField>
          <div className="field control-field--wide">
            <span className="control-label">Range preset</span>
            <RangePresets
              selected={draft.range}
              onSelect={(range, years) => {
                const start = presetStart(
                  draft.end,
                  years,
                  imported ? draft.csv : "",
                );
                if (start) update({ start, range });
              }}
            />
          </div>
          <div className="date-fields">
            <ControlField htmlFor="sma-start" label="Start date" size="date">
              <Input
                id="sma-start"
                type="date"
                value={draft.start}
                max={draft.end || today}
                onChange={(event) =>
                  update({ start: event.target.value, range: "" })
                }
                required
              />
            </ControlField>
            <ControlField htmlFor="sma-end" label="End date" size="date">
              <Input
                id="sma-end"
                type="date"
                value={draft.end}
                min={draft.start || undefined}
                max={today}
                onChange={(event) =>
                  update({ end: event.target.value, range: "" })
                }
                required
              />
            </ControlField>
          </div>
        </ControlGroup>
        <ControlGroup title="Signal & execution" className="sma-execution">
          <NumberField
            name="sma-fast"
            label="Fast SMA"
            min={1}
            value={draft.fast}
            onChange={(event) => update({ fast: event.target.value })}
          />
          <NumberField
            name="sma-slow"
            label="Slow SMA"
            min={2}
            value={draft.slow}
            onChange={(event) => update({ slow: event.target.value })}
          />
          <NumberField
            name="sma-capital"
            fieldSize="wide"
            label={`Capital (${currency === "INR" ? "₹" : currency === "USD" ? "$" : currency})`}
            min={1}
            max={1e9}
            step="any"
            value={draft.capital}
            onChange={(event) => update({ capital: event.target.value })}
          />
          <NumberField
            name="sma-slippage"
            label="Slip (bps)"
            min={0}
            max={1000}
            step="any"
            value={draft.slippage}
            onChange={(event) => update({ slippage: event.target.value })}
          />
        </ControlGroup>
        <details className="advanced-fields sma-advanced">
          <summary>Advanced settings</summary>
          <div className="advanced-grid">
            <NumberField
              name="sma-fee"
              label="Commission (bps)"
              required={false}
              min={0}
              max={1000}
              step="any"
              value={draft.fee}
              onChange={(event) => update({ fee: event.target.value })}
            />
            <BenchmarkField
              enabled={draft.useBenchmark}
              onEnabledChange={(useBenchmark) => update({ useBenchmark })}
              ticker={
                csvLabel ? draft.benchmarkCsvTicker : draft.benchmarkTicker
              }
              csvLabel={csvLabel}
              onTickerChange={(value) =>
                update(
                  csvLabel
                    ? { benchmarkCsvTicker: value }
                    : { benchmarkTicker: value, savedBenchmarkSource: null },
                )
              }
              help={
                draft.benchmarkCsv
                  ? "Blank uses a generic label for the attached CSV. Use Remove CSV to detach it and clear its ticker."
                  : csvLabel
                    ? "Optional label for the benchmark CSV. No provider lookup for the benchmark."
                    : "Uncheck to keep only primary buy-and-hold."
              }
            />
            <div className="sma-advanced-actions">
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-haspopup="dialog"
                disabled={!draft.useBenchmark}
                onClick={() => onPaste("benchmark")}
              >
                {draft.benchmarkCsv
                  ? "Replace benchmark CSV"
                  : "Paste benchmark CSV"}
              </Button>
              {draft.benchmarkCsv && (
                <button
                  type="button"
                  onClick={() =>
                    update({
                      useBenchmark: false,
                      benchmarkCsv: "",
                      benchmarkTicker: "",
                      benchmarkCsvTicker: "",
                      savedBenchmarkSource: null,
                    })
                  }
                >
                  Remove CSV
                </button>
              )}
              <label>
                <input
                  type="checkbox"
                  checked={draft.includeGrid}
                  onChange={(event) =>
                    update({ includeGrid: event.target.checked })
                  }
                />{" "}
                Include sensitivity grid
              </label>
            </div>
          </div>
        </details>
        <FormActions>
          <span className="form-note">
            {imported
              ? draft.csv
                ? isHosted
                  ? "CSV applied · sent on run"
                  : "CSV applied · stays local"
                : "Paste daily data before running"
              : "Costs are per side · Max starts in 2020"}
          </span>
          <Button className="sma-run" type="submit" disabled={loading}>
            <Play aria-hidden="true" size={14} fill="currentColor" />
            {loading ? "Running…" : "Run analysis"}
          </Button>
        </FormActions>
        {savedReferenceNote && (
          <p className="replay-note">
            {savedReferenceNote}
            <button
              type="button"
              onClick={() =>
                update({
                  useBenchmark: false,
                  benchmarkTicker: "",
                  benchmarkCsvTicker: "",
                  savedBenchmarkSource: null,
                })
              }
            >
              Clear saved reference
            </button>
            .
          </p>
        )}
        {replayNote && (
          <p className="replay-note" role="status">
            {replayNote}
          </p>
        )}
        {error && (
          <p className="error-box" role="alert">
            {error}
          </p>
        )}
      </form>
    </section>
  );
}
