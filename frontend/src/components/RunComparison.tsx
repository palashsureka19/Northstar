import type { RefObject } from "react";
import { AlertTriangle } from "lucide-react";
import {
  buildComparisonRows,
  comparisonWarnings,
  type ComparisonEntry,
} from "./run-comparison";

type Props = {
  entries: ComparisonEntry[];
  headingRef: RefObject<HTMLHeadingElement | null>;
};

export default function RunComparison({ entries, headingRef }: Props) {
  const warnings = comparisonWarnings(entries);
  const rows = buildComparisonRows(entries);
  return (
    <div className="run-comparison">
      <div className="comparison-heading">
        <h2 ref={headingRef} tabIndex={-1}>Saved run comparison</h2>
        <p>Recorded results, not a new backtest. No universal winner is implied.</p>
      </div>
      {warnings.length > 0 && (
        <div className="comparison-notices">
          <h3><AlertTriangle size={14} aria-hidden="true" /> Check before comparing</h3>
          <ul>{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
        </div>
      )}
      <p className="comparison-data-note">
        Matching settings do not prove identical underlying data, especially for CSV imports.
        Missing values were not recorded, not assumed to be zero.
      </p>
      <p id="comparison-scroll-hint" className="comparison-scroll-hint">
        Scroll the table to inspect all runs and settings. Row and column headers stay visible.
      </p>
      <div
        className="comparison-table-scroll"
        role="region"
        aria-label="Comparison table scroll area"
        aria-describedby="comparison-scroll-hint"
        tabIndex={0}
      >
        <table className="comparison-table">
          <caption className="sr-only">Saved backtest comparison</caption>
          <thead>
            <tr>
              <th scope="col">Metric / setting</th>
              {entries.map(({ id, run }) => (
                <th scope="col" key={id}>
                  <span>{run.ticker}</span>
                  <small>Run #{id}</small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ key, label, values }) => (
              <tr key={key}>
                <th scope="row">{label}</th>
                {values.map((value, index) => (
                  <td key={entries[index].id} className={value === "Not recorded" ? "comparison-unrecorded" : undefined}>
                    {value}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
