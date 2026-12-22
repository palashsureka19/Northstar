import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  ChevronLeft,
  ChevronRight,
  Expand,
  Minimize,
  MoveDown,
  MoveLeft,
  MoveRight,
  MoveUp,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  demoRotationPayload,
  parseRotationPayload,
  type RotationPayload,
  type RotationSector,
} from "./sector-rotation-demo";
import "./sector-rotation.css";

type Timeframe = "daily" | "weekly";
type Quadrant = "leading" | "weakening" | "lagging" | "improving";
type Speed = 1 | 2 | 4;

const QUADRANT_INFO: Record<Quadrant, { label: string; blurb: string }> = {
  leading: {
    label: "Leading",
    blurb: "Stronger than benchmark, momentum rising",
  },
  weakening: {
    label: "Weakening",
    blurb: "Stronger than benchmark, momentum falling",
  },
  lagging: {
    label: "Lagging",
    blurb: "Weaker than benchmark, momentum falling",
  },
  improving: {
    label: "Improving",
    blurb: "Weaker than benchmark, momentum rising",
  },
};
const SPEEDS: Speed[] = [1, 2, 4];
const BASE_PLAYBACK_MS = 950;
const MIN_WINDOW = 5;
const MAX_WINDOW = 60;
const MIN_TRAIL = 2;
const MAX_TRAIL = 60;
const MAX_ZOOM = 6;

function quadrantOf(rs: number, momentum: number): Quadrant {
  if (rs >= 100) return momentum >= 0 ? "leading" : "weakening";
  return momentum >= 0 ? "improving" : "lagging";
}

const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
function formatDate(iso: string) {
  if (!iso) return "";
  const parsed = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? iso : dateFormatter.format(parsed);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}
function clean(value: number) {
  return Math.abs(value) < 0.0005 ? 0 : value;
}
function formatSigned(value: number, digits = 1) {
  const safe = clean(value);
  return `${safe > 0 ? "+" : ""}${safe.toFixed(digits)}`;
}
function formatPercent(value: number) {
  return `${formatSigned(value)}%`;
}
function nearestIndex(dates: string[], target: string) {
  if (!dates.length) return 0;
  const exact = dates.indexOf(target);
  if (exact >= 0) return exact;
  const targetTime = Date.parse(`${target}T00:00:00Z`);
  if (!Number.isFinite(targetTime)) return dates.length - 1;
  let best = dates.length - 1;
  let distance = Number.POSITIVE_INFINITY;
  dates.forEach((day, index) => {
    const nextDistance = Math.abs(Date.parse(`${day}T00:00:00Z`) - targetTime);
    if (nextDistance < distance) {
      distance = nextDistance;
      best = index;
    }
  });
  return best;
}
function niceStep(range: number, targetTicks: number) {
  const raw = range / Math.max(1, targetTicks);
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  const nice =
    normalized <= 1
      ? 1
      : normalized <= 2
        ? 2
        : normalized <= 2.5
          ? 2.5
          : normalized <= 5
            ? 5
            : 10;
  return nice * magnitude;
}
function ticksFor(min: number, max: number, step: number) {
  const values: number[] = [];
  const start = Math.ceil(min / step - 1e-9) * step;
  for (let value = start; value <= max + step * 1e-6; value += step) {
    values.push(Number(value.toFixed(8)));
    if (values.length > 24) break;
  }
  return values;
}
function tickLabel(value: number, step: number) {
  const decimals = step >= 1 ? 0 : Math.min(2, Math.max(0, Math.ceil(-Math.log10(step))));
  const safe = clean(value);
  return safe.toFixed(decimals);
}
function paddedDomain(values: number[], include: number) {
  let low = Math.min(include, ...values);
  let high = Math.max(include, ...values);
  const span = high - low || Math.max(1, Math.abs(high) * 0.1);
  const pad = span * 0.09;
  low -= pad;
  high += pad;
  return [low, high] as const;
}
function shortLabel(sector: RotationSector, compact: boolean) {
  if (!compact) return sector.name;
  if (sector.name === "Financial Services") return "Fin. Svcs";
  if (sector.name === "Consumer Durables") return "Cons. Dur.";
  if (sector.name === "Infrastructure") return "Infra";
  return sector.name;
}

type Geometry = {
  W: number;
  H: number;
  plotL: number;
  plotR: number;
  plotT: number;
  plotB: number;
  plotW: number;
  plotH: number;
  compact: boolean;
};
function geometryFor(width: number): Geometry {
  const compact = width > 0 && width < 560;
  const W = compact ? 700 : 900;
  const H = compact ? 620 : 620;
  const plotL = compact ? 54 : 66;
  const plotR = W - (compact ? 16 : 24);
  const plotT = compact ? 30 : 30;
  const plotB = H - (compact ? 62 : 58);
  return {
    W,
    H,
    plotL,
    plotR,
    plotT,
    plotB,
    plotW: plotR - plotL,
    plotH: plotB - plotT,
    compact,
  };
}
const FONT = {
  wide: { label: 11.5, tick: 10.5, axis: 11, quad: 10.5 },
  compact: { label: 22, tick: 18, axis: 19, quad: 18 },
};

type PlacedLabel = {
  text: string;
  dx: number;
  dy: number;
  anchor: "start" | "middle" | "end";
};

type NodeDatum = {
  sector: RotationSector;
  rs: number[];
  momentum: number[];
  rsValue: number;
  momentumValue: number;
  quadrant: Quadrant;
  x: number;
  y: number;
  prevRs: number | null;
  prevMomentum: number | null;
  dirX: number;
  dirY: number;
  hasDirection: boolean;
  trail: { x: number; y: number }[];
};

function boxFor(
  cx: number,
  cy: number,
  offsetX: number,
  offsetY: number,
  anchor: "start" | "middle" | "end",
  fontSize: number,
  text: string,
) {
  const width = text.length * fontSize * 0.58 + 2;
  const height = fontSize * 1.05;
  const left =
    anchor === "start"
      ? cx + offsetX
      : anchor === "end"
        ? cx + offsetX - width
        : cx + offsetX - width / 2;
  const top = cy + offsetY - fontSize * 0.82;
  return { left, top, right: left + width, bottom: top + height };
}

function layoutLabels(
  nodes: NodeDatum[],
  selectedKey: string | null,
  hoveredKey: string | null,
  geometry: Geometry,
  compact: boolean,
) {
  const fontSize = compact ? FONT.compact.label : FONT.wide.label;
  const radius = compact ? 13 : 7.5;
  const activeRadius = compact ? 16.5 : 9.5;
  const placed: ReturnType<typeof boxFor>[] = [];
  const output = new Map<string, PlacedLabel>();
  const bubbles = new Map<string, ReturnType<typeof boxFor>>();
  const boxesOverlap = (
    box: ReturnType<typeof boxFor>,
    other: ReturnType<typeof boxFor>,
    pad: number,
  ) =>
    !(
      box.right + pad < other.left ||
      box.left - pad > other.right ||
      box.bottom + pad < other.top ||
      box.top - pad > other.bottom
    );
  for (const node of nodes) {
    const r = node.sector.key === selectedKey ? activeRadius : radius;
    bubbles.set(node.sector.key, {
      left: node.x - r - 1,
      right: node.x + r + 1,
      top: node.y - r - 1,
      bottom: node.y + r + 1,
    });
  }
  const order = [...nodes].sort((a, b) => {
    const weight = (key: string) =>
      key === selectedKey ? 2 : key === hoveredKey ? 1 : 0;
    return weight(b.sector.key) - weight(a.sector.key);
  });
  for (const node of order) {
    const r = node.sector.key === selectedKey ? activeRadius : radius;
    const text = shortLabel(node.sector, compact);
    const gap = r + (compact ? 7 : 5);
    const far = gap + fontSize * 1.5;
    const candidates: [number, number, "start" | "middle" | "end"][] = [
      [gap, fontSize * 0.34, "start"],
      [-gap, fontSize * 0.34, "end"],
      [0, -(r + (compact ? 6 : 5)), "middle"],
      [0, r + fontSize * 0.9, "middle"],
      [r + 2, -(r - 1), "start"],
      [-r - 2, -(r - 1), "end"],
      [r + 2, r + fontSize * 0.55, "start"],
      [-r - 2, r + fontSize * 0.55, "end"],
      [gap + fontSize * 1.2, -(r + 2), "start"],
      [-gap - fontSize * 1.2, -(r + 2), "end"],
      [gap + fontSize * 1.2, r + fontSize * 0.8, "start"],
      [-gap - fontSize * 1.2, r + fontSize * 0.8, "end"],
      [far, fontSize * 0.34, "start"],
      [-far, fontSize * 0.34, "end"],
      [0, -far - fontSize * 0.25, "middle"],
      [0, far + fontSize * 0.82, "middle"],
    ];
    const otherBubbles = nodes
      .filter((other) => other.sector.key !== node.sector.key)
      .map((other) => bubbles.get(other.sector.key)!);
    let fallback: PlacedLabel | null = null;
    for (const [dx, dy, anchor] of candidates) {
      const box = boxFor(node.x, node.y, dx, dy, anchor, fontSize, text);
      if (
        box.left < geometry.plotL + 2 ||
        box.right > geometry.plotR - 2 ||
        box.top < geometry.plotT + 2 ||
        box.bottom > geometry.plotB - 2
      )
        continue;
      if (placed.some((other) => boxesOverlap(box, other, 2))) continue;
      if (otherBubbles.some((other) => boxesOverlap(box, other, 1))) {
        fallback ??= { text, dx, dy, anchor };
        continue;
      }
      placed.push(box);
      output.set(node.sector.key, { text, dx, dy, anchor });
      fallback = null;
      break;
    }
    if (fallback) {
      const box = boxFor(
        node.x,
        node.y,
        fallback.dx,
        fallback.dy,
        fallback.anchor,
        fontSize,
        fallback.text,
      );
      placed.push(box);
      output.set(node.sector.key, fallback);
    }
  }
  return output;
}

export default function SectorRotationMap() {
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const titleId = `sector-rotation-title-${rawId}`;
  const clipId = `sector-plot-clip-${rawId}`;

  const [data, setData] = useState<RotationPayload | null>(null);
  const [requestedWindow, setRequestedWindow] = useState(20);
  const [windowDraft, setWindowDraft] = useState("20");
  const [windowError, setWindowError] = useState("");
  const [retryKey, setRetryKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [fallbackReason, setFallbackReason] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const [timeframe, setTimeframe] = useState<Timeframe>("daily");
  const [benchmark, setBenchmark] = useState("NIFTY50");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const [trail, setTrail] = useState(20);
  const [reducedMotion, setReducedMotion] = useState(false);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [mapWidth, setMapWidth] = useState(0);

  const mapColumnRef = useRef<HTMLDivElement>(null);
  const svgWrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const advancedRef = useRef<HTMLDivElement>(null);
  const advancedButtonRef = useRef<HTMLButtonElement>(null);
  const initializedRef = useRef(false);
  const pendingAnchorRef = useRef<{ date: string; latest: boolean } | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    panX: number;
    panY: number;
  } | null>(null);
  const timeframeRef = useRef<Timeframe>(timeframe);
  useEffect(() => {
    timeframeRef.current = timeframe;
  }, [timeframe]);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const apply = (next: RotationPayload, reason: string) => {
      if (!active) return;
      const currentTf = timeframeRef.current;
      const dates = next.timeframes[currentTf].dates;
      const count = dates.length;
      if (!initializedRef.current) {
        initializedRef.current = true;
        setIndex(Math.max(0, count - 1));
      } else if (pendingAnchorRef.current) {
        const anchor = pendingAnchorRef.current;
        setIndex(anchor.latest ? Math.max(0, count - 1) : nearestIndex(dates, anchor.date));
      } else {
        setIndex((value) => clamp(value, 0, Math.max(0, count - 1)));
      }
      pendingAnchorRef.current = null;
      setData(next);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      setFallbackReason(reason);
      setLoading(false);
    };
    fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "sector_rotation",
        momentum_window: requestedWindow,
      }),
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) {
          let detail = `HTTP ${response.status}`;
          try {
            const payload = (await response.json()) as { error?: unknown };
            if (typeof payload?.error === "string" && payload.error) detail = payload.error;
          } catch {
            // Keep the HTTP status fallback.
          }
          throw new Error(detail);
        }
        const body = (await response.json()) as { result?: unknown };
        return parseRotationPayload(body?.result);
      })
      .then((payload) => apply(payload, ""))
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted) return;
        const message = error instanceof Error && error.message ? error.message : "Request failed";
        apply(demoRotationPayload(requestedWindow), message);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [requestedWindow, retryKey]);

  useEffect(() => {
    const node = svgWrapRef.current;
    if (!node) return;
    const update = () => setMapWidth(node.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [data]);

  useEffect(() => {
    if (!advancedOpen) return;
    const onPointer = (event: MouseEvent) => {
      if (!advancedRef.current?.contains(event.target as Node)) setAdvancedOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAdvancedOpen(false);
        advancedButtonRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [advancedOpen]);

  useEffect(() => {
    const update = () => setFullscreen(document.fullscreenElement === mapColumnRef.current);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);

  const timeframeData = data?.timeframes[timeframe];
  const count = timeframeData?.dates.length ?? 0;
  const frameIndex = count ? clamp(index, 0, count - 1) : 0;
  const currentDate = timeframeData?.dates[frameIndex] ?? "";

  useEffect(() => {
    if (!playing || count < 2 || frameIndex >= count - 1) return;
    const delay = BASE_PLAYBACK_MS / speed;
    const timer = window.setTimeout(() => {
      const next = frameIndex + 1;
      setIndex(Math.min(count - 1, next));
      if (next >= count - 1) setPlaying(false);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [playing, frameIndex, count, speed]);

  const geometry = useMemo(() => geometryFor(mapWidth), [mapWidth]);
  const fonts = geometry.compact ? FONT.compact : FONT.wide;
  const benchmarkData = useMemo(() => {
    if (!timeframeData) return null;
    return (
      timeframeData.benchmarks[benchmark] ??
      Object.values(timeframeData.benchmarks)[0] ??
      null
    );
  }, [timeframeData, benchmark]);

  const baseDomain = useMemo(() => {
    if (!benchmarkData) return { x: [60, 160] as const, y: [-20, 20] as const };
    const rsValues: number[] = [];
    const momentumValues: number[] = [];
    for (const series of benchmarkData.series) {
      rsValues.push(...series.rs);
      momentumValues.push(...series.momentum);
    }
    return {
      x: paddedDomain(rsValues, 100),
      y: paddedDomain(momentumValues, 0),
    };
  }, [benchmarkData]);

  const baseRangeX = baseDomain.x[1] - baseDomain.x[0] || 1;
  const baseRangeY = baseDomain.y[1] - baseDomain.y[0] || 1;
  const baseCenterX = (baseDomain.x[0] + baseDomain.x[1]) / 2;
  const baseCenterY = (baseDomain.y[0] + baseDomain.y[1]) / 2;
  const maxPan = (1 - 1 / zoom) / 2;
  const clampedPanX = clamp(pan.x, -maxPan, maxPan);
  const clampedPanY = clamp(pan.y, -maxPan, maxPan);
  const halfRangeX = baseRangeX / (2 * zoom);
  const halfRangeY = baseRangeY / (2 * zoom);
  const centerX = baseCenterX + clampedPanX * baseRangeX;
  const centerY = baseCenterY + clampedPanY * baseRangeY;
  const visX = useMemo(
    () => [centerX - halfRangeX, centerX + halfRangeX] as const,
    [centerX, halfRangeX],
  );
  const visY = useMemo(
    () => [centerY - halfRangeY, centerY + halfRangeY] as const,
    [centerY, halfRangeY],
  );

  const scaleX = useCallback(
    (value: number) =>
      geometry.plotL + ((value - visX[0]) / (visX[1] - visX[0])) * geometry.plotW,
    [geometry, visX],
  );
  const scaleY = useCallback(
    (value: number) =>
      geometry.plotT + (1 - (value - visY[0]) / (visY[1] - visY[0])) * geometry.plotH,
    [geometry, visY],
  );

  const zoomAround = useCallback(
    (nextZoomValue: number, fx: number, fy: number) => {
      const next = clamp(nextZoomValue, 1, MAX_ZOOM);
      if (next === zoom) return;
      const rangeX = baseRangeX / zoom;
      const rangeY = baseRangeY / zoom;
      const dataX = visX[0] + fx * rangeX;
      const dataY = visY[1] - fy * rangeY;
      const nextRangeX = baseRangeX / next;
      const nextRangeY = baseRangeY / next;
      const nextCenterX = dataX + (0.5 - fx) * nextRangeX;
      const nextCenterY = dataY + (fy - 0.5) * nextRangeY;
      const limit = (1 - 1 / next) / 2;
      setZoom(next);
      setPan({
        x: clamp((nextCenterX - baseCenterX) / baseRangeX, -limit, limit),
        y: clamp((nextCenterY - baseCenterY) / baseRangeY, -limit, limit),
      });
    },
    [
      zoom,
      visX,
      visY,
      baseRangeX,
      baseRangeY,
      baseCenterX,
      baseCenterY,
    ],
  );
  const zoomAroundRef = useRef(zoomAround);
  useEffect(() => {
    zoomAroundRef.current = zoomAround;
  }, [zoomAround]);

  useEffect(() => {
    const node = svgRef.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      const rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const px = ((event.clientX - rect.left) / rect.width) * geometry.W;
      const py = ((event.clientY - rect.top) / rect.height) * geometry.H;
      const fx = clamp((px - geometry.plotL) / geometry.plotW, 0, 1);
      const fy = clamp((py - geometry.plotT) / geometry.plotH, 0, 1);
      const direction = event.deltaY < 0 ? 1.16 : 1 / 1.16;
      zoomAroundRef.current(zoom * direction, fx, fy);
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [geometry, zoom, data]);

  const movePan = (dx: number, dy: number) => {
    const limit = (1 - 1 / zoom) / 2;
    setPan({
      x: clamp(clampedPanX + dx, -limit, limit),
      y: clamp(clampedPanY + dy, -limit, limit),
    });
  };
  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0 || zoom <= 1) return;
    if ((event.target as Element).closest("[data-sector-hit]")) return;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Capture is optional for synthetic pointer events.
    }
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      panX: clampedPanX,
      panY: clampedPanY,
    };
    setDragging(true);
  };
  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dxUser = ((event.clientX - drag.startX) / rect.width) * geometry.W;
    const dyUser = ((event.clientY - drag.startY) / rect.height) * geometry.H;
    const limit = (1 - 1 / zoom) / 2;
    setPan({
      x: clamp(drag.panX - dxUser / (geometry.plotW * zoom), -limit, limit),
      y: clamp(drag.panY + dyUser / (geometry.plotH * zoom), -limit, limit),
    });
  };
  const endDrag = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!dragRef.current || dragRef.current.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Capture may already be released.
    }
  };

  const nodes: NodeDatum[] = useMemo(() => {
    if (!data || !timeframeData || !benchmarkData) return [];
    const sectorMap = new Map(data.sectors.map((sector) => [sector.key, sector]));
    const trailLength = Math.max(1, Math.min(trail, frameIndex + 1));
    const trailStart = frameIndex - trailLength + 1;
    const list: NodeDatum[] = [];
    for (const series of benchmarkData.series) {
      const sector = sectorMap.get(series.key);
      if (!sector) continue;
      const rs = series.rs;
      const momentum = series.momentum;
      if (rs.length !== count || momentum.length !== count) continue;
      const rsValue = rs[frameIndex];
      const momentumValue = momentum[frameIndex];
      const x = scaleX(rsValue);
      const y = scaleY(momentumValue);
      const prevRs = frameIndex > 0 ? rs[frameIndex - 1] : null;
      const prevMomentum = frameIndex > 0 ? momentum[frameIndex - 1] : null;
      let dirX = 0;
      let dirY = 0;
      let hasDirection = false;
      if (prevRs !== null && prevMomentum !== null) {
        dirX = x - scaleX(prevRs);
        dirY = y - scaleY(prevMomentum);
        hasDirection = Math.hypot(dirX, dirY) > 0.5;
        if (!hasDirection) {
          for (let back = 2; back <= 6 && frameIndex - back >= 0; back += 1) {
            dirX = x - scaleX(rs[frameIndex - back]);
            dirY = y - scaleY(momentum[frameIndex - back]);
            if (Math.hypot(dirX, dirY) > 0.9) {
              hasDirection = true;
              break;
            }
          }
        }
      }
      const trailPoints: { x: number; y: number }[] = [];
      for (let cursor = trailStart; cursor <= frameIndex; cursor += 1) {
        trailPoints.push({
          x: scaleX(rs[cursor]),
          y: scaleY(momentum[cursor]),
        });
      }
      list.push({
        sector,
        rs,
        momentum,
        rsValue,
        momentumValue,
        quadrant: quadrantOf(rsValue, momentumValue),
        x,
        y,
        prevRs,
        prevMomentum,
        dirX,
        dirY,
        hasDirection,
        trail: trailPoints,
      });
    }
    return list;
  }, [data, timeframeData, benchmarkData, frameIndex, trail, count, scaleX, scaleY]);

  const labels = useMemo(
    () => layoutLabels(nodes, selectedKey, hoveredKey, geometry, geometry.compact),
    [nodes, selectedKey, hoveredKey, geometry],
  );

  const ranked = useMemo(
    () => [...nodes].sort((a, b) => b.rsValue - a.rsValue),
    [nodes],
  );
  const selected = nodes.find((node) => node.sector.key === selectedKey) ?? null;
  const benchmarkName =
    timeframesBenchmarkName(data, timeframe, benchmark) || benchmark;
  const timeframeWindow = timeframeData?.momentum_window ?? 0;
  const windowUnit = timeframe === "daily" ? "sessions" : "weeks";

  const ticksX = useMemo(() => {
    const step = niceStep(visX[1] - visX[0], geometry.compact ? 4 : 5);
    return { step, values: ticksFor(visX[0], visX[1], step) };
  }, [visX, geometry.compact]);
  const ticksY = useMemo(() => {
    const step = niceStep(visY[1] - visY[0], geometry.compact ? 4 : 5);
    return { step, values: ticksFor(visY[0], visY[1], step) };
  }, [visY, geometry.compact]);

  const xZero = scaleX(100);
  const yZero = scaleY(0);
  const axisXVisible = 100 >= visX[0] && 100 <= visX[1];
  const axisYVisible = 0 >= visY[0] && 0 <= visY[1];
  const tintX = clamp(xZero, geometry.plotL, geometry.plotR);
  const tintY = clamp(yZero, geometry.plotT, geometry.plotB);

  const changeTimeframe = (next: Timeframe) => {
    if (!data || next === timeframe) return;
    setPlaying(false);
    const dates = data.timeframes[next].dates;
    setIndex(nearestIndex(dates, currentDate));
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setTimeframe(next);
  };
  const selectSector = (key: string | null) => {
    setSelectedKey(key);
  };
  const applyWindow = () => {
    const parsed = Number(windowDraft);
    if (!Number.isInteger(parsed) || parsed < MIN_WINDOW || parsed > MAX_WINDOW) {
      setWindowError(`Enter a whole number from ${MIN_WINDOW} to ${MAX_WINDOW}.`);
      return;
    }
    setWindowError("");
    setAdvancedOpen(false);
    if (parsed === requestedWindow) return;
    pendingAnchorRef.current = {
      date: currentDate,
      latest: count > 0 && frameIndex === count - 1,
    };
    setLoading(true);
    setRequestedWindow(parsed);
  };
  const retryLive = () => {
    pendingAnchorRef.current = {
      date: currentDate,
      latest: count > 0 && frameIndex === count - 1,
    };
    setLoading(true);
    setRetryKey((value) => value + 1);
  };

  const playToggle = () => {
    if (!count) return;
    if (playing) {
      setPlaying(false);
      return;
    }
    if (frameIndex >= count - 1) setIndex(0);
    setPlaying(true);
  };
  const stepFrame = (delta: number) => {
    setPlaying(false);
    setIndex(clamp(frameIndex + delta, 0, Math.max(0, count - 1)));
  };

  const trailWidth = Math.min(trail, Math.max(1, frameIndex + 1));
  const history = useMemo(() => {
    if (!selected || !timeframeData) return null;
    const anchorIndex = Math.max(0, frameIndex - trailWidth + 1);
    const framesBack = frameIndex - anchorIndex;
    const anchorRs = selected.rs[anchorIndex];
    const anchorMomentum = selected.momentum[anchorIndex];
    let transitionIndex = -1;
    for (let cursor = frameIndex - 1; cursor >= 0; cursor -= 1) {
      if (quadrantOf(selected.rs[cursor], selected.momentum[cursor]) !== selected.quadrant) {
        transitionIndex = cursor;
        break;
      }
    }
    const fromQuadrant =
      transitionIndex >= 0
        ? quadrantOf(selected.rs[transitionIndex], selected.momentum[transitionIndex])
        : null;
    const held = transitionIndex >= 0 ? frameIndex - transitionIndex : frameIndex + 1;
    let changesInTrail = 0;
    for (let cursor = anchorIndex + 1; cursor <= frameIndex; cursor += 1) {
      if (
        quadrantOf(selected.rs[cursor], selected.momentum[cursor]) !==
        quadrantOf(selected.rs[cursor - 1], selected.momentum[cursor - 1])
      )
        changesInTrail += 1;
    }
    return {
      anchorIndex,
      framesBack,
      anchorDate: timeframeData.dates[anchorIndex],
      rsDelta: selected.rsValue - anchorRs,
      momentumDelta: selected.momentumValue - anchorMomentum,
      prevRs:
        selected.prevRs === null ? null : selected.rsValue - selected.prevRs,
      prevMomentum:
        selected.prevMomentum === null
          ? null
          : selected.momentumValue - selected.prevMomentum,
      transitionIndex,
      transitionDate:
        transitionIndex >= 0 ? timeframeData.dates[transitionIndex + 1] : null,
      fromQuadrant,
      held,
      changesInTrail,
    };
  }, [selected, timeframeData, frameIndex, trailWidth]);

  const toggleFullscreen = async () => {
    const target = mapColumnRef.current;
    if (!target) return;
    try {
      if (document.fullscreenElement === target) await document.exitFullscreen();
      else await target.requestFullscreen();
    } catch {
      // Fullscreen can be blocked by embedding browsers; the map remains usable inline.
    }
  };

  const transitionMs = Math.min(240, Math.max(80, 680 / speed));
  const interactiveTransition = reducedMotion ? "none" : `transform ${transitionMs}ms cubic-bezier(0.22, 1, 0.36, 1)`;

  return (
    <section
      className="sector-rotation"
      aria-labelledby={titleId}
      aria-busy={loading}
    >
      <header className="sector-head">
        <div className="sector-head-copy">
          <div className="sector-title-row">
            <h2 id={titleId}>Sector rotation map</h2>
            {data && (
              <span className="sector-data-badge" data-demo={data.demo}>
                {data.demo ? "Demo data · synthetic" : "Live NSE price-index data"}
              </span>
            )}
            {loading && data && (
              <span className="sector-updating" role="status">
                Updating window…
              </span>
            )}
          </div>
          <p className="sector-subtitle">
            Relative strength versus momentum of relative strength. Custom
            calculation on aligned NSE sessions; not Relative Rotation Graph
            (RRG).
          </p>
        </div>
      </header>

      {data && (
        <div
          className="sector-toolbar"
          role="group"
          aria-label="Sector rotation controls"
        >
          <label className="sector-select">
            <span>Timeframe</span>
            <select
              aria-label="Timeframe"
              value={timeframe}
              onChange={(event) => changeTimeframe(event.target.value as Timeframe)}
            >
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
            </select>
          </label>
          <label className="sector-select">
            <span>Benchmark</span>
            <select
              aria-label="Benchmark"
              value={benchmark}
              onChange={(event) => {
                setBenchmark(event.target.value);
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
            >
              {data.benchmarks.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label className="sector-select">
            <span>Sector</span>
            <select
              aria-label="Sector"
              value={selectedKey ?? ""}
              onChange={(event) => selectSector(event.target.value || null)}
            >
              <option value="">All sectors</option>
              {data.sectors.map((sector) => (
                <option key={sector.key} value={sector.key}>
                  {sector.name}
                </option>
              ))}
            </select>
          </label>
          <div className="sector-advanced" ref={advancedRef}>
            <button
              ref={advancedButtonRef}
              type="button"
              className="sector-advanced-trigger"
              aria-expanded={advancedOpen}
              aria-haspopup="dialog"
              aria-controls={`sector-advanced-${rawId}`}
              onClick={() => setAdvancedOpen((value) => !value)}
            >
              <SlidersHorizontal size={14} aria-hidden="true" />
              Advanced
            </button>
            <div
              id={`sector-advanced-${rawId}`}
              className="sector-advanced-panel"
              role="dialog"
              aria-label="Advanced sector rotation settings"
              hidden={!advancedOpen}
            >
              <div className="sector-advanced-field">
                <label htmlFor={`sector-window-${rawId}`}>
                  Momentum window (sessions)
                  <small>
                    {MIN_WINDOW}–{MAX_WINDOW} daily sessions. Weekly playback uses{" "}
                    {Math.max(2, Math.round((Number(windowDraft) || 20) / 5))} weeks.
                  </small>
                </label>
                <div className="sector-window-input">
                  <input
                    id={`sector-window-${rawId}`}
                    aria-label="Momentum window (sessions)"
                    type="number"
                    inputMode="numeric"
                    min={MIN_WINDOW}
                    max={MAX_WINDOW}
                    step={1}
                    value={windowDraft}
                    aria-invalid={Boolean(windowError)}
                    aria-describedby={
                      windowError ? `sector-window-error-${rawId}` : undefined
                    }
                    onChange={(event) => {
                      setWindowDraft(event.target.value);
                      setWindowError("");
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        applyWindow();
                      }
                    }}
                  />
                  <span>days</span>
                </div>
              </div>
              {windowError && (
                <p
                  className="sector-window-error"
                  id={`sector-window-error-${rawId}`}
                  role="alert"
                >
                  {windowError}
                </p>
              )}
              <div className="sector-advanced-actions">
                <button type="button" onClick={applyWindow}>
                  Apply window
                </button>
                <button type="button" onClick={resetView}>
                  Reset view
                </button>
              </div>
              <p className="sector-advanced-note">
                {data.normalization}. Momentum is the percent change in the
                sector/benchmark close ratio over the window. Each frame only
                uses closes on or before its date.
              </p>
            </div>
          </div>
        </div>
      )}

      {!data ? (
        <div className="sector-map-loading" role="status">
          <span className="sector-loading-dot" aria-hidden="true" />
          Loading aligned NSE sector history…
        </div>
      ) : (
        <div className="sector-layout">
          <div className="sector-map-column" ref={mapColumnRef}>
            <div className="sector-map-card">
              <div className="sector-map-tools" role="group" aria-label="Map view controls">
                <button
                  type="button"
                  onClick={() => zoomAround(zoom * 1.35, 0.5, 0.5)}
                  disabled={zoom >= MAX_ZOOM}
                  aria-label="Zoom in"
                  title="Zoom in (Ctrl + scroll)"
                >
                  <ZoomIn size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => zoomAround(zoom / 1.35, 0.5, 0.5)}
                  disabled={zoom <= 1}
                  aria-label="Zoom out"
                  title="Zoom out"
                >
                  <ZoomOut size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => movePan(-0.18 / zoom, 0)}
                  disabled={zoom <= 1}
                  aria-label="Pan left"
                  title="Pan left"
                >
                  <MoveLeft size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => movePan(0.18 / zoom, 0)}
                  disabled={zoom <= 1}
                  aria-label="Pan right"
                  title="Pan right"
                >
                  <MoveRight size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => movePan(0, 0.18 / zoom)}
                  disabled={zoom <= 1}
                  aria-label="Pan up"
                  title="Pan up"
                >
                  <MoveUp size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => movePan(0, -0.18 / zoom)}
                  disabled={zoom <= 1}
                  aria-label="Pan down"
                  title="Pan down"
                >
                  <MoveDown size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={resetView}
                  aria-label="Reset view"
                  title="Reset zoom and pan"
                >
                  <RotateCcw size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  aria-label={fullscreen ? "Exit fullscreen" : "Expand map"}
                  title={fullscreen ? "Exit fullscreen" : "Expand map"}
                >
                  {fullscreen ? (
                    <Minimize size={16} aria-hidden="true" />
                  ) : (
                    <Expand size={16} aria-hidden="true" />
                  )}
                </button>
              </div>

              <div className="sector-svg-wrap" ref={svgWrapRef}>
                <svg
                  ref={svgRef}
                  className="sector-map-svg"
                  data-dragging={dragging}
                  data-pannable={zoom > 1}
                  viewBox={`0 0 ${geometry.W} ${geometry.H}`}
                  role="group"
                  aria-label={`Sector rotation map for ${formatDate(currentDate)} versus ${benchmarkName}. Relative strength is on the horizontal axis and momentum of relative strength is on the vertical axis. Top right Leading, bottom right Weakening, bottom left Lagging, top left Improving.`}
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                >
                  <defs>
                    <clipPath id={clipId}>
                      <rect
                        x={geometry.plotL}
                        y={geometry.plotT}
                        width={geometry.plotW}
                        height={geometry.plotH}
                      />
                    </clipPath>
                  </defs>
                  <rect
                    className="sector-plot-bg"
                    x={geometry.plotL}
                    y={geometry.plotT}
                    width={geometry.plotW}
                    height={geometry.plotH}
                  />
                  <g clipPath={`url(#${clipId})`}>
                    <rect
                      className="sector-quadrant sector-quadrant-leading"
                      x={tintX}
                      y={geometry.plotT}
                      width={Math.max(0, geometry.plotR - tintX)}
                      height={Math.max(0, tintY - geometry.plotT)}
                    />
                    <rect
                      className="sector-quadrant sector-quadrant-weakening"
                      x={tintX}
                      y={tintY}
                      width={Math.max(0, geometry.plotR - tintX)}
                      height={Math.max(0, geometry.plotB - tintY)}
                    />
                    <rect
                      className="sector-quadrant sector-quadrant-lagging"
                      x={geometry.plotL}
                      y={tintY}
                      width={Math.max(0, tintX - geometry.plotL)}
                      height={Math.max(0, geometry.plotB - tintY)}
                    />
                    <rect
                      className="sector-quadrant sector-quadrant-improving"
                      x={geometry.plotL}
                      y={geometry.plotT}
                      width={Math.max(0, tintX - geometry.plotL)}
                      height={Math.max(0, tintY - geometry.plotT)}
                    />

                    {ticksX.values.map((value) => {
                      const x = scaleX(value);
                      return (
                        <line
                          key={`gx-${value}`}
                          className="sector-grid-line"
                          x1={x}
                          y1={geometry.plotT}
                          x2={x}
                          y2={geometry.plotB}
                          vectorEffect="non-scaling-stroke"
                        />
                      );
                    })}
                    {ticksY.values.map((value) => {
                      const y = scaleY(value);
                      return (
                        <line
                          key={`gy-${value}`}
                          className="sector-grid-line"
                          x1={geometry.plotL}
                          y1={y}
                          x2={geometry.plotR}
                          y2={y}
                          vectorEffect="non-scaling-stroke"
                        />
                      );
                    })}
                    {axisXVisible && (
                      <line
                        className="sector-axis-line"
                        x1={xZero}
                        y1={geometry.plotT}
                        x2={xZero}
                        y2={geometry.plotB}
                        vectorEffect="non-scaling-stroke"
                      />
                    )}
                    {axisYVisible && (
                      <line
                        className="sector-axis-line"
                        x1={geometry.plotL}
                        y1={yZero}
                        x2={geometry.plotR}
                        y2={yZero}
                        vectorEffect="non-scaling-stroke"
                      />
                    )}

                    <text
                      className="sector-quadrant-label sector-quadrant-label-leading"
                      x={geometry.plotR - (geometry.compact ? 8 : 10)}
                      y={geometry.plotT + fonts.quad + 5}
                      textAnchor="end"
                      fontSize={fonts.quad}
                    >
                      Leading
                    </text>
                    <text
                      className="sector-quadrant-label sector-quadrant-label-weakening"
                      x={geometry.plotR - (geometry.compact ? 8 : 10)}
                      y={geometry.plotB - (geometry.compact ? 15 : 10)}
                      textAnchor="end"
                      fontSize={fonts.quad}
                    >
                      Weakening
                    </text>
                    <text
                      className="sector-quadrant-label sector-quadrant-label-lagging"
                      x={geometry.plotL + (geometry.compact ? 8 : 10)}
                      y={geometry.plotB - (geometry.compact ? 15 : 10)}
                      textAnchor="start"
                      fontSize={fonts.quad}
                    >
                      Lagging
                    </text>
                    <text
                      className="sector-quadrant-label sector-quadrant-label-improving"
                      x={geometry.plotL + (geometry.compact ? 8 : 10)}
                      y={geometry.plotT + fonts.quad + 5}
                      textAnchor="start"
                      fontSize={fonts.quad}
                    >
                      Improving
                    </text>

                    <g aria-hidden="true">
                      {nodes.map((node) => {
                        const isSelected = node.sector.key === selectedKey;
                        const dimmed = Boolean(selectedKey) && !isSelected;
                        if (node.trail.length < 2) return null;
                        const total = node.trail.length - 1;
                        return (
                          <g key={`trail-${node.sector.key}`} opacity={dimmed ? 0.24 : 1}>
                            {node.trail.slice(1).map((point, segmentIndex) => {
                              const previous = node.trail[segmentIndex];
                              const progress = (segmentIndex + 1) / total;
                              const opacity = isSelected
                                ? 0.16 + progress * 0.8
                                : 0.06 + progress * 0.5;
                              return (
                                <line
                                  key={segmentIndex}
                                  x1={previous.x}
                                  y1={previous.y}
                                  x2={point.x}
                                  y2={point.y}
                                  stroke={node.sector.color}
                                  strokeWidth={isSelected ? 2.5 : 1.35}
                                  strokeOpacity={opacity}
                                  strokeLinecap="round"
                                  vectorEffect="non-scaling-stroke"
                                />
                              );
                            })}
                          </g>
                        );
                      })}
                    </g>

                    <g>
                      {[...nodes]
                        .sort((a, b) => {
                          const weight = (key: string) =>
                            key === selectedKey ? 2 : key === hoveredKey ? 1 : 0;
                          return weight(a.sector.key) - weight(b.sector.key);
                        })
                        .map((node) => {
                          const key = node.sector.key;
                          const isSelected = key === selectedKey;
                          const isHovered = key === hoveredKey;
                          const dimmed = Boolean(selectedKey) && !isSelected;
                          const radius = geometry.compact ? 13 : 7.5;
                          const activeRadius = geometry.compact ? 16.5 : 9.5;
                          const r = isSelected || isHovered ? activeRadius : radius;
                          const label = labels.get(key);
                          let arrowPoints: string | null = null;
                          let arrowLine: { x1: number; y1: number; x2: number; y2: number } | null =
                            null;
                          if (node.hasDirection) {
                            const length = Math.hypot(node.dirX, node.dirY) || 1;
                            const ux = node.dirX / length;
                            const uy = node.dirY / length;
                            const tipDistance = r + (geometry.compact ? 13 : 9);
                            const tipX = ux * tipDistance;
                            const tipY = uy * tipDistance;
                            const headLength = geometry.compact ? 12 : 7;
                            const headWidth = geometry.compact ? 8 : 4.5;
                            const baseX = tipX - ux * headLength;
                            const baseY = tipY - uy * headLength;
                            const px = -uy * headWidth;
                            const py = ux * headWidth;
                            arrowPoints = `${tipX},${tipY} ${baseX + px},${baseY + py} ${baseX - px},${baseY - py}`;
                            arrowLine = {
                              x1: ux * (r + 2),
                              y1: uy * (r + 2),
                              x2: baseX,
                              y2: baseY,
                            };
                          }
                          return (
                            <g
                              key={key}
                              className={`sector-bubble-group${isSelected ? " is-selected" : ""}`}
                              data-sector-key={key}
                              style={{
                                transform: `translate(${node.x}px, ${node.y}px)`,
                                transition: interactiveTransition,
                              }}
                              onPointerDown={(event) => event.stopPropagation()}
                            >
                              {arrowLine && arrowPoints && (
                                <g
                                  opacity={dimmed ? 0.36 : 0.95}
                                  aria-hidden="true"
                                >
                                  <line
                                    x1={arrowLine.x1}
                                    y1={arrowLine.y1}
                                    x2={arrowLine.x2}
                                    y2={arrowLine.y2}
                                    stroke={node.sector.color}
                                    strokeWidth={geometry.compact ? 2.3 : 1.5}
                                    strokeLinecap="round"
                                    vectorEffect="non-scaling-stroke"
                                  />
                                  <polygon
                                    points={arrowPoints}
                                    fill={node.sector.color}
                                    stroke="#081016"
                                    strokeWidth={geometry.compact ? 0.8 : 0.5}
                                  />
                                </g>
                              )}
                              {isSelected && (
                                <circle
                                  r={r + (geometry.compact ? 7 : 4.5)}
                                  fill="none"
                                  stroke={node.sector.color}
                                  strokeOpacity={0.45}
                                  strokeWidth={geometry.compact ? 2 : 1.2}
                                  vectorEffect="non-scaling-stroke"
                                  aria-hidden="true"
                                />
                              )}
                              <circle
                                r={r}
                                fill={node.sector.color}
                                stroke={isSelected || isHovered ? "#f8fafc" : "#081016"}
                                strokeWidth={isSelected ? 2.4 : 1.5}
                                opacity={dimmed ? 0.34 : 1}
                                aria-hidden="true"
                              />
                              {label && (
                                <text
                                  className={`sector-bubble-label${isSelected ? " is-selected" : ""}`}
                                  x={label.dx}
                                  y={label.dy}
                                  textAnchor={label.anchor}
                                  fontSize={fonts.label}
                                  opacity={dimmed ? 0.55 : 1}
                                >
                                  {label.text}
                                </text>
                              )}
                              <circle
                                data-sector-hit={key}
                                r={r + (geometry.compact ? 11 : 7)}
                                fill="transparent"
                                role="button"
                                tabIndex={0}
                                aria-pressed={isSelected}
                                aria-label={`Inspect ${node.sector.name}: relative strength ${node.rsValue.toFixed(1)}, momentum ${formatPercent(node.momentumValue)}`}
                                className="sector-bubble-hit"
                                onPointerEnter={() => setHoveredKey(key)}
                                onPointerLeave={() =>
                                  setHoveredKey((value) => (value === key ? null : value))
                                }
                                onFocus={() => setHoveredKey(key)}
                                onBlur={() =>
                                  setHoveredKey((value) => (value === key ? null : value))
                                }
                                onClick={() => selectSector(key)}
                                onKeyDown={(event) => {
                                  if (event.key === "Enter" || event.key === " ") {
                                    event.preventDefault();
                                    selectSector(key);
                                  }
                                }}
                              >
                                <title>
                                  {node.sector.name}: {formatDate(currentDate)} · RS{" "}
                                  {node.rsValue.toFixed(1)} · momentum{" "}
                                  {formatPercent(node.momentumValue)}
                                </title>
                              </circle>
                            </g>
                          );
                        })}
                    </g>
                  </g>

                  {ticksX.values.map((value) => {
                    const x = scaleX(value);
                    if (x < geometry.plotL - 0.5 || x > geometry.plotR + 0.5) return null;
                    return (
                      <text
                        key={`tx-${value}`}
                        className="sector-tick-label"
                        x={x}
                        y={geometry.plotB + (geometry.compact ? 24 : 18)}
                        textAnchor="middle"
                        fontSize={fonts.tick}
                      >
                        {tickLabel(value, ticksX.step)}
                      </text>
                    );
                  })}
                  {ticksY.values.map((value) => {
                    const y = scaleY(value);
                    if (y < geometry.plotT - 0.5 || y > geometry.plotB + 0.5) return null;
                    return (
                      <text
                        key={`ty-${value}`}
                        className="sector-tick-label"
                        x={geometry.plotL - (geometry.compact ? 8 : 9)}
                        y={y}
                        textAnchor="end"
                        dominantBaseline="middle"
                        fontSize={fonts.tick}
                      >
                        {tickLabel(value, ticksY.step)}
                      </text>
                    );
                  })}
                  <text
                    className="sector-axis-title"
                    x={geometry.plotL + geometry.plotW / 2}
                    y={geometry.H - (geometry.compact ? 12 : 12)}
                    textAnchor="middle"
                    fontSize={fonts.axis}
                  >
                    Relative strength vs benchmark (100 = baseline)
                  </text>
                  <text
                    className="sector-axis-title"
                    transform={`translate(${geometry.compact ? 17 : 16}, ${geometry.plotT + geometry.plotH / 2}) rotate(-90)`}
                    textAnchor="middle"
                    fontSize={fonts.axis}
                  >
                    Momentum of relative strength (%)
                  </text>
                </svg>
              </div>
            </div>

            <div className="sector-playback" role="group" aria-label="Historical playback">
              <button
                type="button"
                className="sector-play-button"
                onClick={playToggle}
                disabled={count < 2}
                aria-label={playing ? "Pause history" : "Play history"}
              >
                {playing ? (
                  <Pause size={15} aria-hidden="true" />
                ) : (
                  <Play size={15} aria-hidden="true" />
                )}
                {playing ? "Pause" : "Play"}
              </button>
              <button
                type="button"
                className="sector-step-button is-prev"
                onClick={() => stepFrame(-1)}
                disabled={frameIndex <= 0}
                aria-label="Previous frame"
                title="Previous frame"
              >
                <ChevronLeft size={16} aria-hidden="true" />
              </button>
              <div className="sector-scrubber">
                <input
                  type="range"
                  aria-label="Playback date"
                  min={0}
                  max={Math.max(0, count - 1)}
                  value={frameIndex}
                  onChange={(event) => {
                    setPlaying(false);
                    setIndex(Number(event.target.value));
                  }}
                  aria-valuetext={`${formatDate(currentDate)}, frame ${frameIndex + 1} of ${count}`}
                  style={{
                    ["--sector-progress" as string]: `${
                      count > 1 ? (frameIndex / (count - 1)) * 100 : 0
                    }%`,
                  }}
                />
                <div className="sector-date-readout">
                  <time dateTime={currentDate}>{formatDate(currentDate)}</time>
                  <small>
                    Frame {frameIndex + 1} of {count} · {timeframe} ·{" "}
                    {timeframeWindow} {windowUnit} momentum
                  </small>
                </div>
              </div>
              <button
                type="button"
                className="sector-step-button is-next"
                onClick={() => stepFrame(1)}
                disabled={frameIndex >= count - 1}
                aria-label="Next frame"
                title="Next frame"
              >
                <ChevronRight size={16} aria-hidden="true" />
              </button>
              <div className="sector-speed" role="group" aria-label="Playback speed">
                {SPEEDS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={speed === value}
                    onClick={() => setSpeed(value)}
                  >
                    {value}×
                  </button>
                ))}
              </div>
              <label className="sector-trail-control">
                <span>
                  Trail <output>{trailWidth} frames</output>
                </span>
                <input
                  type="range"
                  aria-label="Trail length"
                  min={MIN_TRAIL}
                  max={MAX_TRAIL}
                  step={1}
                  value={trail}
                  onChange={(event) => setTrail(Number(event.target.value))}
                />
              </label>
            </div>

            <div className="sector-legend" aria-label="Sector legend">
              {data.sectors.map((sector) => (
                <button
                  key={sector.key}
                  type="button"
                  className="sector-legend-item"
                  aria-pressed={selectedKey === sector.key}
                  onClick={() =>
                    selectSector(selectedKey === sector.key ? null : sector.key)
                  }
                >
                  <i style={{ background: sector.color }} aria-hidden="true" />
                  {sector.name}
                </button>
              ))}
            </div>

            <p className="sector-provenance">
              <strong>Source:</strong> {data.source}
              {data.provider === "yfinance" ? " (Yahoo Finance price-index close)" : ""}
              {" · "}
              {data.session_basis} · {formatDate(data.from)} to{" "}
              {formatDate(data.as_of)}
              {typeof data.excluded_placeholder_rows === "number" &&
              data.excluded_placeholder_rows > 0
                ? ` · ${data.excluded_placeholder_rows} Yahoo holiday placeholder rows excluded`
                : ""}
              . {data.normalization}. {data.method}
            </p>
            {fallbackReason && (
              <p className="sector-fallback-note" role="status">
                Live sector history could not be loaded ({fallbackReason}). Showing
                a local synthetic demo series; not market data.{" "}
                <button type="button" onClick={retryLive} disabled={loading}>
                  Retry live data
                </button>
              </p>
            )}
            {!fallbackReason && data.demo && (
              <p className="sector-demo-note" role="status">
                Synthetic demo series; not market data. Live NSE sector history
                was not loaded for this view.
              </p>
            )}
          </div>

          <aside className="sector-panel" aria-label="Sector ranking and inspection">
            <section className="sector-inspect" aria-live="polite">
              {selected && history ? (
                <>
                  <div className="sector-inspect-head">
                    <div>
                      <span className="sector-inspect-kicker">Inspecting</span>
                      <h3>
                        <i style={{ background: selected.sector.color }} aria-hidden="true" />
                        {selected.sector.name}
                      </h3>
                    </div>
                    <button
                      type="button"
                      className="sector-clear-button"
                      onClick={() => selectSector(null)}
                      aria-label="Clear sector selection"
                      title="Clear selection"
                    >
                      ×
                    </button>
                  </div>
                  <div className="sector-quadrant-row">
                    <span className={`sector-quadrant-chip q-${selected.quadrant}`}>
                      {QUADRANT_INFO[selected.quadrant].label}
                    </span>
                    <span>{QUADRANT_INFO[selected.quadrant].blurb}</span>
                  </div>
                  <dl className="sector-metrics">
                    <div>
                      <dt>Relative strength</dt>
                      <dd>{selected.rsValue.toFixed(1)}</dd>
                      <small>{formatPercent(selected.rsValue - 100)} vs baseline</small>
                    </div>
                    <div>
                      <dt>Momentum</dt>
                      <dd>{formatPercent(selected.momentumValue)}</dd>
                      <small>
                        {timeframeWindow} {windowUnit} ratio change
                      </small>
                    </div>
                  </dl>
                  <div className="sector-history">
                    <h4>Historical change</h4>
                    <ul>
                      <li>
                        {history.framesBack > 0 ? (
                          <>
                            Over last {history.framesBack} frame
                            {history.framesBack === 1 ? "" : "s"} (since{" "}
                            {formatDate(history.anchorDate)}): RS{" "}
                            <strong>{formatSigned(history.rsDelta)} pts</strong>,
                            momentum{" "}
                            <strong>{formatSigned(history.momentumDelta)} pp</strong>.
                          </>
                        ) : (
                          "First frame in the selected window; no earlier trail frame to compare."
                        )}
                      </li>
                      <li>
                        {history.prevRs !== null && history.prevMomentum !== null ? (
                          <>
                            Previous frame: RS{" "}
                            <strong>{formatSigned(history.prevRs)} pts</strong>,
                            momentum{" "}
                            <strong>{formatSigned(history.prevMomentum)} pp</strong>.
                          </>
                        ) : (
                          "No previous frame at the start of history."
                        )}
                      </li>
                      <li>
                        {history.fromQuadrant && history.transitionDate ? (
                          <>
                            Moved from{" "}
                            <strong>{QUADRANT_INFO[history.fromQuadrant].label}</strong>{" "}
                            to <strong>{QUADRANT_INFO[selected.quadrant].label}</strong>{" "}
                            on {formatDate(history.transitionDate)}; held {history.held}{" "}
                            frame{history.held === 1 ? "" : "s"}.
                          </>
                        ) : (
                          <>
                            Held <strong>{QUADRANT_INFO[selected.quadrant].label}</strong>{" "}
                            for all {history.held} observed frame
                            {history.held === 1 ? "" : "s"}.
                          </>
                        )}
                      </li>
                      <li>
                        {history.changesInTrail} quadrant change
                        {history.changesInTrail === 1 ? "" : "s"} in the displayed
                        trail ({trailWidth} frame{trailWidth === 1 ? "" : "s"}).
                      </li>
                    </ul>
                  </div>
                </>
              ) : (
                <div className="sector-inspect-empty">
                  <h3>Inspect a sector</h3>
                  <p>
                    Select a bubble, legend chip, or ranking row to highlight its
                    trail and review relative performance, momentum, and quadrant
                    changes.
                  </p>
                </div>
              )}
            </section>

            <section className="sector-ranking-section">
              <div className="sector-ranking-head">
                <h3>Sector ranking</h3>
                <span>
                  {formatDate(currentDate)} · sorted by relative strength
                </span>
              </div>
              <ol className="sector-ranking">
                {ranked.map((node, position) => {
                  const key = node.sector.key;
                  const isSelected = selectedKey === key;
                  return (
                    <li key={key}>
                      <button
                        type="button"
                        className="sector-rank-row"
                        aria-pressed={isSelected}
                        onClick={() => selectSector(key)}
                        title={`${node.sector.name}: ${QUADRANT_INFO[node.quadrant].label}, RS ${node.rsValue.toFixed(1)}, momentum ${formatPercent(node.momentumValue)}`}
                      >
                        <span className="sector-rank-position">{position + 1}</span>
                        <span className="sector-rank-name">
                          <i
                            style={{ background: node.sector.color }}
                            aria-hidden="true"
                          />
                          <span>{node.sector.name}</span>
                        </span>
                        <span className="sector-rank-numbers">
                          <strong>{node.rsValue.toFixed(1)}</strong>
                          <small className={`q-${node.quadrant}`}>
                            {formatPercent(node.momentumValue)}
                          </small>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>
          </aside>
        </div>
      )}
    </section>
  );
}

function timeframesBenchmarkName(
  data: RotationPayload | null,
  timeframe: Timeframe,
  benchmark: string,
) {
  if (!data) return "";
  return data.timeframes[timeframe]?.benchmarks[benchmark]?.name ?? "";
}
