import { useEffect, useMemo, useRef, useState } from "react";
import {
  createChart,
  LineSeries,
  type IChartApi,
  type Time,
} from "lightweight-charts";

export type OptionScenario = {
  spot: number;
  call: number;
  put: number;
  call_payoff: number;
  put_payoff: number;
};
type Props = {
  scenarios: OptionScenario[];
  strike: number;
  view: "theoretical" | "expiry";
  currency: string;
};

const START = 1700000000;
const DAY = 86400;

export default function OptionsChart({
  scenarios,
  strike,
  view,
  currency,
}: Props) {
  const dollars = useMemo(
    () =>
      new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
        style: "currency",
        currency,
      }).format,
    [currency],
  );
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const [strikeX, setStrikeX] = useState<number | null>(null);
  const [readout, setReadout] = useState<{
    spot: number;
    call: number;
    put: number;
  } | null>(null);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const points = scenarios
      .filter((point) =>
        [
          point.spot,
          point.call,
          point.put,
          point.call_payoff,
          point.put_payoff,
        ].every(Number.isFinite),
      )
      .sort((a, b) => a.spot - b.spot);
    if (!points.length) return;
    const times = points.map((_, index) => (START + index * DAY) as Time);
    const indexByTime = new Map(
      times.map((time, index) => [String(time), index]),
    );
    const nearestStrike = points.reduce(
      (best, point, index) =>
        Math.abs(point.spot - strike) < Math.abs(points[best].spot - strike)
          ? index
          : best,
      0,
    );
    const instance = createChart(element, {
      width: element.clientWidth,
      height: element.clientHeight,
      layout: {
        attributionLogo: false,
        background: { color: "#0D1418" },
        textColor: "#94a3b8",
        fontFamily: "Inter, system-ui, sans-serif",
        fontSize: 11,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: "rgba(255,255,255,0.05)" },
      },
      leftPriceScale: { visible: false },
      rightPriceScale: {
        borderVisible: false,
        scaleMargins: { top: 0.08, bottom: 0.08 },
      },
      timeScale: {
        borderVisible: false,
        fixLeftEdge: true,
        fixRightEdge: true,
        lockVisibleTimeRangeOnResize: true,
        tickMarkFormatter: (time: Time) => {
          const index = indexByTime.get(String(time));
          return index == null ? "" : dollars(points[index].spot);
        },
      },
      crosshair: { mode: 1 },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      handleScale: { mouseWheel: true, pinch: true },
      localization: { priceFormatter: dollars },
    });
    chart.current = instance;
    const call = instance.addSeries(LineSeries, {
      color: "#5CE1A6",
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerRadius: 4,
    });
    const put = instance.addSeries(LineSeries, {
      color: "#60A5FA",
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerRadius: 4,
    });
    call.setData(
      points.map((point, index) => ({
        time: times[index],
        value: view === "expiry" ? point.call_payoff : point.call,
      })),
    );
    put.setData(
      points.map((point, index) => ({
        time: times[index],
        value: view === "expiry" ? point.put_payoff : point.put,
      })),
    );
    instance.timeScale().fitContent();
    const moveStrike = () =>
      setStrikeX(instance.timeScale().timeToCoordinate(times[nearestStrike]));
    let strikeFrame = requestAnimationFrame(moveStrike);
    instance.timeScale().subscribeVisibleLogicalRangeChange(moveStrike);
    instance.subscribeCrosshairMove((event) => {
      const index =
        event.time == null
          ? nearestStrike
          : (indexByTime.get(String(event.time)) ?? nearestStrike);
      const point = points[index];
      setReadout({
        spot: point.spot,
        call: view === "expiry" ? point.call_payoff : point.call,
        put: view === "expiry" ? point.put_payoff : point.put,
      });
    });
    const observer = new ResizeObserver(([entry]) => {
      instance.applyOptions({
        width: Math.max(1, Math.floor(entry.contentRect.width)),
        height: Math.max(1, Math.floor(entry.contentRect.height)),
      });
      cancelAnimationFrame(strikeFrame);
      strikeFrame = requestAnimationFrame(moveStrike);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(strikeFrame);
      instance.timeScale().unsubscribeVisibleLogicalRangeChange(moveStrike);
      instance.remove();
      chart.current = null;
    };
  }, [scenarios, strike, view, dollars]);

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <div
        ref={host}
        style={{ width: "100%", height: "100%" }}
        role="img"
        aria-label={`${view === "expiry" ? "Expiry payoff" : "Model price"} by underlying share price, call in mint and put in blue; strike ${dollars(strike)}`}
      />
      {strikeX != null && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            zIndex: 2,
            top: 8,
            bottom: 26,
            left: strikeX,
            borderLeft: "2px dashed #FBBF24",
            pointerEvents: "none",
          }}
        />
      )}
      {readout && (
        <div
          aria-live="polite"
          style={{
            position: "absolute",
            top: 8,
            right: 10,
            padding: "6px 9px",
            border: "1px solid rgba(255,255,255,.1)",
            borderRadius: 6,
            background: "#11191E",
            color: "#F8FAFC",
            fontSize: 11,
            pointerEvents: "none",
          }}
        >
          Spot {dollars(readout.spot)} · Call {dollars(readout.call)} · Put{" "}
          {dollars(readout.put)}
        </div>
      )}
    </div>
  );
}
