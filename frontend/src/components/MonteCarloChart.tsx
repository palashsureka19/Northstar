import { useMoney } from "../market";
import { useEffect, useRef, useState } from "react";
import {
  createChart,
  LineSeries,
  type IChartApi,
  type Time,
} from "lightweight-charts";

type Point = { date: string; value: number };
type FanPoint = { day: number; p5: number; p50: number; p95: number };

type Props = {
  trajectories: number[][];
  fan: FanPoint[];
  history: Point[];
  benchmark?: { label: string; equity: Point[] };
};

const DAY = 86_400;
const ORIGIN = Date.UTC(2020, 0, 1) / 1000;
const atDay = (day: number) => (ORIGIN + day * DAY) as Time;

export default function MonteCarloChart({
  trajectories,
  fan,
  history,
  benchmark,
}: Props) {
  const { money: dollars } = useMoney();
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const [readout, setReadout] = useState("Move over chart to inspect values");
  const shownPaths = Math.ceil(
    trajectories.length / Math.max(1, Math.ceil(trajectories.length / 40)),
  );

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const instance = createChart(element, {
      width: element.clientWidth,
      height: element.clientHeight,
      layout: {
        attributionLogo: false,
        background: { color: "#11191e" },
        textColor: "#94a3b8",
        fontFamily: "Inter, system-ui, sans-serif",
        fontSize: 11,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: "rgba(255,255,255,0.05)" },
      },
      rightPriceScale: {
        borderVisible: false,
        scaleMargins: { top: 0.08, bottom: 0.08 },
      },
      timeScale: {
        borderVisible: false,
        rightOffset: 2,
        tickMarkFormatter: (time: Time) => {
          const day = Math.round((Number(time) - ORIGIN) / DAY);
          return day < 0 ? `${Math.abs(day)}d before` : `Day ${day}`;
        },
      },
      localization: {
        priceFormatter: dollars,
        timeFormatter: (time: Time) => {
          const day = Math.round((Number(time) - ORIGIN) / DAY);
          return day < 0
            ? `${Math.abs(day)} trading days before`
            : day === 0
              ? (history.at(-1)?.date ?? "Day 0")
              : `Scenario day ${day}`;
        },
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      handleScale: { mouseWheel: true, pinch: true },
      crosshair: { mode: 1 },
    });
    chart.current = instance;
    const options = {
      priceLineVisible: false,
      lastValueVisible: false,
      priceFormat: {
        type: "custom" as const,
        minMove: 0.01,
        formatter: dollars,
      },
    };
    const add = (
      values: { time: Time; value: number }[],
      color: string,
      width: 1 | 2 | 3,
    ) => {
      if (!values.length) return null;
      const series = instance.addSeries(LineSeries, {
        ...options,
        color,
        lineWidth: width,
      });
      series.setData(values);
      return series;
    };
    const lastHistory = history.at(-1)?.value || 10000;
    const historical = add(
      history.map((point, index) => ({
        time: atDay(index - history.length + 1),
        value: (point.value / lastHistory) * 10000,
      })),
      "#5ce1a6",
      3,
    );
    if (benchmark?.equity.length) {
      const lastReference = benchmark.equity.at(-1)?.value || 10000;
      add(
        benchmark.equity.map((point, index) => ({
          time: atDay(index - history.length + 1),
          value: (point.value / lastReference) * 10000,
        })),
        "#fbbf24",
        2,
      );
    }
    // shortcut: draw 40 evenly spaced paths; percentile lines retain the full simulation when path count grows.
    const step = Math.max(1, Math.ceil(trajectories.length / 40));
    for (let index = 0; index < trajectories.length; index += step) {
      add(
        trajectories[index].map((value, day) => ({ time: atDay(day), value })),
        "rgba(96,165,250,0.14)",
        1,
      );
    }
    const median = add(
      fan.map((point) => ({ time: atDay(point.day), value: point.p50 })),
      "#5ce1a6",
      3,
    );
    add(
      fan.map((point) => ({ time: atDay(point.day), value: point.p95 })),
      "#60a5fa",
      2,
    );
    add(
      fan.map((point) => ({ time: atDay(point.day), value: point.p5 })),
      "#f59a9a",
      2,
    );
    instance.subscribeCrosshairMove((event) => {
      if (!event.time) {
        setReadout("Move over chart to inspect values");
        return;
      }
      const day = Math.round((Number(event.time) - ORIGIN) / DAY);
      const active = day < 0 ? historical : median;
      const datum = active
        ? (event.seriesData.get(active) as { value?: number } | undefined)
        : undefined;
      if (datum?.value != null)
        setReadout(
          `${day < 0 ? `${Math.abs(day)} trading days before` : `Scenario day ${day}`} · ${dollars(datum.value)}`,
        );
    });
    instance.timeScale().fitContent();
    const observer = new ResizeObserver(([entry]) => {
      if (entry)
        instance.applyOptions({
          width: Math.max(1, Math.floor(entry.contentRect.width)),
          height: Math.max(1, Math.floor(entry.contentRect.height)),
        });
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      instance.remove();
      chart.current = null;
    };
  }, [trajectories, fan, history, benchmark, dollars]);

  return (
    <div
      className="monte-carlo-plot"
      aria-label="Monte Carlo historical and simulated portfolio values"
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 14,
          alignItems: "center",
          padding: "9px 12px",
          color: "#94a3b8",
          fontSize: 11,
        }}
      >
        <strong style={{ color: "#f8fafc" }}>
          Historical value and scenarios
        </strong>
        <span>{readout}</span>
      </div>
      <div
        ref={host}
        style={{ width: "100%", height: 390 }}
        role="img"
        aria-label={`Historical value${benchmark ? ` with ${benchmark.label}` : ""}, ${trajectories.length} Monte Carlo scenarios, and percentile lines. Drag to pan and scroll to zoom.`}
      />
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 14,
          padding: "7px 12px 12px",
          color: "#94a3b8",
          fontSize: 11,
        }}
      >
        <span>● Actual history</span>
        {benchmark && (
          <span style={{ color: "#fbbf24" }}>● {benchmark.label}</span>
        )}
        <span style={{ color: "#60a5fa" }}>● 95th percentile</span>
        <span style={{ color: "#5ce1a6" }}>● Median</span>
        <span style={{ color: "#f59a9a" }}>● 5th percentile</span>
        <span>
          {shownPaths} of {trajectories.length} paths shown
        </span>
      </div>
    </div>
  );
}
