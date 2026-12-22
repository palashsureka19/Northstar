import { useEffect, useState, type ReactNode } from "react";
import { ArrowUpRight, Clock3, RefreshCw } from "lucide-react";
import "./market-watch.css";
import CorrelationGalaxy from "./components/CorrelationGalaxy";

type Snapshot = {
  as_of_ist: string;
  regular_session_window: boolean;
  session_note: string;
};

const indiaIndices = [
  { name: "Nifty 50", symbol: "NSE:NIFTY", detail: "Large-cap benchmark" },
  { name: "Sensex", symbol: "BSE:SENSEX", detail: "BSE blue-chip index" },
  { name: "Nifty Bank", symbol: "NSE:BANKNIFTY", detail: "Banking benchmark" },
];
const indiaMarkets = "https://www.tradingview.com/markets/stocks-india";
const ist = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  dateStyle: "medium",
  timeStyle: "short",
});

function SourceLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="market-source" href={href} target="_blank" rel="noreferrer">
      {children} <ArrowUpRight size={13} aria-hidden="true" />
    </a>
  );
}

export default function MarketWatch() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const request = new AbortController();
    fetch("/api/market-watch", { signal: request.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Market status is unavailable");
        const data = (await response.json()) as Snapshot;
        if (
          typeof data.regular_session_window !== "boolean" ||
          !Number.isFinite(Date.parse(data.as_of_ist))
        ) {
          throw new Error("Market status is unavailable");
        }
        if (!request.signal.aborted) setSnapshot(data);
      })
      .catch(() => {
        if (!request.signal.aborted) setError("Market status is unavailable");
      })
      .finally(() => {
        if (!request.signal.aborted) setLoading(false);
      });
    return () => request.abort();
  }, [refresh]);

  return (
    <div className="market-stack">
      <header className="market-intro">
        <div className="market-intro-title">
          <h1>India market watch</h1>
          <div role="status" className="market-session-status">
            {snapshot ? (
              <span
                className="market-status"
                data-regular={snapshot.regular_session_window}
              >
                <Clock3 size={12} aria-hidden="true" />
                <span>
                  {snapshot.regular_session_window
                    ? "Within regular NSE hours"
                    : "Outside regular NSE hours"}
                </span>
                <time dateTime={snapshot.as_of_ist}>
                  {ist.format(new Date(snapshot.as_of_ist))} IST
                </time>
              </span>
            ) : (
              !error && (
                <span className="market-note">
                  Checking the NSE session window…
                </span>
              )
            )}
          </div>
        </div>
        <button
          type="button"
          className="market-refresh"
          disabled={loading}
          onClick={() => {
            setError("");
            setLoading(true);
            setRefresh((value) => value + 1);
          }}
        >
          <RefreshCw size={14} aria-hidden="true" />{" "}
          {loading ? "Checking status…" : "Refresh status"}
        </button>
        {snapshot && (
          <p className="market-note market-session-note">
            {snapshot.session_note}
          </p>
        )}
        {error && (
          <p className="market-error" role="alert">
            {error}
            {snapshot
              ? ". Showing the last checked session window."
              : ". Try Refresh status again."}
          </p>
        )}
      </header>

      <CorrelationGalaxy />

      <ul className="market-indices" aria-label="India index watchlist">
        {indiaIndices.map(({ name, symbol, detail }) => (
          <li className="market-index" key={symbol}>
            <div>
              <strong>{name}</strong>
              <code>{symbol}</code>
            </div>
            <span className="market-note">{detail}</span>
            <SourceLink
              href={`https://www.tradingview.com/symbols/${symbol.replace(":", "-")}/`}
            >
              Open {name} chart
            </SourceLink>
          </li>
        ))}
      </ul>

      <div className="market-split">
        <section>
          <h2>Nifty 50 Sector Heatmap</h2>
          <p className="market-note">
            Explore Nifty 50 constituents by sector. The heatmap opens on
            TradingView.
          </p>
          <div className="market-links">
            <SourceLink href="https://www.tradingview.com/heatmap/stock/?color=change&dataset=NIFTY50&group=sector">
              Open full India heatmap
            </SourceLink>
            <SourceLink href={`${indiaMarkets}/sectorandindustry-sector/`}>
              Browse India sectors
            </SourceLink>
          </div>
        </section>
        <section>
          <h2>India market movers</h2>
          <p className="market-note">
            See the day’s largest moves in Indian stocks.
          </p>
          <div className="market-links">
            <SourceLink href={`${indiaMarkets}/market-movers-gainers/`}>
              India gainers
            </SourceLink>
            <SourceLink href={`${indiaMarkets}/market-movers-losers/`}>
              India losers
            </SourceLink>
          </div>
        </section>
        <section>
          <h2>India indices and news</h2>
          <div className="market-links">
            <SourceLink href="https://www.tradingview.com/markets/indices/quotes-india/">
              Open India indices on TradingView
            </SourceLink>
            <SourceLink href="https://www.tradingview.com/symbols/NSE-NIFTY/news/">
              Open Nifty news on TradingView
            </SourceLink>
          </div>
        </section>
        <section>
          <h2>FII / DII Cash Market Activity</h2>
          <p className="market-note">
            <strong>Unavailable.</strong> This workspace does not receive
            institutional flow data.
          </p>
        </section>
      </div>
      <p className="market-note">
        The clock is computed by the server; all charts and quotes open on
        TradingView and may be delayed.
      </p>
    </div>
  );
}
