import { DataLabels } from "./components/DataLabels";
import {
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
  type RefObject,
} from "react";
import {
  Activity,
  ArrowLeftRight,
  ArrowUpRight,
  Calculator,
  CalendarClock,
  CandlestickChart,
  ChartNoAxesCombined,
  ChartPie,
  ChevronDown,
  Clock3,
  Globe,
  History,
  Layers,
  LayoutDashboard,
  Menu,
  Play,
  Search,
  Share2,
  Sigma,
  Sparkles,
  TrendingUp,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import ResearchDashboard from "./components/ResearchDashboard";
import type {
  EventPoint,
  TimeOverlay,
  TimePoint,
} from "./components/TimeSeriesChart";
import type { OptionScenario } from "./components/OptionsChart";
import {
  benchmarkRerunHint,
  initialSma,
  presetStart,
  type SmaDraft,
} from "./components/sma-draft";
import SmaControls, {
  RangePresets,
  SourceToggle,
} from "./components/SmaControls";
import type { SmaRun } from "./components/SmaReport";
import RunComparison from "./components/RunComparison";
import type { ComparisonEntry } from "./components/run-comparison";
import "./components/run-comparison.css";
import BenchmarkField from "./components/BenchmarkField";
import WorkspaceActions from "./components/WorkspaceActions";
import type { ShareReport } from "./components/share-summary";
import { isHosted } from "./hosting";
import {
  listBrowserRuns,
  readBrowserRun,
  saveBrowserRun,
  type HistorySummary,
} from "./components/browser-history";
import {
  CurrencyContext,
  markets,
  marketDay,
  readMarket,
  readCurrency,
  resultCurrency,
  useMoney,
  type Market,
  type MarketMetadata,
} from "./market";
import {
  ControlGroup,
  ControlField,
  NumberField,
  FormActions,
} from "./components/ConfigControls";
import "./App.css";
import "./config-controls.css";

const MarketWatch = lazy(() => import("./MarketWatch"));
const CorrelationGalaxy = lazy(
  () => import("./components/CorrelationGalaxy"),
);
const FrontierChart = lazy(() => import("./components/FrontierChart"));
const IntradayMap = lazy(() => import("./components/IntradayMap"));
const ResearchPanels = lazy(() => import("./components/ResearchPanels"));
const TimeSeriesChart = lazy(() => import("./components/TimeSeriesChart"));
const OptionsChart = lazy(() => import("./components/OptionsChart"));
const SmaReport = lazy(() => import("./components/SmaReport"));
import ResearchSurface from "./components/ResearchSurface";
import ReverseDcfTerrain from "./components/ReverseDcfTerrain";

type RiskMetrics = {
  closed_trades: number;
  win_rate: number | null;
  risk_reward: number | null;
  sharpe: number | null;
  sortino: number | null;
  beta: number | null;
  treynor: number | null;
};
type Comparison = {
  label: string;
  total_return: number;
  equity?: { date: string; value: number }[];
};
type Analysis = Record<string, unknown>;
type Strategy =
  | "dashboard"
  | "market_watch"
  | "correlation_galaxy"
  | "sma"
  | "monte_carlo"
  | "markov"
  | "efficient_frontier"
  | "pairs"
  | "graham"
  | "dcf"
  | "graham_strategy"
  | "option_pricing"
  | "momentum_trading"
  | "trend_following"
  | "mean_reversion"
  | "breakout_trading"
  | "market_making"
  | "intraday_seasonality";

const researchBenchmarkDefaults = {
  enabled: true,
  ticker: initialSma.benchmarkTicker,
  csvTicker: "",
};
const dailyLookbacks: Partial<Record<Strategy, number>> = {
  momentum_trading: 20,
  trend_following: 50,
  mean_reversion: 20,
  breakout_trading: 20,
};
const apiKinds: Partial<Record<Strategy, string>> = {
  markov: "markov_regimes",
  pairs: "pairs_trading",
  graham: "graham_valuation",
};

const strategies: { id: Strategy; name: string; description: string }[] = [
  {
    id: "dashboard",
    name: "Research dashboard",
    description: "Featured workspaces and latest results",
  },
  {
    id: "market_watch",
    name: "India market watch",
    description: "Today’s market and sectors",
  },
  {
    id: "correlation_galaxy",
    name: "Correlation Galaxy",
    description: "Historical correlations between selected stocks",
  },
  {
    id: "intraday_seasonality",
    name: "Intraday Seasonality",
    description: "Returns by weekday and bar close",
  },
  {
    id: "markov",
    name: "Market regimes",
    description: "Volatility state transitions",
  },
  { id: "sma", name: "SMA crossover", description: "Trend following backtest" },
  {
    id: "monte_carlo",
    name: "Monte Carlo",
    description: "Return paths and downside risk",
  },
  {
    id: "efficient_frontier",
    name: "Efficient frontier",
    description: "Two asset allocations",
  },
  { id: "pairs", name: "Pairs trading", description: "Spread mean reversion" },
  {
    id: "momentum_trading",
    name: "Momentum Trading",
    description: "Trade on the sign of the trailing return",
  },
  {
    id: "trend_following",
    name: "Trend Following",
    description: "Hold above the rolling average",
  },
  {
    id: "mean_reversion",
    name: "Mean Reversion",
    description: "Buy a dip below the rolling mean and exit on recovery",
  },
  {
    id: "breakout_trading",
    name: "Breakout Trading",
    description: "Trade breaks of the prior closing range",
  },
  {
    id: "market_making",
    name: "Market Making",
    description: "Synthetic simulation, not a historical backtest",
  },
  {
    id: "graham",
    name: "Graham valuation",
    description: "Earnings based estimate",
  },
  {
    id: "dcf",
    name: "Reverse DCF",
    description: "Growth and margin implied by a reference price",
  },
  {
    id: "graham_strategy",
    name: "Graham paper strategy",
    description: "Fixed-value historical simulation",
  },
  {
    id: "option_pricing",
    name: "Options pricing",
    description: "Black-Scholes-Merton European model",
  },
];
const strategyGroups: { title: string; ids: Strategy[] }[] = [
  { title: "Overview", ids: ["dashboard"] },
  {
    title: "Market & regimes",
    ids: [
      "market_watch",
      "correlation_galaxy",
      "markov",
      "intraday_seasonality",
    ],
  },
  {
    title: "Portfolio & quant",
    ids: ["sma", "monte_carlo", "efficient_frontier", "pairs"],
  },
  {
    title: "Trading strategies",
    ids: [
      "momentum_trading",
      "trend_following",
      "mean_reversion",
      "breakout_trading",
      "market_making",
    ],
  },
  {
    title: "Valuation & derivatives",
    ids: ["dcf", "graham", "graham_strategy", "option_pricing"],
  },
];
const strategyIcons: Record<Strategy, LucideIcon> = {
  dashboard: LayoutDashboard,
  market_watch: Globe,
  correlation_galaxy: Share2,
  intraday_seasonality: CalendarClock,
  markov: Activity,
  sma: CandlestickChart,
  monte_carlo: Sparkles,
  efficient_frontier: ChartPie,
  pairs: ArrowLeftRight,
  graham: Calculator,
  dcf: Calculator,
  graham_strategy: Layers,
  option_pricing: Sigma,
  momentum_trading: ArrowUpRight,
  trend_following: ChartNoAxesCombined,
  mean_reversion: Activity,
  breakout_trading: CandlestickChart,
  market_making: ArrowLeftRight,
};
const percent = (n: number) =>
  Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : "—";
const valueOf = (v: unknown) =>
  typeof v === "number"
    ? v.toLocaleString("en-US", { maximumFractionDigits: 3 })
    : String(v ?? "—");
const comparisonColors = ["#60a5fa", "#fbbf24", "#c084fc"];
const pairLevels = [
  { price: -2, title: "Long -2\u03c3", color: "#5CE1A6" },
  { price: 0, title: "Flat", color: "#64748B" },
  { price: 2, title: "Short +2\u03c3", color: "#fbbf24" },
];
const sigma = (value: number) =>
  Number.isFinite(value) ? `${value.toFixed(2)}\u03c3` : "—";
const comparisonOverlays = (comparisons: Comparison[] = []): TimeOverlay[] =>
  comparisons.flatMap((item, index) =>
    item.equity
      ? [
          {
            name: item.label,
            color: comparisonColors[index % comparisonColors.length],
            points: item.equity,
          },
        ]
      : [],
  );

type CsvTarget = "primary" | "benchmark";
type ResearchResponse = MarketMetadata & {
  result: Analysis;
  symbols?: string[];
};
type Fundamentals = {
  name: string;
  currency?: string;
  source: string;
  trailing_eps?: number | null;
  forward_eps?: number | null;
  forward_eps_growth_percent?: number | null;
  market_price?: number | null;
};
const initialGraham = {
  eps: "5",
  growth: "5",
  yield: "4.4",
  marketPrice: "90",
};
const workspacePath = (id: Strategy) =>
  id === "correlation_galaxy" ? "/correlation-galaxy" : `/?workspace=${id}`;
const workspaceLocation = (id: Strategy, query: string) => {
  const path = workspacePath(id);
  return `${path}${path.includes("?") ? "&" : "?"}${query}`;
};
function readWorkspace(): Strategy {
  const path = window.location.pathname.replace(/\/+$/, "");
  if (path === "/correlation-galaxy") return "correlation_galaxy";
  const id = new URLSearchParams(window.location.search).get("workspace");
  return strategies.find((item) => item.id === id)?.id ?? "dashboard";
}

async function api<T>(
  path: string,
  body?: Record<string, unknown>,
): Promise<T> {
  const response = await fetch(
    path,
    body && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  const data = await response.json().catch(() => null);
  if (!response.ok || data == null)
    throw new Error(
      typeof data?.error === "string"
        ? data.error
        : "Request failed. Try again.",
    );
  return data as T;
}
const errorMessage = (cause: unknown, fallback: string) =>
  cause instanceof Error ? cause.message : fallback;

function App() {
  const [market, setMarket] = useState(readMarket);
  const [smaMarket, setSmaMarket] = useState(readMarket);
  const [researchMarket, setResearchMarket] = useState(readMarket);
  const [draftCurrency, setDraftCurrency] = useState(readCurrency);
  const context = {
    ...markets[market],
    currency: draftCurrency,
    symbol:
      draftCurrency === "INR"
        ? "₹"
        : draftCurrency === "USD"
          ? "$"
          : draftCurrency,
  };
  const todayInMarket = marketDay(market);
  const [strategy, setStrategy] = useState(readWorkspace);
  const [sma, setSma] = useState<SmaDraft>(() => ({
    ...initialSma,
    ticker: markets[readMarket()].tickers[0],
    benchmarkTicker: markets[readMarket()].benchmark,
    end: marketDay(readMarket()),
  }));
  const [run, setRun] = useState<SmaRun | null>(null);
  const [replayNote, setReplayNote] = useState("");
  const [analysis, setAnalysis] = useState<ResearchResponse | null>(null);
  const [intradayReport, setIntradayReport] = useState<
    ShareReport | undefined
  >();
  const [analysisInputs, setAnalysisInputs] = useState<
    Record<string, FormDataEntryValue>
  >({});
  const [analysisCsv, setAnalysisCsv] = useState("");
  const [useAnalysisCsv, setUseAnalysisCsv] = useState(false);
  const [selectedRange, setSelectedRange] = useState("Max");
  const [ticker, setTicker] = useState<string>(
    () => markets[readMarket()].tickers[0],
  );
  const [pairsTicker2, setPairsTicker2] = useState<string>(
    () => markets[readMarket()].tickers[1],
  );
  const [researchBenchmark, setResearchBenchmark] = useState(() => ({
    ...researchBenchmarkDefaults,
    ticker: markets[readMarket()].benchmark as string,
  }));
  const [grahamInputs, setGrahamInputs] = useState(initialGraham);
  const [yahooLookup, setYahooLookup] = useState("");
  const [saved, setSaved] = useState<HistorySummary[]>([]);
  const [historyStatus, setHistoryStatus] = useState<
    "loading" | "ready" | "error"
  >("loading");
  const [detail, setDetail] = useState<{
    id: number;
    loading: boolean;
    error?: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [csvTarget, setCsvTarget] = useState<CsvTarget>("primary");
  const [csvDraft, setCsvDraft] = useState("");
  const [csvError, setCsvError] = useState("");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [workspacesOpen, setWorkspacesOpen] = useState(false);
  const workspacesToggle = useRef<HTMLButtonElement>(null);
  const resultsRef = useRef<HTMLElement>(null);
  const historyDialog = useRef<HTMLDialogElement>(null);
  const csvDialog = useRef<HTMLDialogElement>(null);
  const csvField = useRef<HTMLTextAreaElement>(null);
  const paletteDialog = useRef<HTMLDialogElement>(null);
  const submission = useRef(0);
  const historyListRequest = useRef(0);
  const historyDetailRequest = useRef(0);
  const yahooRequest = useRef(0);
  function changeMarket(value: Market) {
    setMarket(value);
    setDraftCurrency(markets[value].currency);
    yahooRequest.current += 1;
    setYahooLookup("");
    try {
      localStorage.setItem("northstar.market", value);
    } catch {
      /* Session choice still works without storage. */
    }
  }

  const selected = strategies.find((item) => item.id === strategy)!;
  const dailyLookback = dailyLookbacks[strategy];
  const isMarketMaking = strategy === "market_making";
  const supportsCsv =
    dailyLookback !== undefined ||
    ["markov", "monte_carlo", "graham_strategy"].includes(strategy);
  const isMultiAsset =
    strategy === "pairs" || strategy === "efficient_frontier";
  const supportsBenchmark = supportsCsv || isMultiAsset;
  const benchmarkTicker = useAnalysisCsv
    ? researchBenchmark.csvTicker
    : researchBenchmark.ticker;
  const showDatePresets = ["markov", "monte_carlo", "pairs"].includes(strategy);
  const panelKind =
    strategy === "markov" || strategy === "monte_carlo" || strategy === "graham"
      ? strategy
      : null;
  const hasFundamentals =
    strategy === "graham" || strategy === "graham_strategy";
  const intrinsicEstimate =
    Number(grahamInputs.yield) > 0 && grahamInputs.eps && grahamInputs.growth
      ? (Number(grahamInputs.eps) *
          (8.5 + 2 * Number(grahamInputs.growth)) *
          4.4) /
        Number(grahamInputs.yield)
      : NaN;

  const updateSma = (patch: Partial<SmaDraft>) => {
    if (patch.ticker !== undefined && patch.benchmarkTicker !== undefined)
      setSmaMarket(market);
    setSma((current) => ({ ...current, ...patch }));
    setError("");
  };

  function loadHistory() {
    const request = ++historyListRequest.current;
    const history = isHosted
      ? listBrowserRuns()
      : api<HistorySummary[]>("/api/runs");
    return history
      .then((items) => {
        if (request === historyListRequest.current) {
          setSaved(items);
          setHistoryStatus("ready");
        }
      })
      .catch(() => {
        if (request === historyListRequest.current) setHistoryStatus("error");
      });
  }
  useEffect(() => {
    void loadHistory();
  }, []);

  function invalidateWorkspaceRequests() {
    submission.current += 1;
    historyDetailRequest.current += 1;
    yahooRequest.current += 1;
    setLoading(false);
  }

  function selectWorkspace(id: Strategy, recordNavigation = true) {
    if (workspacesOpen)
      workspacesToggle.current?.focus({ preventScroll: true });
    setWorkspacesOpen(false);
    if (id === strategy) return;
    if (recordNavigation)
      window.history.pushState(
        null,
        "",
        workspaceLocation(id, `market=${market}&currency=${draftCurrency}`),
      );
    invalidateWorkspaceRequests();
    setIntradayReport(undefined);
    setStrategy(id);
    setAnalysis(null);
    setAnalysisCsv("");
    setUseAnalysisCsv(false);
    setResearchBenchmark({
      ...researchBenchmarkDefaults,
      ticker: markets[researchMarket].benchmark,
    });
    setSelectedRange("Max");
    setGrahamInputs(initialGraham);
    setError("");
    setYahooLookup("");
    window.scrollTo(0, 0);
  }

  const restoreWorkspace = useEffectEvent(() =>
    selectWorkspace(readWorkspace(), false),
  );
  useEffect(() => {
    const onPopState = () => restoreWorkspace();
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  function openHistory() {
    historyDetailRequest.current += 1;
    setDetail(null);
    historyDialog.current?.showModal();
  }

  async function loadSavedRun(item: HistorySummary) {
    const request = ++historyDetailRequest.current;
    const latestSubmission = submission.current;
    const current = () =>
      request === historyDetailRequest.current &&
      latestSubmission === submission.current &&
      historyDialog.current?.open;
    setDetail({ id: item.id, loading: true });
    try {
      const loaded = await (isHosted
        ? readBrowserRun(item.id)
        : api<SmaRun>(`/api/runs/${item.id}`));
      if (!current()) return;
      setMarket(loaded.market ?? (loaded.currency === "INR" ? "IN" : "US"));
      setDraftCurrency(resultCurrency(loaded));
      setSmaMarket(loaded.market ?? (loaded.currency === "INR" ? "IN" : "US"));
      const p = loaded.parameters;
      const source = loaded.source === "CSV import" ? "csv" : "provider";
      const csv =
        source === "csv" && loaded.result.price_series?.length
          ? `date,close\n${loaded.result.price_series.map((point) => `${point.date},${point.value}`).join("\n")}`
          : "";
      const savedBenchmarkSource = p?.benchmark_source ?? null;
      const benchmarkTicker = p?.benchmark_ticker ?? "";
      setSma({
        ticker: loaded.ticker,
        source,
        csv,
        fast: String(loaded.fast ?? ""),
        slow: String(loaded.slow ?? ""),
        start: p?.start ?? "",
        end: p?.end ?? "",
        capital: String(p?.capital ?? ""),
        fee: String(p?.fee ?? ""),
        slippage: String(p?.slippage ?? ""),
        useBenchmark: Boolean(p?.benchmark_source),
        benchmarkTicker: p?.benchmark_source === "csv" ? "" : benchmarkTicker,
        benchmarkCsvTicker: savedBenchmarkSource ? benchmarkTicker : "",
        benchmarkCsv: "",
        savedBenchmarkSource,
        includeGrid: Boolean(loaded.result.sensitivity),
        range: "",
      });
      const requested =
        p?.start && p?.end ? `${p.start} → ${p.end}` : "not recorded";
      const observed =
        loaded.from && loaded.to
          ? `${loaded.from} → ${loaded.to}`
          : "not recorded";
      setReplayNote(
        `Saved run #${item.id} · Requested: ${requested} · Observed closes: ${observed}${p ? "" : " · Legacy run: missing settings were not recorded. Enter them before rerunning."}`,
      );
      historyDialog.current?.close();
      invalidateWorkspaceRequests();
      if (strategy !== "sma")
        window.history.pushState(null, "", workspacePath("sma"));
      setIntradayReport(undefined);
      setStrategy("sma");
      setRun(loaded);
      setAnalysis(null);
      setError("");
      setWorkspacesOpen(false);
      window.scrollTo(0, 0);
    } catch (cause) {
      if (current())
        setDetail({
          id: item.id,
          loading: false,
          error: errorMessage(cause, "Saved run could not load."),
        });
    }
  }

  function editResearchDraft() {
    yahooRequest.current += 1;
    setYahooLookup("");
    setError("");
  }

  async function lookupFundamentals() {
    const request = ++yahooRequest.current;
    setYahooLookup("Looking up Yahoo Finance…");
    try {
      const result = await api<Fundamentals>("/api/yahoo-fundamentals", {
        ticker: ticker.trim(),
        market,
      });
      if (request !== yahooRequest.current) return;
      if (!result.currency || !/^[A-Z]{3}$/.test(result.currency))
        throw new Error(
          "Lookup currency unavailable. Enter assumptions manually.",
        );
      setDraftCurrency(result.currency);
      setGrahamInputs((current) => ({
        ...current,
        eps: Number.isFinite(result.trailing_eps)
          ? String(result.trailing_eps)
          : current.eps,
        growth: Number.isFinite(result.forward_eps_growth_percent)
          ? String(
              Math.max(0, Math.min(30, result.forward_eps_growth_percent!)),
            )
          : current.growth,
        marketPrice: Number.isFinite(result.market_price)
          ? String(result.market_price)
          : current.marketPrice,
      }));
      setYahooLookup(
        `${result.name} · ${result.currency || "currency unavailable"} · ${result.source}${result.forward_eps == null ? " · Forward EPS unavailable" : ` · Forward EPS ${result.forward_eps} (not a five-year forecast)`}`,
      );
    } catch (cause) {
      if (request === yahooRequest.current)
        setYahooLookup(errorMessage(cause, "Yahoo Finance lookup failed."));
    }
  }

  function openCsv(target: CsvTarget) {
    setCsvTarget(target);
    setCsvDraft(
      target === "benchmark"
        ? sma.benchmarkCsv
        : strategy === "sma"
          ? sma.csv
          : analysisCsv,
    );
    setCsvError("");
    csvDialog.current?.showModal();
    csvField.current?.focus();
  }

  function applyCsv(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!csvDraft.trim()) {
      setCsvError("Paste daily CSV with date and close columns.");
      return;
    }
    if (csvTarget === "benchmark")
      updateSma({
        useBenchmark: true,
        benchmarkCsv: csvDraft,
        savedBenchmarkSource: null,
      });
    else if (strategy === "sma")
      updateSma({ source: "csv", csv: csvDraft, range: "" });
    else {
      editResearchDraft();
      setAnalysisCsv(csvDraft);
      setUseAnalysisCsv(true);
      setSelectedRange("");
    }
    csvDialog.current?.close();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const request = ++submission.current;
    const form = event.currentTarget;
    yahooRequest.current += 1;
    setYahooLookup("");
    historyDetailRequest.current += 1;
    setDetail(null);
    setError("");
    setLoading(true);
    try {
      if (strategy === "sma") {
        if (smaMarket !== market)
          throw new Error(
            "Confirm the market for the entered tickers or choose a market ticker preset before running.",
          );
        const imported = sma.source === "csv";
        if (imported && !sma.csv.trim())
          throw new Error("Paste daily CSV before running.");
        const hint = benchmarkRerunHint(sma);
        if (hint)
          throw new Error(
            `${hint}, or clear the saved reference before running.`,
          );
        if (!sma.fee.trim())
          throw new Error(
            "Enter commission in Advanced settings before running.",
          );
        if (sma.start >= sma.end)
          throw new Error("Start date must be before end date.");
        if (Number(sma.fast) >= Number(sma.slow))
          throw new Error("Fast SMA must be shorter than slow SMA.");
        const ticker = sma.ticker.trim().toUpperCase();
        const benchmarkCsv = sma.useBenchmark ? sma.benchmarkCsv : "";
        const referenceTicker = benchmarkCsv
          ? sma.benchmarkCsvTicker
          : sma.useBenchmark &&
              (!imported || sma.savedBenchmarkSource === "primary")
            ? sma.benchmarkTicker
            : "";
        const result = await api<SmaRun>("/api/run", {
          market,
          currency: context.currency,
          ticker,
          start: sma.start,
          end: sma.end,
          fast: sma.fast,
          slow: sma.slow,
          capital: sma.capital,
          fee: sma.fee,
          slippage: sma.slippage,
          include_grid: sma.includeGrid,
          benchmark_ticker: referenceTicker.trim().toUpperCase(),
          ...(imported ? { csv: sma.csv } : {}),
          ...(benchmarkCsv ? { benchmark_csv: benchmarkCsv } : {}),
        });
        if (isHosted) {
          try {
            await saveBrowserRun(result);
          } catch {
            if (request === submission.current)
              setError(
                "Analysis completed, but browser storage did not save this run to History.",
              );
          }
        }
        void loadHistory();
        if (request !== submission.current) return;
        setRun(result);
        setReplayNote("");
      } else {
        if (
          strategy !== "option_pricing" &&
          !isMarketMaking &&
          researchMarket !== market
        )
          throw new Error(
            "Confirm the market for the entered tickers or choose a market ticker preset before running.",
          );
        const data = Object.fromEntries(new FormData(form));
        const second = String(data.second_ticker || "")
          .trim()
          .toUpperCase();
        const primary = String(data.ticker || "")
          .trim()
          .toUpperCase();
        const kind = apiKinds[strategy] ?? strategy;
        const body: Record<string, unknown> = {
          ...data,
          kind,
          market,
          currency: context.currency,
        };
        if ("ticker" in data) body.ticker = primary;
        if (second) body.tickers = [primary, second];
        if (supportsCsv && useAnalysisCsv) body.csv = analysisCsv;
        if (supportsBenchmark)
          body.benchmark_ticker = researchBenchmark.enabled
            ? benchmarkTicker.trim()
            : "";
        const result = await api<ResearchResponse>("/api/analyze", body);
        if (request !== submission.current) return;
        setAnalysis(
          strategy === "option_pricing" ||
            strategy === "graham" ||
            isMarketMaking
            ? { market, currency: context.currency, ...result }
            : result,
        );
        setAnalysisInputs(data);
      }
    } catch (cause) {
      if (request === submission.current)
        setError(
          errorMessage(cause, "Analysis could not be completed. Try again."),
        );
    } finally {
      if (request === submission.current) setLoading(false);
    }
  }
  useEffect(() => {
    if ((run || analysis) && window.matchMedia("(max-width: 767px)").matches)
      resultsRef.current?.focus({ preventScroll: true });
  }, [run, analysis]);

  const sharedMetadata =
    strategy === "dcf" ? undefined : strategy === "sma" ? run : analysis;
  const shareReport: ShareReport | undefined =
    strategy === "dcf"
      ? undefined
      : strategy === "sma" && run
        ? {
            facts: [
              `Ticker: ${run.ticker}`,
              `Source: ${run.source}`,
              run.fast != null && run.slow != null
                ? `SMA windows: ${run.fast} / ${run.slow} closes`
                : "SMA windows: not recorded",
              run.from && run.to
                ? `Observed dates: ${run.from} to ${run.to}`
                : "Observed dates: not recorded",
              ...(run.parameters
                ? [
                    `Requested dates: ${run.parameters.start} to ${run.parameters.end}`,
                    `Capital: ${new Intl.NumberFormat("en", { style: "currency", currency: resultCurrency(run) }).format(run.parameters.capital)}`,
                    `Costs per side: ${run.parameters.fee} bps commission + ${run.parameters.slippage} bps slippage`,
                    `Benchmark: ${run.parameters.benchmark_source ? run.parameters.benchmark_ticker || run.result.benchmark || "Benchmark CSV" : "Off"}`,
                  ]
                : ["Run settings: not recorded"]),
            ],
            result: run.result,
          }
        : strategy === "intraday_seasonality"
          ? intradayReport
          : analysis
            ? {
                facts: [
                  ...(analysis.symbols?.length
                    ? [`Symbols: ${analysis.symbols.join(", ")}`]
                    : []),
                  ...(analysis.source ? [`Source: ${analysis.source}`] : []),
                  ...(["start", "end"] as const).flatMap((key) =>
                    typeof analysisInputs[key] === "string" &&
                    /^\d{4}-\d{2}-\d{2}$/.test(analysisInputs[key])
                      ? [`Requested ${key}: ${analysisInputs[key]}`]
                      : [],
                  ),
                ],
                result: analysis.result,
              }
            : undefined;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-left">
          <button
            className="nav-toggle"
            type="button"
            aria-label={
              sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"
            }
            aria-controls="research-modules"
            aria-expanded={!sidebarCollapsed}
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          >
            <Menu size={16} />
          </button>
          <button
            className="brand"
            type="button"
            aria-label="Northstar home"
            onClick={() => selectWorkspace("dashboard")}
          >
            <span className="brand-mark">
              <TrendingUp size={15} strokeWidth={2.6} />
            </span>
            <span>Northstar</span>
          </button>
          <span className="current-workspace">{selected.name}</span>
        </div>
        <div className="topbar-actions">
          <label className="market-select">
            Market
            <select
              aria-label="Market"
              value={market}
              onChange={(event) => changeMarket(event.target.value as Market)}
            >
              <option value="IN">India (NSE)</option>
              <option value="US">United States</option>
            </select>
          </label>
          <button
            className="topbar-tool switch-button"
            type="button"
            aria-label="Switch workspace"
            aria-haspopup="dialog"
            title="Switch workspace (Ctrl or Command + K)"
            onClick={() => paletteDialog.current?.showModal()}
          >
            <Search size={16} aria-hidden="true" />
            <span>Switch</span>
          </button>
          <button
            className="topbar-tool"
            type="button"
            aria-label="History"
            aria-haspopup="dialog"
            title="History"
            onClick={openHistory}
          >
            <History size={16} aria-hidden="true" />
            <span>History</span>
          </button>
          <WorkspaceActions
            key={strategy}
            workspace={strategy}
            title={selected.name}
            href={
              new URL(
                workspaceLocation(
                  strategy,
                  `market=${sharedMetadata ? (sharedMetadata.market ?? (resultCurrency(sharedMetadata) === "INR" ? "IN" : "US")) : market}&currency=${sharedMetadata ? resultCurrency(sharedMetadata) : draftCurrency}`,
                ),
                window.location.origin,
              ).href
            }
            report={shareReport}
          />
        </div>
      </header>
      <div
        className={`workspace ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}
      >
        <aside className="sidebar">
          <div className="sidebar-heading">Workspaces</div>
          <button
            type="button"
            ref={workspacesToggle}
            className="mobile-workspaces"
            aria-expanded={workspacesOpen}
            aria-controls="research-modules"
            onClick={() => setWorkspacesOpen(!workspacesOpen)}
          >
            <span>Workspaces</span>
            <strong>{selected.name}</strong>
            <ChevronDown size={16} />
          </button>
          <nav
            id="research-modules"
            className="strategy-list"
            aria-label="Research modules"
          >
            {strategyGroups.map((group) => (
              <div
                className="strategy-group"
                key={group.title}
                role="group"
                aria-label={group.title}
              >
                {group.title !== "Overview" && (
                  <div className="group-label">{group.title}</div>
                )}
                {group.ids.map((id) => {
                  const item = strategies.find((entry) => entry.id === id)!,
                    Icon = strategyIcons[id];
                  return (
                    <button
                      key={id}
                      type="button"
                      title={item.name}
                      aria-label={item.name}
                      aria-current={strategy === id ? "page" : undefined}
                      className="strategy-item"
                      onClick={() => selectWorkspace(id)}
                    >
                      <Icon aria-hidden="true" size={15} />
                      <span className="strategy-copy">{item.name}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </aside>
        <main className="content-stack" id="main-content">
          <datalist id="market-tickers">
            {context.tickers.map((symbol) => (
              <option key={symbol} value={symbol} />
            ))}
          </datalist>
          <p className="market-context">
            {context.label} · {context.currency} ({context.symbol}) ·{" "}
            {context.zone} · {todayInMarket}
          </p>
          <Suspense
            fallback={
              <p className="history-empty" role="status">
                Opening workspace…
              </p>
            }
          >
            {strategy === "dashboard" ? (
              <ResearchDashboard
                latest={saved[0]}
                historyStatus={historyStatus}
                onSelect={selectWorkspace}
                onHistory={openHistory}
              />
            ) : strategy === "market_watch" ? (
              <MarketWatch />
            ) : strategy === "correlation_galaxy" ? (
              <div className="market-stack">
                <CorrelationGalaxy key={market} market={market} />
              </div>
            ) : strategy === "intraday_seasonality" ? (
              <IntradayMap onReportChange={setIntradayReport} />
            ) : strategy === "dcf" ? (
              <ReverseDcfTerrain />
            ) : strategy === "sma" ? (
              <>
                {smaMarket !== market && (
                  <p className="market-confirm">
                    Existing tickers were entered for {markets[smaMarket].label}
                    .{" "}
                    <button type="button" onClick={() => setSmaMarket(market)}>
                      Use entered tickers for {context.label}
                    </button>{" "}
                    or choose the ticker preset below.
                  </p>
                )}
                <SmaControls
                  currency={draftCurrency}
                  market={market}
                  draft={sma}
                  update={updateSma}
                  onPaste={openCsv}
                  onSubmit={submit}
                  loading={loading}
                  error={error}
                  replayNote={replayNote}
                />
                <section
                  className="sma-report-wrap"
                  ref={resultsRef}
                  tabIndex={-1}
                  aria-label="SMA crossover results"
                >
                  <CurrencyContext value={resultCurrency(run ?? undefined)}>
                    {run && <DataLabels metadata={run} />}
                    <SmaReport
                      run={run}
                      onApplyWindows={(fast, slow) =>
                        updateSma({ fast: String(fast), slow: String(slow) })
                      }
                    />
                  </CurrencyContext>
                </section>
              </>
            ) : (
              <>
                {researchMarket !== market &&
                  strategy !== "option_pricing" &&
                  !isMarketMaking && (
                    <p className="market-confirm">
                      Existing tickers were entered for{" "}
                      {markets[researchMarket].label}.{" "}
                      <button
                        type="button"
                        onClick={() => setResearchMarket(market)}
                      >
                        Use entered tickers for {context.label}
                      </button>{" "}
                      or choose the ticker preset below.
                    </p>
                  )}
                <Card className="config-card research-config">
                  <CardHeader className="config-head">
                    <div className="config-title">
                      <h1 id="research-title">{selected.name}</h1>
                      <CardDescription>{selected.description}</CardDescription>
                    </div>
                    {strategy === "graham" ? (
                      <span className="config-source">
                        Intrinsic estimate:{" "}
                        {new Intl.NumberFormat(
                          market === "IN" ? "en-IN" : "en-US",
                          { style: "currency", currency: context.currency },
                        ).format(intrinsicEstimate)}
                      </span>
                    ) : strategy === "option_pricing" ? (
                      <span className="config-source">
                        365-day calendar · Continuous yield q = 0%
                      </span>
                    ) : isMarketMaking ? (
                      <span className="config-source">
                        Offline · Seeded events
                      </span>
                    ) : supportsCsv ? (
                      <SourceToggle
                        csv={useAnalysisCsv}
                        onProvider={() => {
                          setUseAnalysisCsv(false);
                          editResearchDraft();
                        }}
                        onCsv={() => openCsv("primary")}
                      />
                    ) : null}
                  </CardHeader>
                  <CardContent>
                    <form
                      key={strategy}
                      aria-labelledby="research-title"
                      onSubmit={submit}
                      onChange={editResearchDraft}
                      className={`config-form control-form config-form-${strategy}`}
                    >
                      {strategy !== "option_pricing" && !isMarketMaking && (
                        <ControlGroup title="Instruments & sample">
                          <div className="field control-field--ticker">
                            <div className="field-label-row">
                              <Label htmlFor="ticker">Primary ticker</Label>
                              {hasFundamentals && (
                                <button
                                  type="button"
                                  className="lookup-button"
                                  onClick={() => void lookupFundamentals()}
                                >
                                  Lookup Yahoo
                                </button>
                              )}
                            </div>
                            <Input
                              list="market-tickers"
                              id="ticker"
                              name="ticker"
                              value={ticker}
                              onChange={(event) =>
                                setTicker(event.target.value.toUpperCase())
                              }
                              maxLength={20}
                              required
                            />
                            <button
                              type="button"
                              className="market-preset"
                              onClick={() => {
                                setResearchMarket(market);
                                setTicker(context.tickers[0]);
                                setPairsTicker2(context.tickers[1]);
                                setResearchBenchmark((current) => ({
                                  ...current,
                                  ticker: context.benchmark,
                                }));
                                editResearchDraft();
                              }}
                            >
                              Use {context.label} ticker preset
                            </button>
                          </div>
                          {isMultiAsset && (
                            <div className="field control-field--ticker">
                              <Label htmlFor="second_ticker">
                                Second ticker
                              </Label>
                              <div className="pair-input-row">
                                <Input
                                  list="market-tickers"
                                  id="second_ticker"
                                  name="second_ticker"
                                  value={pairsTicker2}
                                  onChange={(event) =>
                                    setPairsTicker2(
                                      event.target.value.toUpperCase(),
                                    )
                                  }
                                  maxLength={20}
                                  required
                                />
                                {strategy === "pairs" && (
                                  <button
                                    type="button"
                                    aria-label="Swap tickers"
                                    title="Swap tickers"
                                    onClick={() => {
                                      setTicker(pairsTicker2);
                                      setPairsTicker2(ticker);
                                      editResearchDraft();
                                    }}
                                  >
                                    <ArrowLeftRight size={14} />
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                          {strategy !== "graham" && (
                            <div className="date-fields">
                              <div className="field">
                                <Label htmlFor="start">Start date</Label>
                                <Input
                                  id="start"
                                  name="start"
                                  type="date"
                                  defaultValue="2020-01-01"
                                  max={todayInMarket}
                                  required
                                />
                              </div>
                              <div className="field">
                                <Label htmlFor="end">End date</Label>
                                <Input
                                  id="end"
                                  name="end"
                                  type="date"
                                  defaultValue={todayInMarket}
                                  max={todayInMarket}
                                  required
                                />
                              </div>
                            </div>
                          )}
                        </ControlGroup>
                      )}
                      {supportsBenchmark && (
                        <ControlGroup title="Comparison">
                          <BenchmarkField
                            enabled={researchBenchmark.enabled}
                            ticker={benchmarkTicker}
                            onEnabledChange={(enabled) =>
                              setResearchBenchmark((current) => ({
                                ...current,
                                enabled,
                              }))
                            }
                            onTickerChange={(value) =>
                              setResearchBenchmark((current) => ({
                                ...current,
                                [useAnalysisCsv ? "csvTicker" : "ticker"]:
                                  value,
                              }))
                            }
                            help={
                              useAnalysisCsv
                                ? "Enter a ticker to use Twelve Data. Leave blank to stay offline."
                                : dailyLookback !== undefined
                                  ? "Must cover the first and last closes of the backtest."
                                  : undefined
                            }
                          />
                        </ControlGroup>
                      )}
                      {dailyLookback !== undefined && (
                        <ControlGroup title="Signal & execution">
                          <NumberField
                            name="lookback"
                            label="Lookback"
                            unit="daily closes"
                            min={2}
                            max={500}
                            defaultValue={dailyLookback}
                          />
                          {strategy === "mean_reversion" && (
                            <NumberField
                              name="threshold_percent"
                              label="Entry discount"
                              unit="% below mean"
                              min={0.01}
                              max={50}
                              step="any"
                              defaultValue={3}
                            />
                          )}
                          <NumberField
                            name="fee"
                            label="Commission"
                            unit="bps per side"
                            min={0}
                            max={1000}
                            step="any"
                            defaultValue={5}
                          />
                          <NumberField
                            name="slippage"
                            label="Slippage"
                            unit="bps per side"
                            min={0}
                            max={1000}
                            step="any"
                            defaultValue={5}
                          />
                          <div className="field control-field--wide">
                            <Label htmlFor="vol_target_percent">
                              Volatility target{" "}
                              <span className="unit">
                                % annualized · blank = off
                              </span>
                            </Label>
                            <Input
                              id="vol_target_percent"
                              name="vol_target_percent"
                              type="number"
                              min={1}
                              max={500}
                              step="any"
                              placeholder="Off"
                            />
                          </div>
                        </ControlGroup>
                      )}
                      {isMarketMaking && (
                        <ControlGroup title="Simulation & execution">
                          <NumberField
                            name="events"
                            label="Event count"
                            min={10}
                            max={1000}
                            defaultValue={250}
                          />
                          <NumberField
                            name="seed"
                            label="Random seed"
                            min={0}
                            max={4294967295}
                            defaultValue={42}
                          />
                          <NumberField
                            name="spread_bps"
                            label="Quoted spread"
                            unit="bps, full width"
                            min={1}
                            max={500}
                            step="any"
                            defaultValue={20}
                          />
                          <NumberField
                            name="max_inventory"
                            label="Inventory cap"
                            unit="shares"
                            min={1}
                            max={50}
                            defaultValue={10}
                          />
                          <NumberField
                            name="fee"
                            label="Commission"
                            unit="bps per fill"
                            min={0}
                            max={100}
                            step="any"
                            defaultValue={5}
                          />
                        </ControlGroup>
                      )}
                      {strategy === "monte_carlo" && (
                        <ControlGroup title="Simulation">
                          <NumberField
                            name="paths"
                            label="Simulated paths"
                            min={100}
                            max={1000}
                            defaultValue={1000}
                          />
                          <NumberField
                            name="horizon"
                            label="Horizon"
                            unit="sessions"
                            min={5}
                            max={252}
                            defaultValue={252}
                          />
                        </ControlGroup>
                      )}
                      {hasFundamentals && (
                        <ControlGroup
                          title={
                            strategy === "graham"
                              ? "Valuation assumptions"
                              : "Valuation & execution"
                          }
                        >
                          {(
                            [
                              [
                                "eps",
                                "eps",
                                "Current EPS",
                                `${context.symbol} per share`,
                                0.01,
                                undefined,
                              ],
                              [
                                "growth",
                                "growth_percent",
                                "Growth estimate",
                                "% yearly",
                                0,
                                30,
                              ],
                              [
                                "yield",
                                "aaa_yield_percent",
                                "AAA bond yield",
                                "% yearly",
                                0.01,
                                undefined,
                              ],
                              ...(strategy === "graham"
                                ? [
                                    [
                                      "marketPrice",
                                      "market_price",
                                      "Market price",
                                      context.symbol,
                                      0.01,
                                      undefined,
                                    ] as const,
                                  ]
                                : []),
                            ] as const
                          ).map(([key, name, label, unit, min, max]) => (
                            <ControlField
                              key={name}
                              htmlFor={name}
                              label={label}
                              unit={unit}
                            >
                              <Input
                                id={name}
                                name={name}
                                type="number"
                                min={min}
                                max={max}
                                step="any"
                                required
                                value={grahamInputs[key]}
                                onChange={(event) =>
                                  setGrahamInputs((current) => ({
                                    ...current,
                                    [key]: event.target.value,
                                  }))
                                }
                              />
                            </ControlField>
                          ))}
                          {strategy === "graham_strategy" && (
                            <>
                              <NumberField
                                name="threshold_percent"
                                label="Buy discount"
                                unit="% below value"
                                min={0}
                                max={50}
                                step="any"
                                defaultValue={10}
                              />
                              <NumberField
                                name="fee"
                                label="Commission"
                                unit="bps per side"
                                min={0}
                                max={1000}
                                step="any"
                                defaultValue={5}
                              />
                              <NumberField
                                name="slippage"
                                label="Slippage"
                                unit="bps per side"
                                min={0}
                                max={1000}
                                step="any"
                                defaultValue={5}
                              />
                            </>
                          )}
                          <p className="config-note">
                            Current EPS and growth are assumptions. Yahoo
                            forward EPS is not a five-year forecast.
                          </p>
                          {yahooLookup && (
                            <p className="config-note" role="status">
                              {yahooLookup}
                            </p>
                          )}
                        </ControlGroup>
                      )}
                      {strategy === "option_pricing" && (
                        <>
                          <ControlGroup title="Contract">
                            <NumberField
                              name="spot"
                              label="Spot price"
                              unit={context.symbol}
                              min={0.01}
                              step="any"
                              defaultValue={100}
                            />
                            <NumberField
                              name="strike"
                              label="Strike price"
                              unit={context.symbol}
                              min={0.01}
                              step="any"
                              defaultValue={100}
                            />
                            <NumberField
                              name="days_to_expiry"
                              label="Days to expiry"
                              min={1}
                              max={3650}
                              defaultValue={30}
                            />
                            <div className="field control-field--wide">
                              <Label htmlFor="premium_paid">
                                Premium paid{" "}
                                <span className="unit">
                                  {context.symbol}/share · blank = model price
                                </span>
                              </Label>
                              <Input
                                id="premium_paid"
                                name="premium_paid"
                                type="number"
                                min={0}
                                step="any"
                                placeholder="Model price"
                              />
                            </div>
                            <input
                              type="hidden"
                              name="dividend_yield_percent"
                              value="0"
                            />
                            <input
                              type="hidden"
                              name="option_type"
                              value="call"
                            />
                          </ControlGroup>
                          <ControlGroup title="Model assumptions">
                            <NumberField
                              name="volatility_percent"
                              label="Volatility"
                              unit="%"
                              min={0.01}
                              max={500}
                              step="any"
                              defaultValue={25}
                            />
                            <div className="field">
                              <Label htmlFor="risk_free_rate_percent">
                                Risk-free rate <span className="unit">%</span>
                              </Label>
                              <Input
                                id="risk_free_rate_percent"
                                name="risk_free_rate_percent"
                                type="number"
                                step="any"
                                defaultValue="4.5"
                                required
                              />
                            </div>
                          </ControlGroup>
                        </>
                      )}
                      {error && (
                        <p role="alert" className="error-box">
                          {error}
                        </p>
                      )}
                      <FormActions>
                        <div className="form-context">
                          {showDatePresets && (
                            <RangePresets
                              selected={selectedRange}
                              onSelect={(label, years) => {
                                const form = document
                                  .getElementById("start")
                                  ?.closest("form");
                                const start = form?.elements.namedItem("start"),
                                  end = form?.elements.namedItem("end");
                                if (
                                  !(start instanceof HTMLInputElement) ||
                                  !(end instanceof HTMLInputElement)
                                )
                                  return;
                                const next = presetStart(
                                  end.value,
                                  years,
                                  useAnalysisCsv ? analysisCsv : "",
                                );
                                if (next) {
                                  start.value = next;
                                  setSelectedRange(label);
                                  editResearchDraft();
                                }
                              }}
                            />
                          )}
                          {(strategy === "graham_strategy" ||
                            isMarketMaking ||
                            useAnalysisCsv) && (
                            <span className="form-note">
                              {strategy === "graham_strategy"
                                ? "Fixed valuation applied to historical prices."
                                : isMarketMaking
                                  ? "Seeded simulation"
                                  : isHosted
                                    ? "CSV applied"
                                    : "CSV applied · local"}
                            </span>
                          )}
                        </div>
                        <Button type="submit" disabled={loading}>
                          <Play size={14} fill="currentColor" />
                          {loading
                            ? "Running…"
                            : strategy === "option_pricing"
                              ? "Recalculate"
                              : isMarketMaking
                                ? "Run simulation"
                                : "Run analysis"}
                        </Button>
                      </FormActions>
                    </form>
                  </CardContent>
                </Card>
                {analysis ? (
                  <CurrencyContext value={resultCurrency(analysis)}>
                    <section
                      className={
                        panelKind ? "research-results-shell" : "analysis-card"
                      }
                      ref={resultsRef}
                      tabIndex={-1}
                      aria-label={`${selected.name} results`}
                    >
                      <DataLabels metadata={analysis} />
                      {panelKind ? (
                        <ResearchPanels
                          kind={panelKind}
                          data={analysis.result}
                          symbols={analysis.symbols ?? []}
                          inputs={analysisInputs}
                        />
                      ) : (
                        <AnalysisView
                          data={analysis.result}
                          symbols={analysis.symbols ?? []}
                          inputs={analysisInputs}
                        />
                      )}
                      {analysis.result.vol_target ? (
                        <VolTargetCard data={analysis.result} />
                      ) : null}
                      {Array.isArray(analysis.result.comparisons) && (
                        <ComparisonCards
                          items={analysis.result.comparisons as Comparison[]}
                        />
                      )}
                    </section>
                  </CurrencyContext>
                ) : (
                  <p className="research-empty">
                    Set your inputs and run {selected.name.toLowerCase()} to see
                    its results.
                  </p>
                )}
              </>
            )}
          </Suspense>
        </main>
      </div>
      <HistoryDrawer
        dialogRef={historyDialog}
        saved={saved}
        status={historyStatus}
        detail={detail}
        onClose={() => {
          if (!historyDialog.current?.open) {
            historyDetailRequest.current += 1;
            setDetail(null);
          }
        }}
        onRetry={() => {
          setHistoryStatus("loading");
          void loadHistory();
        }}
        onLoad={(item) => void loadSavedRun(item)}
      />
      <dialog
        ref={csvDialog}
        className="workbench-dialog csv-dialog"
        aria-labelledby="csv-title"
        {...{ closedby: "any" }}
        onClick={dismissBackdrop}
      >
        <div className="dialog-head">
          <div>
            <h1 id="csv-title">
              {csvTarget === "benchmark"
                ? "Paste benchmark CSV"
                : "Paste price CSV"}
            </h1>
            <p>
              Daily <code>date,close</code> only, not OHLCV.
            </p>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Close paste dialog"
            onClick={() => csvDialog.current?.close()}
          >
            <X size={16} />
          </button>
        </div>
        <form onSubmit={applyCsv}>
          <Label htmlFor="csv-draft" className="sr-only">
            CSV with date and close columns
          </Label>
          <Textarea
            ref={csvField}
            id="csv-draft"
            rows={6}
            value={csvDraft}
            onChange={(event) => {
              setCsvDraft(event.target.value);
              setCsvError("");
            }}
            placeholder={"date,close\nYYYY-MM-DD,close"}
          />
          {csvError && (
            <p role="alert" className="error-box">
              {csvError}
            </p>
          )}
          <div className="dialog-footer">
            <span>
              {isHosted
                ? "CSV sent to the hosted API only on Run analysis"
                : "Stays local · Runs only when submitted"}
            </span>
            <div>
              <Button
                type="button"
                variant="secondary"
                onClick={() => csvDialog.current?.close()}
              >
                Cancel
              </Button>
              <Button type="submit">Use pasted CSV</Button>
            </div>
          </div>
        </form>
      </dialog>
      <CommandPalette dialogRef={paletteDialog} onSelect={selectWorkspace} />
    </div>
  );
}

function dismissBackdrop(event: MouseEvent<HTMLDialogElement>) {
  const dialog = event.currentTarget;
  if ("closedBy" in HTMLDialogElement.prototype || event.target !== dialog)
    return;
  const { left, right, top, bottom } = dialog.getBoundingClientRect();
  if (
    event.clientX < left ||
    event.clientX > right ||
    event.clientY < top ||
    event.clientY > bottom
  )
    dialog.close();
}

function HistoryDrawer({
  dialogRef,
  saved,
  status,
  detail,
  onClose,
  onRetry,
  onLoad,
}: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  saved: HistorySummary[];
  status: "loading" | "ready" | "error";
  detail: { id: number; loading: boolean; error?: string } | null;
  onClose: () => void;
  onRetry: () => void;
  onLoad: (item: HistorySummary) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"All" | "Gains" | "Losses">("All");
  const [groupDuplicates, setGroupDuplicates] = useState(true);
  const [compareMode, setCompareMode] = useState(false);
  const [selected, setSelected] = useState<HistorySummary[]>([]);
  const [comparison, setComparison] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; entries: ComparisonEntry[] }
    | null
  >(null);
  const comparisonRequest = useRef(0);
  const compareButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const comparisonHeading = useRef<HTMLHeadingElement>(null);
  const comparisonStatus = comparison?.status;
  useEffect(() => {
    if (!dialogRef.current?.open) return;
    if (comparisonStatus === "ready") comparisonHeading.current?.focus();
    else if (comparisonStatus) backButton.current?.focus();
    else compareButton.current?.focus();
  }, [compareMode, comparisonStatus, dialogRef]);

  function resetComparison() {
    comparisonRequest.current += 1;
    setCompareMode(false);
    setSelected([]);
    setComparison(null);
  }

  async function compareSelected() {
    if (selected.length < 2 || selected.length > 4) return;
    const request = ++comparisonRequest.current;
    setComparison({ status: "loading" });
    try {
      const entries = await Promise.all(
        selected.map(async (item): Promise<ComparisonEntry> => {
          try {
            const run = await (isHosted
              ? readBrowserRun(item.id)
              : api<SmaRun>(`/api/runs/${item.id}`));
            if (!run?.result?.metrics || typeof run.ticker !== "string")
              throw new Error("The saved snapshot is incomplete.");
            return { id: item.id, created: item.created, run };
          } catch (cause) {
            throw new Error(
              `Run #${item.id} (${item.ticker}) could not load. ${cause instanceof Error ? cause.message : "Try again."}`,
            );
          }
        }),
      );
      if (request === comparisonRequest.current && dialogRef.current?.open)
        setComparison({ status: "ready", entries });
    } catch (cause) {
      if (request === comparisonRequest.current && dialogRef.current?.open)
        setComparison({
          status: "error",
          message: cause instanceof Error ? cause.message : "Comparison could not load.",
        });
    }
  }

  const items = useMemo(() => {
    const groups = new Map<string, { item: HistorySummary; count: number }>();
    for (const item of saved) {
      const ret = item.metrics.total_return;
      if (
        !item.ticker.toLowerCase().includes(query.trim().toLowerCase()) ||
        (filter === "Gains" && !(ret > 0)) ||
        (filter === "Losses" && !(ret < 0))
      )
        continue;
      const key = groupDuplicates && !compareMode
        ? JSON.stringify([item.ticker, item.source, item.metrics])
        : String(item.id);
      const group = groups.get(key);
      if (group) group.count += 1;
      else groups.set(key, { item, count: 1 });
    }
    return [...groups.values()];
  }, [saved, query, filter, groupDuplicates, compareMode]);
  const failedItem = detail?.error
    ? saved.find((item) => item.id === detail.id)
    : undefined;
  return (
    <dialog
      ref={dialogRef}
      className={`workbench-dialog history-drawer${comparison ? " history-comparison-wide" : ""}`}
      aria-labelledby="history-title"
      {...{ closedby: "any" }}
      onClick={dismissBackdrop}
      onClose={() => {
        resetComparison();
        onClose();
      }}
    >
      <div className="dialog-head">
        <div className="history-title">
          <h1 id="history-title">Simulation Run History</h1>
          <span>{saved.length} runs</span>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="Close history"
          onClick={() => dialogRef.current?.close()}
        >
          <X size={16} />
        </button>
      </div>
      {comparison ? (
        <>
          <div className="comparison-toolbar">
            <Button
              ref={backButton}
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                comparisonRequest.current += 1;
                setComparison(null);
              }}
            >
              Back to selection
            </Button>
            <span>{selected.length} saved runs · Read only</span>
          </div>
          {comparison.status === "ready" ? (
            <RunComparison entries={comparison.entries} headingRef={comparisonHeading} />
          ) : (
            <div className="comparison-feedback">
              <h2>Saved run comparison</h2>
              {comparison.status === "loading" ? (
                <p role="status">Loading saved snapshots… No prices are being fetched.</p>
              ) : (
                <>
                  <p className="drawer-error" role="alert">{comparison.message}</p>
                  <Button type="button" variant="outline" onClick={() => void compareSelected()}>
                    Retry comparison
                  </Button>
                </>
              )}
            </div>
          )}
        </>
      ) : (
        <>
      <p className="history-intro">
        {compareMode
          ? "Select 2–4 individual snapshots. Compare without rerunning or changing your current study."
          : isHosted
            ? "Saved in this browser on this site. Restore without fetching prices."
            : "Restore a saved snapshot without recalculating or fetching prices."}
      </p>
      <div className="history-comparison-actions">
        <Button
          ref={compareButton}
          type="button"
          variant="outline"
          size="sm"
          disabled={Boolean(detail?.loading)}
          onClick={() => {
            if (compareMode) resetComparison();
            else setCompareMode(true);
          }}
        >
          {compareMode ? "Cancel comparison" : "Compare runs"}
        </Button>
        {compareMode && (
          <span role="status" aria-atomic="true">{selected.length} of 4 selected</span>
        )}
      </div>
      <div className="history-filters">
        <Input
          autoFocus
          aria-label="Filter by ticker"
          type="search"
          placeholder="Filter by ticker…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <div className="history-filter-row">
          <div
            className="history-filter-chips"
            role="group"
            aria-label="Saved run returns"
          >
            {(["All", "Gains", "Losses"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
              >
                {value}
              </button>
            ))}
          </div>
          <label title="Group runs with matching ticker, source, and summary metrics">
            <input
              type="checkbox"
              checked={!compareMode && groupDuplicates}
              disabled={compareMode}
              onChange={(event) => setGroupDuplicates(event.target.checked)}
            />{" "}
            Group duplicates
          </label>
        </div>
      </div>
      {detail?.error && (
        <p className="drawer-error" role="alert">
          {detail.error}{" "}
          {failedItem && (
            <button type="button" onClick={() => onLoad(failedItem)}>
              Retry run
            </button>
          )}
        </p>
      )}
      <div className="history-drawer-list">
        {status === "error" ? (
          <p className="drawer-error" role="alert">
            History could not load.{" "}
            <button type="button" onClick={onRetry}>
              Retry
            </button>
          </p>
        ) : status === "loading" && !saved.length ? (
          <p className="history-empty" role="status">
            Loading saved runs…
          </p>
        ) : !items.length ? (
          <p className="history-empty">
            {saved.length
              ? "No simulations match these filters."
              : "No saved simulations yet."}
          </p>
        ) : (
          items.map(({ item, count }) => {
            const ret = item.metrics.total_return,
              pending = Boolean(detail?.loading && detail.id === item.id);
            return (
              <article
                className={`history-drawer-row${compareMode && selected.some((entry) => entry.id === item.id) ? " comparison-selected" : ""}`}
                key={item.id}
              >
                <div className="history-name">
                  <strong>
                    {item.ticker}{" "}
                    {count > 1 && (
                      <span className="duplicate-count">×{count} runs</span>
                    )}
                  </strong>
                  <small>
                    {item.source} · #{item.id}
                  </small>
                </div>
                <div className="history-row-result">
                  <strong className={ret > 0 ? "up" : ret < 0 ? "down" : ""}>
                    {ret > 0 ? "+" : ""}
                    {percent(ret)}
                  </strong>
                  <small>
                    <Clock3 size={10} />
                    {new Date(item.created).toLocaleDateString()}
                  </small>
                </div>
                {compareMode ? (
                  <label className="comparison-checkbox" htmlFor={`compare-run-${item.id}`}>
                    <input
                      id={`compare-run-${item.id}`}
                      type="checkbox"
                      aria-label={`Select ${item.ticker} run ${item.id}`}
                      aria-describedby="comparison-selection-hint"
                      checked={selected.some((entry) => entry.id === item.id)}
                      disabled={selected.length === 4 && !selected.some((entry) => entry.id === item.id)}
                      onChange={(event) => {
                        comparisonRequest.current += 1;
                        setSelected((current) => event.target.checked
                          ? current.length < 4 && !current.some((entry) => entry.id === item.id)
                            ? [...current, item]
                            : current
                          : current.filter((entry) => entry.id !== item.id));
                      }}
                    />
                  </label>
                ) : (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={pending}
                  aria-label={`Load ${item.ticker} run ${item.id}`}
                  onClick={() => onLoad(item)}
                >
                  {pending ? "Loading…" : "Load"}
                </Button>
                )}
              </article>
            );
          })
        )}
      </div>
      {compareMode && (
        <div className="comparison-selection-footer">
          <p id="comparison-selection-hint">
            {selected.length === 4
              ? "Four selected. Deselect a run to choose another."
              : "Choose 2–4 runs. Selections stay when you filter."}
          </p>
          <div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={!selected.length}
              onClick={() => {
                comparisonRequest.current += 1;
                setSelected([]);
              }}
            >
              Clear selection
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={selected.length < 2 || selected.length > 4}
              onClick={() => void compareSelected()}
            >
              Compare selected
            </Button>
          </div>
        </div>
      )}
        </>
      )}
    </dialog>
  );
}

function CommandPalette({
  dialogRef,
  onSelect,
}: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  onSelect: (id: Strategy) => void;
}) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(-1);
  const items = strategies.filter((item) =>
    `${item.name} ${item.description}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k")
        return;
      if (document.querySelector("dialog[open]") && !dialogRef.current?.open)
        return;
      event.preventDefault();
      if (!dialogRef.current?.open) dialogRef.current?.showModal();
    }
    document.addEventListener("keydown", keyboard);
    return () => document.removeEventListener("keydown", keyboard);
  }, [dialogRef]);
  function choose(id: Strategy) {
    dialogRef.current?.close();
    onSelect(id);
  }
  return (
    <dialog
      ref={dialogRef}
      className="workbench-dialog palette-dialog"
      aria-label="Switch workspace"
      {...{ closedby: "any" }}
      onClick={dismissBackdrop}
      onClose={() => {
        if (!dialogRef.current?.open) {
          setQuery("");
          setIndex(-1);
        }
      }}
    >
      <div className="palette-field">
        <Search size={16} aria-hidden="true" />
        <input
          autoFocus
          aria-label="Search workspaces"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-options"
          aria-autocomplete="list"
          aria-activedescendant={
            items[index] ? `palette-${items[index].id}` : undefined
          }
          placeholder="Search workspaces…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setIndex(-1);
          }}
          onKeyDown={(event) => {
            if (!items.length) return;
            if (event.key === "Enter") {
              event.preventDefault();
              choose(items[Math.max(0, index)].id);
            }
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const next =
                event.key === "ArrowDown"
                  ? (index + 1) % items.length
                  : index <= 0
                    ? items.length - 1
                    : index - 1;
              setIndex(next);
              document
                .getElementById(`palette-${items[next].id}`)
                ?.scrollIntoView({ block: "nearest" });
            }
          }}
        />
        <button
          type="button"
          className="icon-button"
          aria-label="Close workspace switcher"
          onClick={() => dialogRef.current?.close()}
        >
          Esc
        </button>
      </div>
      <div
        id="palette-options"
        className="palette-options"
        role="listbox"
        aria-label="Matching workspaces"
      >
        {items.map((item, i) => {
          const Icon = strategyIcons[item.id];
          return (
            <button
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={index === i}
              id={`palette-${item.id}`}
              key={item.id}
              onClick={() => choose(item.id)}
            >
              <Icon size={15} />
              <span>
                <strong>{item.name}</strong>
                <small>{item.description}</small>
              </span>
            </button>
          );
        })}
      </div>
      {!items.length && (
        <p className="history-empty" role="status">
          No workspaces match.
        </p>
      )}
    </dialog>
  );
}

function AnalysisView({
  data,
  symbols,
  inputs,
}: {
  data: Analysis;
  symbols: string[];
  inputs: Record<string, FormDataEntryValue>;
}) {
  const comparisons = Array.isArray(data.comparisons)
    ? (data.comparisons as Comparison[])
    : [];
  if (data.strategy && data.valuation)
    return <GrahamStrategyView data={data} comparisons={comparisons} />;
  if (Array.isArray(data.scenario))
    return (
      <OptionView
        data={data}
        strike={Number(inputs.strike)}
        spot={Number(inputs.spot)}
      />
    );
  if (Array.isArray(data.curve))
    return <FrontierView data={data} symbols={symbols} />;
  if (Array.isArray(data.z_score_series))
    return (
      <>
        <PairsSignals data={data} symbols={symbols} />
        <EquityAnalysisView
          data={data}
          label="Pair value"
          comparisons={comparisons}
        />
      </>
    );
  if (Array.isArray(data.equity))
    return (
      <EquityAnalysisView
        data={data}
        label="Portfolio equity"
        comparisons={comparisons}
      />
    );
  return (
    <div className="analysis-grid">
      {Object.entries(data).map(([key, value]) => (
        <div className="analysis-item" key={key}>
          <span>{key.replaceAll("_", " ")}</span>
          <strong>{valueOf(value)}</strong>
        </div>
      ))}
    </div>
  );
}

function PairsSignals({
  data,
  symbols,
}: {
  data: Analysis;
  symbols: string[];
}) {
  const [filter, setFilter] = useState<"All" | "Entries" | "Exits">("All");
  const trades = (data.trades || []) as {
    date: string;
    side: string;
    z_score?: number;
    spread_value?: number;
  }[];
  const visible = trades
    .filter(
      (trade) =>
        filter === "All" || (filter === "Exits") === (trade.side === "EXIT"),
    )
    .slice(-12)
    .reverse();
  return (
    <div className="pairs-layout">
      <TimeSeriesChart
        title="Spread Z-Score & Mean-Reversion Signals"
        primary={data.z_score_series as TimePoint[]}
        kind="line"
        color="#58a6ff"
        formatter={sigma}
        levels={pairLevels}
        showDelta={false}
        rangeControls={false}
        badge={symbols.slice(0, 2).join(" / ")}
        subtitle="Rolling 20-day spread standardized against ±2.0σ entry thresholds"
        signalLegend
      />
      <Card className="signal-card">
        <CardHeader>
          <div>
            <CardTitle>Recent Signal Log</CardTitle>
            <CardDescription>Executed spread triggers</CardDescription>
          </div>
          <div className="signal-filters" role="group" aria-label="Signal type">
            {(["All", "Entries", "Exits"] as const).map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={filter === item}
                className={filter === item ? "active" : ""}
                onClick={() => setFilter(item)}
              >
                {item}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          <div className="table-scroll">
            <table className="signal-table" aria-label="Recent signal log">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Signal</th>
                  <th scope="col">Z-Score</th>
                  <th scope="col">Spread Val</th>
                </tr>
              </thead>
              <tbody>
                {visible.length ? (
                  visible.map((trade, i) => (
                    <tr key={`${trade.date}-${i}`}>
                      <td>{trade.date}</td>
                      <td>
                        <strong>{trade.side}</strong>
                      </td>
                      <td>
                        {trade.z_score == null ? "—" : sigma(trade.z_score)}
                      </td>
                      <td>
                        {Number.isFinite(trade.spread_value)
                          ? trade.spread_value!.toFixed(4)
                          : "—"}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4}>No signals for this filter.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function VolTargetCard({ data }: { data: Analysis }) {
  const vol = data.vol_target as {
    target_percent: number;
    lookback: number;
    comparison: {
      label: string;
      metrics: { total_return: number; max_drawdown: number; trades: number };
      equity: { date: string; value: number }[];
    };
  };
  const scaled = data.metrics as {
    total_return: number;
    max_drawdown: number;
    trades: number;
  };
  const exposure =
    (data.exposure as { date: string; value: number }[] | undefined) ?? [];
  const rows = [
    { label: `Vol target ${vol.target_percent}%`, metrics: scaled },
    { label: vol.comparison.label, metrics: vol.comparison.metrics },
  ];
  return (
    <section
      className="analysis-card vol-target-card"
      aria-label="Volatility targeting comparison"
    >
      <h2>
        Volatility targeting · {vol.lookback}-close lagged realized volatility
      </h2>
      <table>
        <thead>
          <tr>
            <th>Exposure</th>
            <th>Net return</th>
            <th>Max drawdown</th>
            <th>Fills</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              <td>{percent(row.metrics.total_return)}</td>
              <td>{percent(row.metrics.max_drawdown)}</td>
              <td>{row.metrics.trades}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="config-note">
        Each entry is scaled to at most 100% exposure from volatility known
        before the fill; exposure is not rebalanced inside a holding. Both rows
        use the same rules and costs.
      </p>
      <TimeSeriesChart
        title="Exposure history · fraction invested"
        primary={exposure}
        formatter={(v) => `${(v * 100).toFixed(0)}%`}
        rangeControls={false}
        showDelta={false}
        height={220}
        color="#3b94ed"
      />
    </section>
  );
}

function RiskMetricsView({
  data,
  benchmark,
}: {
  data: RiskMetrics;
  benchmark?: string | null;
}) {
  if (!data) return null;
  const metric = (value: number | null, digits = 2) =>
    value == null ? "N/A" : value.toFixed(digits);
  return (
    <div className="risk-grid">
      {[
        [
          "Win rate",
          data.win_rate == null ? "N/A" : percent(data.win_rate),
          "Profitable closed trades",
        ],
        [
          "Reward / risk",
          metric(data.risk_reward),
          "Average win ÷ average loss",
        ],
        ["Sharpe", metric(data.sharpe), "Return per unit of total volatility"],
        [
          "Sortino",
          metric(data.sortino),
          "Return per unit of downside volatility",
        ],
        [
          "Treynor",
          metric(data.treynor),
          benchmark
            ? `Against ${benchmark}`
            : "Add a benchmark for this measure",
        ],
        [
          "Beta",
          metric(data.beta),
          benchmark
            ? `Relative to ${benchmark}`
            : "Add a benchmark to estimate",
        ],
      ].map(([name, value, hint]) => (
        <div className="risk-cell" key={name}>
          <span>{name}</span>
          <strong>{value}</strong>
          <small>{hint}</small>
        </div>
      ))}
    </div>
  );
}

function ComparisonCards({ items }: { items: Comparison[] }) {
  const { money } = useMoney();
  return (
    <section
      className="comparison-wrap"
      aria-label="Strategy versus buy and hold"
    >
      <div className="comparison-heading">
        <strong>Same-period comparison</strong>
        <span>
          Each starts with {money(10000)} on the first shared trading day.
        </span>
      </div>
      <div className="comparison-grid">
        {items.map((item) => (
          <div className="comparison-item" key={item.label}>
            <small>{item.label}</small>
            <strong className={item.total_return >= 0 ? "up" : "down"}>
              {percent(item.total_return)}
            </strong>
          </div>
        ))}
      </div>
    </section>
  );
}

type FrontierPoint = {
  weight_first: number;
  annual_return: number;
  annual_volatility: number;
  sharpe: number;
};
type HistoricalTrade = {
  date: string;
  side: string;
  price: number;
  signal_date?: string;
};
type SimulatedFill = {
  event: number;
  side: string;
  price: number;
  inventory: number;
};
type EquityAnalysis = {
  risk_metrics?: RiskMetrics;
  benchmark?: string | null;
  equity: TimePoint[];
  trades: HistoricalTrade[];
  metrics: {
    total_return: number;
    max_drawdown: number;
    trades: number;
    ending_value?: number;
  };
  method: string;
  assumptions?: string;
};
type SimulatedAnalysis = Pick<EquityAnalysis, "metrics" | "method"> & {
  synthetic: true;
  seed: number;
  max_inventory: number;
  ending_inventory: number;
  total_fees: number;
  equity: EventPoint[];
  trades: SimulatedFill[];
};

function GrahamStrategyView({
  data,
  comparisons,
}: {
  data: Analysis;
  comparisons: Comparison[];
}) {
  const { money2 } = useMoney();
  const valuation = data.valuation as { estimated_value: number };
  const strategy = data.strategy as EquityAnalysis;
  const benchmark =
    typeof data.benchmark === "string" ? data.benchmark : undefined;
  return (
    <>
      <div className="hindsight-warning">
        <strong>Illustrative paper test with hindsight</strong>
        <span>
          Example: today’s manually entered EPS, growth, and bond yield give a
          fixed {money2(valuation.estimated_value)} estimate. This same value is
          applied to every past date; it was not known then, so historical
          returns are not a valid investable backtest.{" "}
        </span>
      </div>
      <EquityAnalysisView
        data={{ ...strategy, benchmark }}
        label="Paper portfolio"
        comparisons={comparisons}
      />
      <p className="method-note">{strategy.assumptions}</p>
    </>
  );
}

function EquityAnalysisView({
  data,
  label,
  comparisons = [],
}: {
  data: Analysis;
  label: string;
  comparisons?: Comparison[];
}) {
  const { money, money2 } = useMoney();
  const analysis = data as EquityAnalysis | SimulatedAnalysis;
  const simulated = "synthetic" in analysis;
  const formatValue = simulated ? money2 : money;
  const formatReturn = (value: number) =>
    simulated ? `${(value * 100).toFixed(2)}%` : percent(value);
  const overlays = useMemo(
    () => comparisonOverlays(comparisons),
    [comparisons],
  );
  const tradeTitle = simulated
    ? "Recent simulated fills"
    : "Recent paper trades";
  return (
    <>
      <div className="insight-row">
        <div className="insight-big">
          <span>Total return</span>
          <strong
            className={analysis.metrics.total_return >= 0 ? "up" : "down"}
          >
            {formatReturn(analysis.metrics.total_return)}
          </strong>
          <small>
            {analysis.metrics.trades} {simulated ? "simulated fills" : "trades"}
          </small>
        </div>
        <div className="insight-big">
          <span>Max drawdown</span>
          <strong>{formatReturn(analysis.metrics.max_drawdown)}</strong>
          <small>Peak to trough</small>
        </div>
        <div className="insight-big">
          <span>Ending value</span>
          <strong>
            {formatValue(
              analysis.metrics.ending_value ??
                analysis.equity.at(-1)?.value ??
                0,
            )}
          </strong>
          <small>
            {simulated
              ? "Marked at the final midpoint"
              : `From ${money(10000)} paper cash`}
          </small>
        </div>
        {simulated && (
          <div className="insight-big">
            <span>Ending inventory</span>
            <strong>{analysis.ending_inventory}</strong>
            <small>Shares · cap ±{analysis.max_inventory}</small>
          </div>
        )}
      </div>
      <TimeSeriesChart
        title={
          simulated
            ? "Synthetic mark-to-mid equity"
            : `${label} / strategy vs buy-and-hold`
        }
        primary={analysis.equity}
        overlays={overlays}
        formatter={formatValue}
        levels={[
          { price: 10000, title: `Start ${money(10000)}`, color: "#94a3b8" },
        ]}
        rangeControls={!simulated}
        showDelta={!simulated}
        subtitle={
          simulated
            ? "By event number · Drag to pan or pinch to zoom"
            : undefined
        }
      />
      {!simulated && analysis.risk_metrics && (
        <RiskMetricsView
          data={analysis.risk_metrics}
          benchmark={analysis.benchmark}
        />
      )}
      <p className="method-note">
        {analysis.method}
        {simulated && (
          <>
            {" "}
            Seed {analysis.seed} · Total commissions:{" "}
            {money2(analysis.total_fees)}.
          </>
        )}
      </p>
      {(simulated || analysis.trades?.length > 0) && (
        <Card className="trades-card">
          <CardHeader>
            <CardTitle>{tradeTitle}</CardTitle>
          </CardHeader>
          <CardContent>
            {analysis.trades.length ? (
              <TradeTable
                trades={analysis.trades.slice(-6).reverse()}
                formatPrice={money2}
                label={tradeTitle}
              />
            ) : (
              <div className="inline-empty">No simulated fills.</div>
            )}
          </CardContent>
        </Card>
      )}
    </>
  );
}

function TradeTable({
  trades,
  formatPrice,
  label,
}: {
  trades: (HistoricalTrade | SimulatedFill)[];
  formatPrice: (price: number) => string;
  label: string;
}) {
  const simulated = trades.some((trade) => "event" in trade);
  const hasSignal = trades.some((trade) => "signal_date" in trade);
  return (
    <div className="table-scroll">
      <table className="trade-table" aria-label={label}>
        <thead>
          <tr>
            <th scope="col">
              {simulated ? "Event" : hasSignal ? "Fill date" : "Date"}
            </th>
            {hasSignal && <th scope="col">Signal date</th>}
            <th scope="col">Action</th>
            <th scope="col">
              {simulated ? "Quote filled" : "Execution price"}
            </th>
            {simulated && <th scope="col">Inventory after fill</th>}
          </tr>
        </thead>
        <tbody>
          {trades.map((trade, index) => {
            const eventOrDate = "event" in trade ? trade.event : trade.date;
            return (
              <tr key={`${eventOrDate}-${index}`}>
                <td>{eventOrDate}</td>
                {hasSignal && (
                  <td>{"signal_date" in trade ? trade.signal_date : "—"}</td>
                )}
                <td
                  className={
                    trade.side === "BUY"
                      ? "buy"
                      : trade.side === "SELL"
                        ? "sell"
                        : undefined
                  }
                >
                  {trade.side}
                </td>
                <td>{formatPrice(trade.price)}</td>
                {simulated && (
                  <td>{"inventory" in trade ? trade.inventory : "—"}</td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function FrontierView({
  data,
  symbols,
}: {
  data: Analysis;
  symbols: string[];
}) {
  const [weight, setWeight] = useState(50);
  const curve = data.curve as FrontierPoint[];
  const selected = curve[weight];
  const best = data.maximum_sharpe as FrontierPoint;
  const safest = data.minimum_volatility as FrontierPoint;
  const first = symbols[0] || "Asset A";
  const second = symbols[1] || "Asset B";
  return (
    <>
      <div className="frontier-summary">
        <div>
          <span>Max Sharpe</span>
          <strong>
            {first} {percent(best.weight_first)} <em>/</em> {second}{" "}
            {percent(1 - best.weight_first)}
          </strong>
          <small>
            Sharpe {best.sharpe.toFixed(2)} · {percent(best.annual_return)}{" "}
            annual return
          </small>
        </div>
        <div>
          <span>MINIMUM VOLATILITY</span>
          <strong>{percent(safest.annual_volatility)}</strong>
          <small>
            {first} {percent(safest.weight_first)} / {second}{" "}
            {percent(1 - safest.weight_first)}
          </small>
        </div>
      </div>
      <section className="frontier-panel" aria-label="Risk and return map">
        <div className="frontier-mode">
          <div>
            <strong>Risk and return map</strong>
            <span>Hover for each mix · use the slider below to explore</span>
          </div>
        </div>
        <FrontierChart
          curve={curve}
          best={best}
          safest={safest}
          selected={selected}
          first={first}
          second={second}
        />
        <div className="frontier-legend">
          <span>
            <i className="legend-efficient" />
            Efficient branch
          </span>
          <span>
            <i className="legend-other" />
            Other allocations
          </span>
          <span>
            <i className="legend-best" />
            Max Sharpe
          </span>
          <span>
            <i className="legend-safest" />
            Min volatility
          </span>
          <span>
            <i className="legend-selected" />
            Selected mix
          </span>
        </div>
      </section>
      <div className="allocation-lab">
        <div className="allocation-heading">
          <div>
            <span>Explore a mix</span>
            <strong>
              {first} {weight}% <em>·</em> {second} {100 - weight}%
            </strong>
          </div>
          <div className="allocation-actions">
            <button
              type="button"
              onClick={() => setWeight(Math.round(best.weight_first * 100))}
            >
              Max Sharpe
            </button>
            <button
              type="button"
              onClick={() => setWeight(Math.round(safest.weight_first * 100))}
            >
              Min risk
            </button>
          </div>
        </div>
        <input
          aria-label={`${first} portfolio weight`}
          type="range"
          min="0"
          max="100"
          value={weight}
          onChange={(event) => setWeight(Number(event.target.value))}
        />
        <div className="allocation-track" aria-hidden="true">
          <span style={{ width: `${weight}%` }} />
        </div>
        <div className="allocation-metrics">
          <span>
            <small>EXPECTED ANNUAL RETURN</small>
            <strong>{percent(selected.annual_return)}</strong>
          </span>
          <span>
            <small>ANNUAL VOLATILITY</small>
            <strong>{percent(selected.annual_volatility)}</strong>
          </span>
          <span>
            <small>SHARPE RATIO</small>
            <strong>{selected.sharpe.toFixed(2)}</strong>
          </span>
        </div>
      </div>
      <p className="method-note">
        Example: drag the mix from {first} 100% to {second} 100%; the white
        marker moves with your allocation. Solid line shows efficient mixes;
        dashed line shows other historical mixes. {String(data.method)}
      </p>
    </>
  );
}

function OptionView({
  data,
  strike,
  spot,
}: {
  data: Analysis;
  strike: number;
  spot: number;
}) {
  const { money2, currency, symbol } = useMoney();
  const surface = data.surface as
    | {
        cells: { x: number; y: number; z: number }[];
        premium_paid: number;
        unit: string;
        option_type: "call" | "put";
        volatility_percent: number;
        risk_free_rate_percent: number;
        days_to_expiry: number;
      }
    | undefined;
  const [view, setView] = useState<"theoretical" | "expiry">("theoretical");
  const [greekSide, setGreekSide] = useState<"call" | "put">("call");
  const surfacePanel = useRef<HTMLElement>(null);
  const scenarios = data.scenario as OptionScenario[];
  const greeks = (data[`${greekSide}_greeks`] || data.greeks) as Record<
    string,
    number
  >;
  const callPrice = Number(data.call_price);
  const putPrice = Number(data.put_price);
  const intrinsic = Math.max(spot - strike, 0);
  const revealSurface = () => {
    surfacePanel.current?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
      block: "center",
    });
    surfacePanel.current?.focus({ preventScroll: true });
  };
  const greekLabels: [string, string, string][] = [
    ["delta", "Delta", `Price change for a ${symbol}1 share move`],
    ["gamma", "Gamma", "Delta change for a unit share-price move"],
    ["vega_per_vol_point", "Vega", "Price change for +1 volatility point"],
    ["theta_per_day", "Theta", "Price change per calendar day"],
    ["rho_per_rate_point", "Rho", "Price change for +1 rate point"],
  ];
  return (
    <>
      {surface && surface.cells?.length > 0 && (
        <section
          className="option-panel option-surface"
          ref={surfacePanel}
          tabIndex={-1}
          aria-label="Modeled profit and loss surface"
        >
          <div className="option-chart-head">
            <div>
              <h3>Modeled P&amp;L · Long {surface.option_type}</h3>
              <p>
                Per-share P&amp;L from the premium paid. The Greeks selector
                does not change this chart.
              </p>
            </div>
          </div>
          <ResearchSurface
            title={`Modeled P&L of one long ${surface.option_type}`}
            xLabel={`Underlying (${symbol})`}
            yLabel="Days remaining"
            zLabel={`P&L (${symbol}/share)`}
            cells={surface.cells}
            formatZ={money2}
          />
          <p className="method-note">
            Premium paid {money2(surface.premium_paid)} per share · volatility{" "}
            {surface.volatility_percent}% · risk-free rate{" "}
            {surface.risk_free_rate_percent}% · {surface.days_to_expiry}{" "}
            calendar days to expiry · Black–Scholes–Merton with constant inputs.
            Modeled P&L, not market quotes.
          </p>
        </section>
      )}
      <div className="option-summary">
        <div className="option-primary">
          <div className="option-prices">
            <section>
              <span>Call model price per share</span>
              <strong>{money2(callPrice)}</strong>
              <small>
                100-share contract: {money2(callPrice * 100)} theoretical
                premium
              </small>
              {surface && surface.cells?.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="option-surface-link"
                  onClick={revealSurface}
                >
                  View P&amp;L<small>long {surface.option_type} only</small>
                </Button>
              )}
            </section>
            <section>
              <span>Put model price per share</span>
              <strong>{money2(putPrice)}</strong>
              <small>
                100-share contract: {money2(putPrice * 100)} theoretical premium
              </small>
            </section>
          </div>
        </div>
        <div className="option-comparison">
          <span>
            <small>Call Break-Even at Expiry</small>
            <strong>{money2(strike + callPrice)}</strong>
          </span>
          <span>
            <small>Put Break-Even at Expiry</small>
            <strong>{money2(strike - putPrice)}</strong>
          </span>
          <span>
            <small>Call Intrinsic / Time Value</small>
            <strong>
              {money2(intrinsic)} / {money2(callPrice - intrinsic)}
            </strong>
          </span>
        </div>
      </div>
      <section className="option-panel">
        <div className="option-chart-head">
          <div>
            <h3>Price sensitivity</h3>
            <p>
              Dynamic domain centered ±30% around Strike price. Hover to inspect
              payoff & theoretical values.
            </p>
          </div>
          <div
            className="chart-range"
            role="group"
            aria-label="Options chart view"
          >
            <button
              type="button"
              aria-pressed={view === "theoretical"}
              className={view === "theoretical" ? "active" : ""}
              onClick={() => setView("theoretical")}
            >
              Model today
            </button>
            <button
              type="button"
              aria-pressed={view === "expiry"}
              className={view === "expiry" ? "active" : ""}
              onClick={() => setView("expiry")}
            >
              At expiry
            </button>
          </div>
        </div>
        <div className="option-chart">
          <OptionsChart
            currency={currency}
            key={view}
            scenarios={scenarios}
            strike={strike}
            view={view}
          />
        </div>
        <div className="frontier-legend">
          <span>
            <i className="legend-efficient" />
            Call
          </span>
          <span>
            <i className="legend-safest" />
            Put
          </span>
          <span>
            <i className="legend-best" />
            Strike Price
          </span>
        </div>
      </section>
      <section className="greeks-panel">
        <div className="greeks-head">
          <div>
            <h3>Greeks for the {greekSide}</h3>
            <p>
              First- and second-order sensitivities per share around current
              inputs
            </p>
          </div>
          <div
            className="chart-range"
            role="group"
            aria-label="Greek option side"
          >
            <button
              type="button"
              aria-pressed={greekSide === "call"}
              className={greekSide === "call" ? "active" : ""}
              onClick={() => setGreekSide("call")}
            >
              Call Greeks
            </button>
            <button
              type="button"
              aria-pressed={greekSide === "put"}
              className={greekSide === "put" ? "active" : ""}
              onClick={() => setGreekSide("put")}
            >
              Put Greeks
            </button>
          </div>
        </div>
        <div className="greeks-grid">
          {greekLabels.map(([key, name, explanation]) => (
            <div key={key}>
              <span>{name}</span>
              <strong>{greeks[key].toFixed(4)}</strong>
              <small>{explanation}</small>
            </div>
          ))}
        </div>
      </section>
      <details className="model-method">
        <summary>Model assumptions</summary>
        <p className="method-note">
          {String(data.method)} {String(data.assumptions)}
        </p>
      </details>
    </>
  );
}

export default App;
