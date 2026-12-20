import { markets, type MarketMetadata } from "../market";
export function DataLabels({ metadata }: { metadata: MarketMetadata }) {
  const providers: Record<string, string> = {
    yfinance: "Yahoo Finance",
    twelve_data: "Twelve Data",
    csv: "CSV",
  };
  const bases: Record<string, string> = {
    split_and_dividend_adjusted_close: "Adjusted close",
    price_index_close: "Price index",
    per_symbol: "Per-instrument basis",
    as_imported: "As imported",
  };
  return (
    <div className="data-labels" aria-label="Data provenance">
      {(metadata.market === "IN" || metadata.market === "US") && (
        <span>{markets[metadata.market].label}</span>
      )}
      {metadata.currency && <span>{metadata.currency}</span>}
      {(metadata.provider || metadata.source) && (
        <span title={metadata.source}>
          Source:{" "}
          {(metadata.provider && providers[metadata.provider]) ||
            metadata.source ||
            metadata.provider}
        </span>
      )}
      {metadata.fallback === true && <span>Fallback data</span>}
      {metadata.stale === true && (
        <span title={metadata.fetched_at}>Stale data</span>
      )}
      {metadata.price_basis && (
        <span
          title={
            metadata.price_basis_by_symbol
              ? Object.entries(metadata.price_basis_by_symbol)
                  .map(
                    ([symbol, basis]) => `${symbol}: ${bases[basis] || basis}`,
                  )
                  .join("; ")
              : undefined
          }
        >
          Price basis: {bases[metadata.price_basis] || metadata.price_basis}
        </span>
      )}
      {metadata.as_of && <span>As of {metadata.as_of}</span>}
    </div>
  );
}
