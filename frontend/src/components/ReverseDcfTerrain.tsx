import { useEffect, useState } from "react";
import { reverseDcf, type DcfInputs } from "../reverseDcf";
import ResearchSurface from "./ResearchSurface";
import "./reverse-dcf.css";
import { ControlField, ControlGroup } from "./ConfigControls";
import { Input } from "./ui/input";
import { Button } from "./ui/button";

const crore = 1e7;
const original: DcfInputs = {
  revenue: 153670 * crore,
  margin: 31747 / 153670,
  tax: 0.25,
  salesToCapital: 2,
  wacc: 0.12,
  terminalGrowth: 0.04,
  terminalRoic: 0.2,
  netDebt: -30646 * crore,
  shares: 4139950635,
};
const money = (v: number) =>
  new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(v);
const labels: Record<keyof DcfInputs, string> = {
  revenue: "Annual revenue",
  margin: "Base EBIT margin",
  tax: "Tax rate",
  salesToCapital: "Sales to capital",
  wacc: "WACC",
  terminalGrowth: "Terminal growth",
  terminalRoic: "Terminal ROIC",
  netDebt: "Net debt",
  shares: "Shares outstanding",
};

function DecimalField({
  label,
  value,
  onChange,
  unit = "",
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  unit?: string;
}) {
  const [draft, setDraft] = useState<string>();
  const id = `dcf-${label.replaceAll(" ", "-")}`;
  return (
    <ControlField label={label} unit={unit} htmlFor={id}>
      <Input
        id={id}
        inputMode="decimal"
        value={draft ?? (Number.isFinite(value) ? money(value) : "")}
        onChange={(e) => {
          const text = e.target.value.replaceAll(",", "");
          if (!/^-?\d*(\.\d{0,2})?$/.test(text)) return;
          setDraft(text);
          onChange(
            text === "" || text === "-" || text === "." ? NaN : Number(text),
          );
        }}
        onBlur={() => setDraft(undefined)}
      />
    </ControlField>
  );
}

export default function ReverseDcfTerrain() {
  const [inputs, setInputs] = useState(original);
  const [reference, setReference] = useState(1498.8);
  const [point, setPoint] = useState({ x: 10, y: 20 });
  const [ticker, setTicker] = useState("RELIANCE");
  const [lookup, setLookup] = useState("");
  const [loading, setLoading] = useState(false);
  const [lookupError, setLookupError] = useState(false);
  const [loadedSource, setLoadedSource] = useState("");
  const [loadedOriginal, setLoadedOriginal] = useState<DcfInputs>();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    void loadStock();
  }, []); // Initial lookup keeps the cited offline example on failure.
  async function loadStock() {
    setLoading(true);
    setLookup("");
    setLookupError(false);
    try {
      const response = await fetch("/api/yahoo-fundamentals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticker: ticker.trim(),
          market: "IN",
          mode: "dcf",
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Stock lookup failed.");
      const d = data.dcf;
      if (
        !d ||
        d.currency !== "INR" ||
        ![d.revenue, d.ebit, d.net_debt, d.shares, d.reference_price].every(
          Number.isFinite,
        )
      )
        throw new Error(
          "Required annual INR inputs are unavailable. Enter them manually.",
        );
      setInputs((current) => ({
        ...current,
        revenue: d.revenue,
        margin: d.ebit / d.revenue,
        netDebt: d.net_debt,
        shares: d.shares,
      }));
      setReference(d.reference_price);
      setLoadedOriginal({
        ...inputs,
        revenue: d.revenue,
        margin: d.ebit / d.revenue,
        netDebt: d.net_debt,
        shares: d.shares,
      });
      setLoadedSource(
        `${data.name || ticker.toUpperCase()} · annual period ${d.annual_date} · balance sheet ${d.balance_sheet_date} · reference ${d.reference_date} · ${data.source || "Yahoo Finance"}. ${(data.warnings || []).join(" ")}`,
      );
      setLookup(
        "Annual inputs loaded. Illustrative forecast assumptions retained.",
      );
    } catch (e) {
      setLookupError(true);
      setLookup(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }
  let error = "";
  let result: ReturnType<typeof reverseDcf> | undefined;
  const cells: { x: number; y: number; z: number; detail: string }[] = [];
  try {
    if (!Number.isFinite(reference) || reference <= 0)
      throw new Error("Reference price must be positive and finite.");
    for (let margin = 10; margin <= 35; margin += 2.5)
      for (let growth = 0; growth <= 40; growth += 2) {
        const value = reverseDcf(inputs, growth / 100, margin / 100).value;
        cells.push({
          x: growth,
          y: margin,
          z: value,
          detail: `Gap to reference ₹${money(value - reference)}`,
        });
      }
    result = reverseDcf(inputs, point.x / 100, point.y / 100);
  } catch (e) {
    error = String(e instanceof Error ? e.message : e);
  }
  const row = cells.filter((c) => c.y === point.y);
  const crossing = row
    .slice(1)
    .findIndex((c, i) => (row[i].z - reference) * (c.z - reference) <= 0);
  const implied =
    crossing >= 0 && row[crossing + 1].z !== row[crossing].z
      ? row[crossing].x +
        ((reference - row[crossing].z) /
          (row[crossing + 1].z - row[crossing].z)) *
          2
      : undefined;
  return (
    <section
      className="config-card reverse-dcf"
      aria-label="Reverse DCF Terrain"
    >
      <header className="config-head">
        <div className="config-title">
          <h2>Reverse DCF Terrain</h2>
          <p>Annual cash flows · India</p>
        </div>
      </header>

      <p>Assumptions explorer · not a price target or trading signal.</p>
      {loading && (
        <p role="status">
          Loading annual stock inputs… Cited Infosys example shown until loading
          succeeds.
        </p>
      )}
      {lookup && (
        <p role={lookupError ? "alert" : "status"}>
          {lookup}
          {lookupError &&
            " Inputs unchanged; the initial offline example is Infosys FY2024."}
        </p>
      )}
      <ControlGroup title="Company & valuation">
        <ControlField label="NSE ticker" htmlFor="dcf-ticker" size="ticker">
          <Input
            id="dcf-ticker"
            value={ticker}
            onChange={(e) => setTicker(e.target.value)}
          />
        </ControlField>
        {(["revenue", "margin"] as (keyof DcfInputs)[]).map((key) => {
          const unit =
            key === "revenue" || key === "netDebt"
              ? crore
              : key === "shares"
                ? crore
                : [
                      "margin",
                      "tax",
                      "wacc",
                      "terminalGrowth",
                      "terminalRoic",
                    ].includes(key)
                  ? 0.01
                  : 1;
          return (
            <DecimalField
              key={key}
              label={labels[key]}
              unit={unit === crore ? "crore" : unit === 0.01 ? "%" : "ratio"}
              value={inputs[key] / unit}
              onChange={(v) => setInputs({ ...inputs, [key]: v * unit })}
            />
          );
        })}
        <DecimalField
          label="Reference price"
          unit="₹"
          value={reference}
          onChange={setReference}
        />
        <DecimalField
          label="WACC"
          unit="%"
          value={inputs.wacc * 100}
          onChange={(v) => setInputs({ ...inputs, wacc: v / 100 })}
        />
        <Button
          type="button"
          disabled={loading}
          onClick={() => void loadStock()}
        >
          {loading ? "Loading…" : "Load annual inputs"}
        </Button>
      </ControlGroup>
      <details className="dcf-advanced">
        <summary>Advanced settings</summary>
        <ControlGroup title="Capital & terminal assumptions">
          {(
            [
              "netDebt",
              "shares",
              "tax",
              "salesToCapital",
              "terminalGrowth",
              "terminalRoic",
            ] as (keyof DcfInputs)[]
          ).map((key) => {
            const unit =
              key === "netDebt" || key === "shares"
                ? crore
                : key === "salesToCapital"
                  ? 1
                  : 0.01;
            return (
              <DecimalField
                key={key}
                label={labels[key]}
                unit={unit === crore ? "crore" : unit === 1 ? "ratio" : "%"}
                value={inputs[key] / unit}
                onChange={(v) => setInputs({ ...inputs, [key]: v * unit })}
              />
            );
          })}
          <label>
            WACC %
            <input
              aria-label="WACC slider"
              type="range"
              min="5"
              max="25"
              step=".1"
              value={inputs.wacc * 100}
              onChange={(e) =>
                setInputs({ ...inputs, wacc: Number(e.target.value) / 100 })
              }
            />
          </label>
        </ControlGroup>
      </details>
      {!error && (
        <p className="dcf-answer" role="status">
          {implied === undefined
            ? "No match in this range"
            : `At a ${point.y}% margin, this reference implies approximately ${money(implied)}% annual revenue growth.`}
        </p>
      )}
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <>
          <ResearchSurface
            title="Reverse DCF Terrain"
            xLabel="Five-year annual revenue growth %"
            yLabel="Year-five EBIT margin %"
            zLabel="Implied ₹ per share"
            cells={cells}
            formatZ={(v) => `₹${money(v)}`}
            selected={point}
            onSelect={(x, y) => setPoint({ x, y })}
            reference={reference}
            zBounds={[-1000, 12000]}
          />
          <p>
            Fixed vertical scale: −₹1,000 to ₹12,000 per share. Values outside
            this display range remain in the table.
          </p>
          {result && (
            <>
              <h3>
                Selected: {point.x}% growth · {point.y}% margin · ₹
                {money(result.value)} per share
              </h3>
              <div style={{ overflowX: "auto" }}>
                <table>
                  <caption>Five-year forecast · ₹ crore</caption>
                  <thead>
                    <tr>
                      {[
                        "Year",
                        "Revenue",
                        "EBIT margin",
                        "EBIT",
                        "NOPAT",
                        "Reinvestment",
                        "FCFF",
                        "PV FCFF",
                      ].map((s) => (
                        <th key={s}>{s}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.years.map((y) => (
                      <tr key={y.year}>
                        {[
                          y.year,
                          money(y.revenue / crore),
                          `${money(y.margin * 100)}%`,
                          ...[
                            y.ebit,
                            y.nopat,
                            y.reinvestment,
                            y.fcff,
                            y.pv,
                          ].map((v) => money(v / crore)),
                        ].map((v, i) => (
                          <td key={i}>{v}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p>
                Terminal reinvestment:{" "}
                {money(result.terminalReinvestmentRate * 100)}%. Terminal FCFF ₹
                {money(result.terminalFcff / crore)} crore.
              </p>
              <p>
                Enterprise bridge (₹ crore): forecast PV{" "}
                {money(result.forecastPv / crore)} + terminal PV{" "}
                {money(result.terminalPv / crore)} = EV{" "}
                {money(result.enterprise / crore)} − net debt{" "}
                {money(inputs.netDebt / crore)} = equity{" "}
                {money(result.equity / crore)}. Divide by{" "}
                {money(inputs.shares / crore)} crore shares = ₹
                {money(result.value)} per share.
              </p>
            </>
          )}
        </>
      )}
      <details>
        <summary>Example sources and original inputs</summary>
        <p>
          Infosys (NSE: INFY), consolidated year ended 31 March 2024: revenue
          ₹153,670 crore; operating profit ₹31,747 crore; base EBIT margin{" "}
          {money(original.margin * 100)}%.{" "}
          <a href="https://www.infosys.com/investors/reports-filings/annual-report/annual/documents/infosys-ar-24.pdf#page=338">
            FY2024 annual report, function-wise consolidated profit and loss
          </a>
          .
        </p>
        <p>
          Reference ₹1,498.80: issuer-reported NSE monthly high for July 2023,
          not a daily close or current quote.{" "}
          <a href="https://www.infosys.com/investors/reports-filings/quarterly-results/2023-2024/q2/documents/q2-2024.pdf#page=5">
            Issuer Q2 FY2024 report, PDF page 5
          </a>
          . This retrospective illustration uses later FY2024 accounts; it is
          not a historical investment test.
        </p>
        <p>
          Shares: 4,139,950,635, net of treasury shares, at 31 March 2024.{" "}
          <a href="https://www.infosys.com/investors/reports-filings/quarterly-results/2023-2024/q4/documents/consolidated/consol-fy24-q4-and-12m-finstatement.pdf#page=24">
            Consolidated equity reconciliation, PDF page 24
          </a>
          . Ordinary equity share basis, including ADS underlying shares; no
          split or bonus adjustment between the reference period and accounts.{" "}
          <a href="https://www.infosys.com/investors/shareholder-services/faqs.html">
            Issuer capital history
          </a>
          .
        </p>
        <p>
          Simplified net debt = lease liabilities ₹8,359 crore minus cash and
          investments ₹39,005 crore = −₹30,646 crore. Treating all these
          investments as excess cash is illustrative. See FY2024 annual report
          consolidated lease liabilities (PDF page 320) and highlights (PDF page
          15). Tax 25%, sales-to-capital 2, WACC 12%, terminal growth 4% and
          terminal ROIC 20% are illustrative assumptions, not forecasts. The
          model omits other equity claims and future dilution.
        </p>
        <p>
          Original revenue ₹153,670 crore; base margin{" "}
          {money(original.margin * 100)}%; net debt −₹30,646 crore; shares 414
          crore; reference ₹1,498.80 (July 2023 monthly high). These original
          values remain visible after edits.
        </p>
      </details>
      {loadedSource && (
        <details>
          <summary>Loaded stock source & original values</summary>
          <p>{loadedSource}</p>
          {loadedOriginal && (
            <dl>
              {(Object.keys(loadedOriginal) as (keyof DcfInputs)[]).map(
                (key) => (
                  <div key={key}>
                    <dt>{labels[key]}</dt>
                    <dd>
                      {money(
                        loadedOriginal[key] /
                          (["revenue", "netDebt", "shares"].includes(key)
                            ? crore
                            : key === "salesToCapital"
                              ? 1
                              : 0.01),
                      )}{" "}
                      {["revenue", "netDebt", "shares"].includes(key)
                        ? "crore"
                        : key === "salesToCapital"
                          ? "ratio"
                          : "%"}
                    </dd>
                  </div>
                ),
              )}
            </dl>
          )}
          <p>
            Original loaded values remain visible after edits. Forecast
            assumptions are illustrative.
          </p>
        </details>
      )}
    </section>
  );
}
