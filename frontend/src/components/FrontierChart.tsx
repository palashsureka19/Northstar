import { useEffect, useMemo, useRef, useState } from "react";
import {
  createChart,
  createSeriesMarkers,
  LineSeries,
  type IChartApi,
  type ISeriesMarkersPluginApi,
  type ISeriesApi,
  type Time,
} from "lightweight-charts";

export type FrontierPoint = {
  weight_first: number;
  annual_return: number;
  annual_volatility: number;
  sharpe: number;
};
type Props = {
  curve: FrontierPoint[];
  best: FrontierPoint;
  safest: FrontierPoint;
  selected: FrontierPoint;
  first: string;
  second: string;
};

const percent = (value: number) => `${(value * 100).toFixed(1)}%`;
const origin = 1_000_000_000;
const scale = 100_000_000;

export default function FrontierChart({
  curve,
  best,
  safest,
  selected,
  first,
  second,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const markerSeries = useRef<ISeriesApi<"Line"> | null>(null);
  const markers = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const [hover, setHover] = useState<FrontierPoint | null>(null);
  const plotted = useMemo(() => {
    const used = new Set<number>();
    return [...curve]
      .sort((a, b) => a.annual_volatility - b.annual_volatility)
      .map((point) => {
        let time = origin + Math.round(point.annual_volatility * scale);
        while (used.has(time)) time += 1;
        used.add(time);
        return { point, time: time as Time };
      });
  }, [curve]);
  const lookup = useMemo(
    () => new Map(plotted.map(({ point, time }) => [String(time), point])),
    [plotted],
  );
  const times = useMemo(
    () => new Map(plotted.map(({ point, time }) => [point.weight_first, time])),
    [plotted],
  );

  useEffect(() => {
    const element = host.current;
    if (!element || !plotted.length) return;
    const instance = createChart(element, {
      width: element.clientWidth,
      height: element.clientHeight || 340,
      layout: {
        attributionLogo: false,
        background: { color: "#0d1418" },
        textColor: "#94a3b8",
        fontSize: 11,
        fontFamily: "Inter, system-ui, sans-serif",
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: "rgba(255,255,255,0.05)" },
      },
      rightPriceScale: {
        borderVisible: false,
        scaleMargins: { top: 0.18, bottom: 0.15 },
      },
      timeScale: {
        borderVisible: false,
        tickMarkFormatter: (time: Time) =>
          percent((Number(time) - origin) / scale),
        rightOffset: 3,
      },
      localization: {
        priceFormatter: percent,
        timeFormatter: (time: Time) =>
          `${percent((Number(time) - origin) / scale)} volatility`,
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      handleScale: {
        mouseWheel: true,
        pinch: true,
        axisPressedMouseMove: { time: true, price: false },
      },
    });
    chart.current = instance;
    const efficientSide = curve.at(-1)!.annual_return >= curve[0].annual_return;
    const efficient = instance.addSeries(LineSeries, {
      color: "#5ce1a6",
      lineWidth: 3,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    const other = instance.addSeries(LineSeries, {
      color: "#64748b",
      lineWidth: 2,
      lineStyle: 2,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    efficient.setData(
      plotted
        .filter(({ point }) =>
          efficientSide
            ? point.weight_first >= safest.weight_first
            : point.weight_first <= safest.weight_first,
        )
        .map(({ point, time }) => ({ time, value: point.annual_return })),
    );
    other.setData(
      plotted
        .filter(({ point }) =>
          efficientSide
            ? point.weight_first <= safest.weight_first
            : point.weight_first >= safest.weight_first,
        )
        .map(({ point, time }) => ({ time, value: point.annual_return })),
    );
    const invisible = instance.addSeries(LineSeries, {
      color: "rgba(0,0,0,0)",
      lineVisible: false,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });
    invisible.setData(
      plotted.map(({ point, time }) => ({ time, value: point.annual_return })),
    );
    markerSeries.current = invisible;
    markers.current = createSeriesMarkers(invisible);
    instance.subscribeCrosshairMove((event) =>
      setHover(event.time ? (lookup.get(String(event.time)) ?? null) : null),
    );
    instance.timeScale().fitContent();
    const observer = new ResizeObserver(([entry]) =>
      instance.applyOptions({
        width: Math.max(1, Math.floor(entry.contentRect.width)),
        height: Math.max(1, Math.floor(entry.contentRect.height)),
      }),
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      instance.remove();
      chart.current = null;
      markerSeries.current = null;
      markers.current = null;
    };
  }, [curve, plotted, safest, lookup]);

  useEffect(() => {
    if (!markers.current || !markerSeries.current) return;
    const points = [
      { point: best, color: "#eacb7b" },
      { point: safest, color: "#8cb9e9" },
      { point: selected, color: "#f8fafc" },
    ];
    markers.current.setMarkers(
      points
        .flatMap(({ point, color }) => {
          const time = times.get(point.weight_first);
          return time == null
            ? []
            : [
                {
                  time,
                  position: "inBar" as const,
                  shape: "circle" as const,
                  color,
                },
              ];
        })
        .sort((a, b) => Number(a.time) - Number(b.time)),
    );
  }, [best, safest, selected, times]);

  const active = hover ?? selected;
  return (
    <div
      className="frontier-chart"
      aria-label={`Efficient frontier, annual volatility against return for ${first} and ${second}`}
    >
      <div ref={host} style={{ width: "100%", height: "100%" }} />
      <div
        className="frontier-tooltip"
        style={{
          position: "absolute",
          left: 18,
          top: 15,
          pointerEvents: "none",
        }}
      >
        <strong>
          {first} {percent(active.weight_first)} / {second}{" "}
          {percent(1 - active.weight_first)}
        </strong>
        <span>
          Return {percent(active.annual_return)} · Volatility{" "}
          {percent(active.annual_volatility)} · Sharpe{" "}
          {active.sharpe.toFixed(2)}
        </span>
      </div>
    </div>
  );
}
