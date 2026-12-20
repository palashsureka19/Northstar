import { useEffect, useRef, useState } from "react";
import {
  AreaSeries,
  BaselineSeries,
  createChart,
  createSeriesMarkers,
  LineSeries,
  type IChartApi,
  type ISeriesApi,
  type LineStyle,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";

export type TimePoint = { date: string; value: number };
export type EventPoint = { event: number; value: number };
type ChartPoint = TimePoint | EventPoint;
export type TimeOverlay = {
  name: string;
  color: string;
  points: TimePoint[];
  lineWidth?: 1 | 2 | 3 | 4;
  lineStyle?: LineStyle;
  visible?: boolean;
};
type Level = { price: number; title: string; color?: string };
type ChartSeries =
  ISeriesApi<"Area"> | ISeriesApi<"Line"> | ISeriesApi<"Baseline">;
type PlotReadout = {
  points: ChartPoint[] | null;
  label: string;
  values: { name: string; value: string }[];
};
const noOverlays: TimeOverlay[] = [];
const noLevels: Level[] = [];
const drawdownPercent = (value: number) => `${(value * 100).toFixed(2)}%`;
type Props = {
  title: string;
  primary: ChartPoint[];
  overlays?: TimeOverlay[];
  kind?: "area" | "line";
  height?: number;
  formatter?: (value: number) => string;
  levels?: Level[];
  rangeControls?: boolean;
  showDelta?: boolean;
  changeMode?: "peak" | "start";
  color?: string;
  subtitle?: string;
  badge?: string;
  signalLegend?: boolean;
  sma?: {
    primaryVisible: boolean;
    drawdown?: TimePoint[];
    markers?: SeriesMarker<Time>[];
    onlyPoints?: boolean;
    missingDates?: string[];
  };
};

const ranges = ["1Y", "3Y", "ALL"] as const;
const pointTime = (point: ChartPoint): Time =>
  "event" in point ? (point.event as UTCTimestamp) : point.date;
const pointLabel = (point: ChartPoint) =>
  "event" in point ? `Event ${point.event}` : point.date;
const defaultPrice = (value: number) =>
  `$${value.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
function timeLabel(time: Time) {
  if (typeof time === "string") return time;
  if (typeof time === "number")
    return new Date(time * 1000).toISOString().slice(0, 10);
  return `${time.year}-${String(time.month).padStart(2, "0")}-${String(time.day).padStart(2, "0")}`;
}
function latestReadout(points: ChartPoint[], mode: "peak" | "start") {
  const last = points.at(-1);
  if (!last) return null;
  const base =
    mode === "start"
      ? points[0].value
      : Math.max(...points.map((point) => point.value));
  return {
    label: pointLabel(last),
    value: last.value,
    delta: base ? last.value / base - 1 : 0,
  };
}

export default function TimeSeriesChart({
  title,
  primary,
  overlays = noOverlays,
  kind = "area",
  height = 340,
  formatter = defaultPrice,
  levels = noLevels,
  rangeControls = true,
  showDelta = true,
  changeMode = "peak",
  color = "#5CE1A6",
  subtitle,
  badge,
  signalLegend = false,
  sma,
}: Props) {
  const isSma = sma != null;
  const eventMode = primary.length > 0 && "event" in primary[0];
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const mainSeries = useRef<ISeriesApi<"Area"> | ISeriesApi<"Line"> | null>(
    null,
  );
  const extraSeries = useRef<ChartSeries[]>([]);
  const plottedSeries = useRef<
    {
      series: ChartSeries;
      name: string;
      formatter: (value: number) => string;
    }[]
  >([]);
  const plottedPrimary = useRef<ChartPoint[] | null>(null);
  const [plotReadout, setPlotReadout] = useState<PlotReadout | null>(null);
  const primaryData = useRef(primary);
  useEffect(() => {
    primaryData.current = primary;
  }, [primary]);
  const [range, setRange] = useState<(typeof ranges)[number]>("ALL");
  const [readout, setReadout] = useState<{
    points: ChartPoint[];
    label: string;
    value: number;
    delta: number;
  } | null>(null);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const instance = createChart(element, {
      width: element.clientWidth,
      height: isSma ? element.clientHeight : height,
      layout: {
        attributionLogo: false,
        background: { color: isSma ? "#060a0d" : "#11191E" },
        textColor: "#94a3b8",
        fontSize: 11,
        fontFamily: isSma
          ? getComputedStyle(element).fontFamily
          : "Inter, system-ui, sans-serif",
        ...(isSma
          ? {
              panes: {
                separatorColor: "#1a252e",
                separatorHoverColor: "#263643",
                enableResize: false,
              },
            }
          : {}),
      },
      grid: {
        vertLines: { visible: false },
        horzLines: {
          visible: true,
          color: isSma ? "#1a252e" : "rgba(255,255,255,0.05)",
          style: isSma ? 0 : 2,
        },
      },
      rightPriceScale: {
        borderVisible: false,
        scaleMargins: { top: 0.12, bottom: 0.08 },
      },
      timeScale: {
        borderVisible: false,
        rightOffset: 4,
        // The library's left-edge correction shifts the locked SMA range on resize.
        fixLeftEdge: !isSma,
        ...(isSma
          ? { lockVisibleTimeRangeOnResize: true, minBarSpacing: 0.01 }
          : {}),
        timeVisible: eventMode,
        secondsVisible: eventMode,
        tickMarkFormatter: eventMode ? (time: Time) => `#${time}` : undefined,
      },
      crosshair: { mode: 1 },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      handleScale: {
        axisPressedMouseMove: { time: true, price: false },
        mouseWheel: true,
        pinch: true,
      },
      localization: {
        ...(!isSma ? { priceFormatter: formatter } : {}),
        timeFormatter: eventMode ? (time: Time) => `Event ${time}` : undefined,
      },
    });
    chart.current = instance;
    let lastWidth = 0;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry || !chart.current) return;
      const width = Math.max(1, Math.floor(entry.contentRect.width));
      const resized = width !== lastWidth;
      lastWidth = width;
      chart.current.applyOptions({
        width,
        height: Math.max(1, Math.floor(entry.contentRect.height)),
      });
      // A shrunken container otherwise keeps its old visible range, and the price scale can stay flat.
      const visible = chart.current.timeScale().getVisibleLogicalRange();
      if (
        resized &&
        (!visible ||
          (visible.from <= 0 && visible.to >= primaryData.current.length - 1))
      )
        chart.current.timeScale().fitContent();
    });
    observer.observe(element);
    instance.subscribeCrosshairMove((event) => {
      if (isSma) {
        if (event.time == null || !event.point) {
          setPlotReadout(null);
          return;
        }
        const values = plottedSeries.current.flatMap(
          ({ series, name, formatter: format }) => {
            const datum = event.seriesData.get(series) as
              { value?: number } | undefined;
            return datum?.value != null
              ? [{ name, value: format(datum.value) }]
              : [];
          },
        );
        setPlotReadout(
          values.length
            ? {
                points: plottedPrimary.current,
                label: timeLabel(event.time),
                values,
              }
            : null,
        );
        return;
      }
      const active = mainSeries.current;
      const points = primaryData.current;
      if (!active || event.time == null) {
        setReadout(null);
        return;
      }
      const datum = event.seriesData.get(active) as
        { value?: number } | undefined;
      if (datum?.value == null) {
        setReadout(null);
        return;
      }
      const time = eventMode ? event.time : timeLabel(event.time);
      const index = points.findIndex((point) => pointTime(point) === time);
      if (index < 0) {
        setReadout(null);
        return;
      }
      const base =
        changeMode === "start"
          ? points[0]?.value
          : Math.max(...points.slice(0, index + 1).map((point) => point.value));
      setReadout({
        points,
        label: pointLabel(points[index]),
        value: datum.value,
        delta: base ? datum.value / base - 1 : 0,
      });
    });
    return () => {
      observer.disconnect();
      instance.remove();
      chart.current = null;
      mainSeries.current = null;
      extraSeries.current = [];
      plottedSeries.current = [];
      plottedPrimary.current = null;
    };
  }, [changeMode, eventMode, formatter, height, isSma]);

  useEffect(() => {
    const instance = chart.current;
    if (!instance || !primary.length) return;
    const visibleRange =
      isSma && plottedPrimary.current === primary
        ? instance.timeScale().getVisibleLogicalRange()
        : null;
    if (mainSeries.current) instance.removeSeries(mainSeries.current);
    extraSeries.current.forEach((series) => instance.removeSeries(series));
    const common = {
      priceFormat: { type: "custom" as const, minMove: 0.01, formatter },
      lastValueVisible: true,
      priceLineVisible: false,
    };
    const mainOptions = { ...common, visible: sma?.primaryVisible ?? true };
    const primarySeries =
      kind === "area"
        ? instance.addSeries(AreaSeries, {
            ...mainOptions,
            lineColor: color,
            lineWidth: 2,
            topColor: isSma ? `${color}3d` : "rgba(92,225,166,0.24)",
            bottomColor: "rgba(92,225,166,0)",
          })
        : instance.addSeries(LineSeries, {
            ...mainOptions,
            color,
            lineWidth: 2,
            lineVisible: !sma?.onlyPoints,
            pointMarkersVisible: !!sma?.onlyPoints,
            pointMarkersRadius: 2,
          });
    const data = primary.map((point) => ({
      time: pointTime(point),
      value: point.value,
    }));
    primarySeries.setData(
      sma?.missingDates?.length
        ? [...data, ...sma.missingDates.map((time) => ({ time }))].sort(
            (a, b) => String(a.time).localeCompare(String(b.time)),
          )
        : data,
    );
    mainSeries.current = primarySeries;
    if (sma?.markers?.length) createSeriesMarkers(primarySeries, sma.markers);
    for (const level of levels)
      primarySeries.createPriceLine({
        price: level.price,
        color: level.color ?? "#64748B",
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: !isSma,
        title: level.title,
      });
    plottedSeries.current = mainOptions.visible
      ? [{ series: primarySeries, name: title, formatter }]
      : [];
    extraSeries.current = overlays.map((overlay) => {
      const series = instance.addSeries(LineSeries, {
        ...common,
        color: overlay.color,
        lineWidth: overlay.lineWidth ?? 2,
        lineStyle: overlay.lineStyle ?? 0,
        visible: overlay.visible ?? true,
      });
      if (overlay.visible !== false)
        plottedSeries.current.push({ series, name: overlay.name, formatter });
      series.setData(
        overlay.points.map((point) => ({
          time: point.date as Time,
          value: point.value,
        })),
      );
      return series;
    });
    if (sma?.drawdown?.length) {
      const loss = instance.addSeries(
        BaselineSeries,
        {
          baseValue: { type: "price", price: 0 },
          bottomLineColor: "#f43f5e",
          topLineColor: "#f43f5e",
          lineWidth: 1,
          topFillColor1: "rgba(244,63,94,0)",
          topFillColor2: "rgba(244,63,94,0)",
          bottomFillColor1: "#f43f5e0f",
          bottomFillColor2: "#f43f5e53",
          priceLineVisible: false,
          priceFormat: {
            type: "custom",
            minMove: 0.001,
            formatter: drawdownPercent,
          },
        },
        1,
      );
      loss.setData(
        sma.drawdown.map(({ date, value }) => ({ time: date, value })),
      );
      instance.panes()[0].setStretchFactor(0.77);
      instance.panes()[1].setStretchFactor(0.23);
      extraSeries.current.push(loss);
      plottedSeries.current.push({
        series: loss,
        name: "Drawdown",
        formatter: drawdownPercent,
      });
    }
    plottedPrimary.current = primary;
    if (visibleRange) instance.timeScale().setVisibleLogicalRange(visibleRange);
    else instance.timeScale().fitContent();
  }, [
    primary,
    overlays,
    kind,
    formatter,
    levels,
    changeMode,
    color,
    height,
    isSma,
    sma,
    title,
  ]);

  useEffect(() => {
    const scale = chart.current?.timeScale();
    if (!scale || !primary.length) return;
    if (range === "ALL") {
      scale.fitContent();
      return;
    }
    const offset = range === "1Y" ? 252 : 756;
    const from = primary[Math.max(0, primary.length - offset)];
    const to = primary.at(-1)!;
    scale.setVisibleRange({ from: pointTime(from), to: pointTime(to) });
  }, [range, primary]);

  if (isSma)
    return (
      <div
        className="sma-chart-plot"
        role="img"
        aria-label={`${title}${sma.drawdown?.length ? " with drawdown" : ""}. Values are available in Chart data.`}
      >
        <div
          className="sma-chart-host"
          ref={host}
          style={{
            height: `clamp(220px, ${sma.drawdown?.length ? 34 : 30}cqw, ${height}px)`,
          }}
          aria-hidden="true"
        />
        {sma.drawdown?.length ? (
          <span
            className="sma-drawdown-label"
            data-sma-drawdown
            aria-hidden="true"
          >
            Drawdown
          </span>
        ) : null}
        {plotReadout?.points === primary && (
          <div className="sma-plot-readout" aria-hidden="true">
            <strong>{plotReadout.label}</strong>
            {plotReadout.values.map(({ name, value }) => (
              <div key={name}>
                <span>{name}</span>
                <b>{value}</b>
              </div>
            ))}
          </div>
        )}
      </div>
    );

  const active =
    readout?.points === primary ? readout : latestReadout(primary, changeMode);
  return (
    <section className="time-series-card" aria-label={title}>
      <header className="time-series-head">
        <div>
          <strong>{title}</strong>
          {badge && <span className="pair-badge">{badge}</span>}
          <small>{subtitle || "Drag to pan · wheel or pinch to zoom"}</small>
        </div>
        <div className="time-series-tools">
          {signalLegend && (
            <div className="pair-legend">
              <span>
                <i style={{ background: color }} />
                Z-Score
              </span>
              <span>
                <i style={{ background: "#fbbf24" }} />
                Short Entry (+2σ)
              </span>
              <span>
                <i style={{ background: "#5ce1a6" }} />
                Long Entry (-2σ)
              </span>
              <span>
                <i style={{ background: "#94a3b8" }} />
                Exit (0σ)
              </span>
            </div>
          )}
          {rangeControls && (
            <div
              className="time-series-ranges"
              role="group"
              aria-label={`${title} date range`}
            >
              {ranges.map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={range === item}
                  className={range === item ? "active" : ""}
                  onClick={() => setRange(item)}
                >
                  {item}
                </button>
              ))}
            </div>
          )}
          {active && (
            <div className="time-series-readout">
              <small>{active.label}</small>
              <strong>{formatter(active.value)}</strong>
              {showDelta && (
                <span>
                  {active.delta >= 0 ? "+" : ""}
                  {(active.delta * 100).toFixed(2)}%{" "}
                  {changeMode === "start" ? "vs first bar" : "from peak"}
                </span>
              )}
            </div>
          )}
        </div>
      </header>
      <div className="time-series-host" ref={host} style={{ height }} />
      {overlays.length > 0 && (
        <footer className="time-series-legend">
          <span>
            <i className="legend-primary" />
            {title}
          </span>
          {overlays.map((item) => (
            <span key={item.name}>
              <i style={{ background: item.color }} />
              {item.name}
            </span>
          ))}
        </footer>
      )}
    </section>
  );
}
