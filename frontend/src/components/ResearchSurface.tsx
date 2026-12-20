import {
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import "./research-surface.css";

type Point = { x: number; y: number };
type Cell = Point & { z: number; detail?: string };
type Props = {
  reference?: number;
  zBounds?: [number, number];
  title: string;
  xLabel: string;
  yLabel: string;
  zLabel: string;
  cells: Cell[];
  formatZ: (v: number) => string;
  selected?: Point;
  onSelect?: (x: number, y: number) => void;
  xValues?: number[];
  yValues?: number[];
  formatX?: (value: number) => string;
  formatY?: (value: number) => string;
  blankLabel?: (x: number, y: number) => string;
  strictMissing?: boolean;
  fillCard?: boolean;
  zeroLabel?: string;
};
type GridPoint = { col: number; row: number };
type Vertex = Cell & GridPoint;
const initialCamera = { yaw: 0.55, pitch: 0.58 };
const key = ({ x, y }: Point) => `${x}:${y}`;
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 });

function gridFor(
  cells: Cell[],
  reference = 0,
  zBounds?: [number, number],
  xValues?: number[],
  yValues?: number[],
  strictMissing = false,
) {
  const valid = cells.filter(({ x, y, z }) => [x, y, z].every(Number.isFinite));
  const xs = [...new Set(xValues ?? valid.map((c) => c.x))].sort(
    (a, b) => a - b,
  );
  const ys = [...new Set(yValues ?? valid.map((c) => c.y))].sort(
    (a, b) => b - a,
  );
  const points = valid.map((c) => ({
    ...c,
    col: xs.indexOf(c.x),
    row: ys.indexOf(c.y),
  }));
  const lookup = new Map(points.map((p) => [key(p), p]));
  const rows = ys.map((y) => xs.map((x) => lookup.get(key({ x, y }))));
  const low = zBounds?.[0] ?? Math.min(0, ...points.map((p) => p.z));
  const high = zBounds?.[1] ?? Math.max(0, ...points.map((p) => p.z));
  const extent = Math.max(high, -low) || 1;
  const color = (z: number) =>
    `color-mix(in srgb, var(--surface-${z < reference ? "loss" : "gain"}) ${100 * Math.sqrt(Math.min(1, Math.abs(z - reference) / extent))}%, #353535)`;
  const triangles: Vertex[][] = [];
  for (let r = 1; r < ys.length; r++) {
    for (let c = 1; c < xs.length; c++) {
      const corners = [
        rows[r - 1][c - 1],
        rows[r - 1][c],
        rows[r][c],
        rows[r][c - 1],
      ].filter((p) => p !== undefined);
      if (strictMissing && corners.length !== 4) continue;
      if (corners.length >= 3) triangles.push(corners.slice(0, 3));
      if (corners.length === 4)
        triangles.push([corners[0], corners[2], corners[3]]);
    }
  }
  // Intersect the same triangular facets in both views, including exact zero edges.
  const segments = triangles
    .map((triangle) => {
      const hits: GridPoint[] = [];
      triangle.forEach((a, i) => {
        const b = triangle[(i + 1) % 3];
        if (a.z === reference) hits.push(a);
        if ((a.z - reference) * (b.z - reference) < 0) {
          const t = (a.z - reference) / (a.z - b.z);
          hits.push({
            col: a.col + (b.col - a.col) * t,
            row: a.row + (b.row - a.row) * t,
          });
        }
      });
      return hits;
    })
    .filter((hits) => hits.length === 2);
  const contour = (project: (p: GridPoint) => string) =>
    segments.map(([a, b]) => `M${project(a)}L${project(b)}`).join("");
  return {
    points,
    lookup,
    xs,
    ys,
    low,
    high,
    rows,
    triangles,
    color,
    contour,
    hasContour: segments.length > 0,
  };
}

function sceneFor(
  grid: ReturnType<typeof gridFor>,
  { yaw, pitch }: typeof initialCamera,
  formatX = number.format,
  formatY = number.format,
  fillCard = false,
) {
  const { xs, ys, low, high, triangles, points } = grid;
  const lastX = xs.length - 1,
    lastY = ys.length - 1;
  const sin = Math.sin(yaw),
    cos = Math.cos(yaw);
  const nearX = sin > 0 ? lastX : 0,
    nearY = cos > 0 ? lastY : 0;
  const width = fillCard ? 540 : 450,
    depthSize = fillCard ? 345 : 296;
  const halfDepth =
    (width / 2) * Math.abs(sin) + (depthSize / 2) * Math.abs(cos);
  const height = (fillCard ? 210 : 180) * Math.cos(pitch);
  const middle = halfDepth * Math.sin(pitch) + height / 2 + 30;
  const project = ({ col, row }: GridPoint, z: number) => {
    const u = lastX ? width * (col / lastX - 0.5) : 0;
    const v = lastY ? depthSize * (row / lastY - 0.5) : 0;
    const depth = u * sin + v * cos;
    const x = (fillCard ? 420 : 388) + u * cos - v * sin;
    const y =
      middle +
      depth * Math.sin(pitch) -
      ((z - (high + low) / 2) / (high - low || 1)) * height;
    return { x, y, depth, xy: `${x},${y}` };
  };
  const plotted = points.map((cell) => ({ ...project(cell, cell.z), cell }));
  // For a height field, the horizontal part of the camera ray orders overlapping faces.
  const faces = triangles
    .map((triangle, id) => {
      const [a, b, c] = triangle.map((p) => project(p, p.z));
      return {
        id,
        depth: a.depth + b.depth + c.depth,
        coords: `${a.xy} ${b.xy} ${c.xy}`,
        fill: grid.color((triangle[0].z + triangle[1].z + triangle[2].z) / 3),
      };
    })
    .sort((a, b) => a.depth - b.depth);
  const box = (z: number) =>
    [
      [0, 0],
      [lastX, 0],
      [lastX, lastY],
      [0, lastY],
    ]
      .map(([col, row]) => project({ col, row }, z).xy)
      .join(" ");
  const floor = (col: number, row: number) => project({ col, row }, low);
  const left = { col: cos > 0 ? 0 : lastX, row: sin > 0 ? lastY : 0 };
  const zTicks = [...new Set([low, 0, high])].filter(
    (z) => !z || (Math.abs(z) * height) / (high - low) > 18,
  );
  const ticks: (Point & { label: string })[] = [];
  const tick = ({ x, y }: Point, label: string) => {
    if (
      !ticks.some(
        (t) =>
          Math.abs(t.y - y) < 20 &&
          Math.abs(t.x - x) < (label.length + t.label.length) * 5 + 8,
      )
    ) {
      ticks.push({ x, y, label });
    }
  };
  // Prioritize the ends of each axis when rotation foreshortens the grid.
  for (const fraction of [0, 1, 0.5, 0.25, 0.75]) {
    const i = Math.round(lastX * fraction),
      j = Math.round(lastY * fraction);
    tick(floor(i, nearY), `X ${formatX(xs[i])}`);
    tick(floor(nearX, j), `Y ${formatY(ys[j])}`);
  }
  return {
    project,
    plotted,
    faces,
    box,
    floor,
    left,
    zTicks,
    ticks,
    lastX,
    lastY,
    viewBox: `0 0 ${fillCard ? 840 : 760} ${middle * 2 + 36}`,
  };
}

export default function ResearchSurface({
  reference = 0,
  zBounds,
  title,
  xLabel,
  yLabel,
  zLabel,
  cells,
  formatZ,
  selected,
  onSelect,
  xValues,
  yValues,
  formatX = number.format,
  formatY = number.format,
  blankLabel,
  strictMissing = false,
  fillCard = false,
  zeroLabel,
}: Props) {
  const [heatmap, setHeatmap] = useState(false);
  const [camera, setCamera] = useState(initialCamera);
  const [hover, setHover] = useState<Point>();
  const [picked, setPicked] = useState<Point>();
  const drag = useRef<{
    x: number;
    y: number;
    start: typeof camera;
    target?: Cell;
    moved: boolean;
  } | null>(null);
  const grid = useMemo(
    () =>
      gridFor(cells, reference, zBounds, xValues, yValues, strictMissing),
    [cells, reference, zBounds, xValues, yValues, strictMissing],
  );
  const scene = useMemo(
    () => sceneFor(grid, camera, formatX, formatY, fillCard),
    [grid, camera, formatX, formatY, fillCard],
  );
  const {
    xs,
    ys,
    rows,
    points,
    lookup,
    low,
    high,
    color,
    contour,
    hasContour,
  } = grid;
  const { project, plotted, floor, left, lastX, lastY } = scene;
  const selection = selected ?? picked;
  const current = selection && lookup.get(key(selection));
  const active = (hover && lookup.get(key(hover))) ?? current;
  const marker = active && project(active, active.z);
  const select = (p: Cell) => {
    setPicked(p);
    onSelect?.(p.x, p.y);
  };

  function nearest(event: PointerEvent<SVGSVGElement>) {
    if (!plotted.length) return;
    const matrix = event.currentTarget.getScreenCTM();
    if (!matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(
      matrix.inverse(),
    );
    const distance = (p: Point) => Math.hypot(p.x - point.x, p.y - point.y);
    const best = plotted.reduce((a, b) => (distance(a) < distance(b) ? a : b));
    if (distance(best) <= 18 || event.target instanceof SVGPolygonElement)
      return best.cell;
  }

  function move(event: PointerEvent<SVGSVGElement>) {
    const pan = drag.current;
    if (!pan) return setHover(nearest(event));
    const dx = event.clientX - pan.x,
      dy = event.clientY - pan.y;
    if (!pan.moved && Math.hypot(dx, dy) < 4) return;
    pan.moved = true;
    setHover(undefined);
    setCamera({
      yaw: pan.start.yaw - dx * 0.009,
      pitch: Math.max(0.22, Math.min(1.25, pan.start.pitch + dy * 0.008)),
    });
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, p: Vertex) {
    const dx =
      Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft");
    const dy =
      Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp");
    if (!dx && !dy) return;
    event.preventDefault();
    const table = event.currentTarget.closest("table");
    let col = p.col + dx,
      row = p.row + dy;
    while (col >= 0 && col <= lastX && row >= 0 && row <= lastY) {
      if (rows[row][col])
        return table?.rows[row + 1].cells[col + 1]
          .querySelector("button")
          ?.focus();
      col += dx;
      row += dy;
    }
  }

  if (!points.length && (!xValues?.length || !yValues?.length))
    return (
      <section className="research-surface">
        <h3>{title}</h3>No data to plot.
      </section>
    );
  const tabStop = active ?? points[0];
  const zero = project(left, 0);
  return (
    <section className="research-surface" aria-label={title}>
      <div className="surface-head">
        <h3>{title}</h3>
        <div className="surface-controls">
          <button
            type="button"
            aria-pressed={!heatmap}
            onClick={() => setHeatmap(false)}
          >
            3D surface
          </button>
          <button
            type="button"
            aria-pressed={heatmap}
            onClick={() => setHeatmap(true)}
          >
            2D heatmap
          </button>
          {!heatmap && (
            <button type="button" onClick={() => setCamera(initialCamera)}>
              Reset view
            </button>
          )}
        </div>
      </div>
      <div className="surface-readout">
        <span>
          X · {xLabel} <b>{active ? formatX(active.x) : "—"}</b>
        </span>
        <span>
          Y · {yLabel} <b>{active ? formatY(active.y) : "—"}</b>
        </span>
        <span>
          Z · {zLabel} <b>{active ? formatZ(active.z) : "—"}</b>
        </span>
        {points.some((p) => p.detail) && (
          <span className="surface-detail">
            {active?.detail ?? "Select a cell for details."}
          </span>
        )}
      </div>
      {heatmap ? (
        <div
          className="surface-scroll"
          role="region"
          tabIndex={0}
          aria-label={`${title}, scrollable heatmap`}
        >
          <div
            className="surface-grid"
            style={{ minWidth: `${4.5 + xs.length * 5.5}rem` }}
          >
            <table
              aria-label={`${zLabel} by ${xLabel} in columns and ${yLabel} in rows`}
              onPointerLeave={() => setHover(undefined)}
            >
              <thead>
                <tr>
                  <th scope="col">Y / X</th>
                  {xs.map((x) => (
                    <th scope="col" key={x}>
                      {formatX(x)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={ys[i]}>
                    <th scope="row">{formatY(ys[i])}</th>
                    {row.map((p, j) => (
                      <td
                        key={xs[j]}
                        title={!p ? blankLabel?.(xs[j], ys[i]) : undefined}
                        aria-label={!p ? blankLabel?.(xs[j], ys[i]) : undefined}
                        style={{ backgroundColor: p ? color(p.z) : undefined }}
                      >
                        {p ? (
                          <button
                            type="button"
                            data-x={p.x}
                            data-y={p.y}
                            aria-pressed={p === current}
                            tabIndex={p === tabStop ? 0 : -1}
                            aria-label={`${xLabel} ${formatX(p.x)}, ${yLabel} ${formatY(p.y)}, ${zLabel} ${formatZ(p.z)} ${p.detail ?? ""}`}
                            onPointerEnter={() => setHover(p)}
                            onPointerLeave={() => setHover(undefined)}
                            onFocus={() => setHover(p)}
                            onBlur={() => setHover(undefined)}
                            onKeyDown={(e) => navigate(e, p)}
                            onClick={() => select(p)}
                          >
                            <span>{formatZ(p.z)}</span>
                          </button>
                        ) : (
                          "—"
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {hasContour && (
              <svg
                aria-hidden="true"
                viewBox={`0 0 ${xs.length} ${ys.length}`}
                preserveAspectRatio="none"
              >
                <path
                  className="surface-contour"
                  d={contour((p) => `${p.col + 0.5},${p.row + 0.5}`)}
                />
              </svg>
            )}
          </div>
        </div>
      ) : (
        <div className="surface-stage">
          <svg
            className="surface-mesh"
            role="img"
            aria-label={`${title}. X: ${xLabel}. Y: ${yLabel}. Z: ${zLabel}. Use 2D heatmap for keyboard selection.`}
            viewBox={scene.viewBox}
            onPointerMove={move}
            onPointerLeave={() => setHover(undefined)}
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = {
                x: event.clientX,
                y: event.clientY,
                start: camera,
                target: nearest(event),
                moved: false,
              };
            }}
            onPointerUp={(event) => {
              if (!event.isPrimary || !drag.current) return;
              if (!drag.current.moved && drag.current.target)
                select(drag.current.target);
              drag.current = null;
            }}
            onLostPointerCapture={() => {
              drag.current = null;
            }}
          >
            <g pointerEvents="none" fill="none" stroke="#293a46">
              {xs.map((x, i) => (
                <polyline
                  key={x}
                  points={`${floor(i, 0).xy} ${floor(i, lastY).xy}`}
                />
              ))}
              {ys.map((y, i) => (
                <polyline
                  key={y}
                  points={`${floor(0, i).xy} ${floor(lastX, i).xy}`}
                />
              ))}
              <polyline
                points={`${project(left, low).xy} ${project(left, high).xy}`}
                stroke="#758598"
              />
              <polygon
                className="surface-zero-plane"
                points={scene.box(reference)}
              />
            </g>
            <g
              stroke="#0b1116"
              strokeOpacity={fillCard ? ".18" : ".45"}
              strokeWidth={fillCard ? ".55" : ".8"}
            >
              {scene.faces.map((f) => (
                <polygon
                  data-surface-facet="true"
                  key={f.id}
                  points={f.coords}
                  fill={f.fill}
                />
              ))}
            </g>
            {plotted.map(({ x, y, cell }) => (
              <circle
                key={key(cell)}
                data-x={cell.x}
                data-y={cell.y}
                cx={x}
                cy={y}
                r="2"
                fill={color(cell.z)}
              />
            ))}
            {hasContour && (
              <path
                className="surface-contour"
                d={contour((p) => project(p, reference).xy)}
              />
            )}
            {zeroLabel && (
              <text
                className="surface-zero-label"
                textAnchor="middle"
                x={project({ col: lastX / 2, row: lastY / 2 }, 0).x}
                y={project({ col: lastX / 2, row: lastY / 2 }, 0).y - 10}
              >
                {zeroLabel}
              </text>
            )}
            {marker && (
              <circle
                pointerEvents="none"
                cx={marker.x}
                cy={marker.y}
                r="5"
                stroke="white"
                strokeWidth="2"
                fill="#0b1116"
              />
            )}
            <g textAnchor="middle" pointerEvents="none">
              {scene.ticks.map(({ x, y, label }) => (
                <text key={label} x={x} y={y + 25}>
                  {label}
                </text>
              ))}
              {scene.zTicks.map((z) => (
                <text
                  key={z}
                  x={zero.x - 10}
                  y={project(left, z).y + 4}
                  textAnchor="end"
                >
                  Z {formatZ(z)}
                </text>
              ))}
            </g>
          </svg>
        </div>
      )}
      <div className="surface-legend">
        {low < 0 && (
          <span>
            <i style={{ background: color(low) }} />
            {formatZ(low)}
          </span>
        )}
        <span>
          <i className={hasContour ? "surface-line" : "surface-reference"} />
          {zeroLabel ??
            `${formatZ(reference)} ${hasContour ? "contour" : "reference"}`}
        </span>
        {high > 0 && (
          <span>
            <i style={{ background: color(high) }} />
            {formatZ(high)}
          </span>
        )}
        <span>
          {heatmap
            ? "Use arrow keys to inspect cells. Enter selects."
            : "Drag to rotate. Click a point to select."}
        </span>
      </div>
    </section>
  );
}
