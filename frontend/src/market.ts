import { createContext, useContext, useMemo } from "react";

export type Market = "IN" | "US";
export type MarketMetadata = {
  market?: Market;
  currency?: string;
  source?: string;
  provider?: string;
  fallback?: boolean;
  stale?: boolean;
  price_basis?: string;
  price_basis_by_symbol?: Record<string, string>;
  as_of?: string;
  fetched_at?: string;
};
export const markets = {
  IN: {
    label: "India (NSE)",
    currency: "INR",
    symbol: "₹",
    zone: "Asia/Kolkata",
    tickers: ["RELIANCE", "TCS", "INFY", "HDFCBANK"],
    benchmark: "NIFTY50",
  },
  US: {
    label: "United States",
    currency: "USD",
    symbol: "$",
    zone: "America/New_York",
    tickers: ["AAPL", "MSFT", "GOOGL", "NVDA"],
    benchmark: "SPY",
  },
} as const;
export function readMarket(): Market {
  const shared = new URLSearchParams(location.search).get("market");
  if (shared === "IN" || shared === "US") return shared;
  try {
    return localStorage.getItem("northstar.market") === "US" ? "US" : "IN";
  } catch {
    return "IN";
  }
}
export function marketDay(market: Market) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: markets[market].zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
export function readCurrency() {
  const value = new URLSearchParams(location.search).get("currency");
  return value && /^[A-Z]{3}$/.test(value)
    ? value
    : markets[readMarket()].currency;
}
export function resultCurrency(metadata?: MarketMetadata) {
  if (metadata?.currency && /^[A-Z]{3}$/.test(metadata.currency))
    return metadata.currency;
  return metadata?.market === "IN" || metadata?.market === "US"
    ? markets[metadata.market].currency
    : "USD";
}
export const CurrencyContext = createContext("USD");
export function useMoney() {
  const currency = useContext(CurrencyContext);
  return useMemo(() => {
    const format = (digits: number) => (value: number) =>
      Number.isFinite(value)
        ? new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
            style: "currency",
            currency,
            minimumFractionDigits: Math.min(2, digits),
            maximumFractionDigits: digits,
          }).format(value)
        : "—";
    const money = (value: number) =>
      Number.isFinite(value)
        ? new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
            style: "currency",
            currency,
            maximumFractionDigits: 2,
          }).format(value)
        : "—";
    return {
      money,
      money2: format(2),
      priceMoney: format(4),
      signedMoney: (value: number) =>
        `${value > 0 ? "+" : ""}${format(2)(value)}`,
      currency,
      symbol: currency === "INR" ? "₹" : currency === "USD" ? "$" : currency,
    };
  }, [currency]);
}
