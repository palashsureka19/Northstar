import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Expand, Minimize, MoveDown, MoveLeft, MoveRight, MoveUp, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import PlaybackControl from "./PlaybackControl";
import { markets, type Market } from "../market";
import "./correlation-galaxy.css";

type Frame = { start: string; date: string; observations: number; matrix: number[][]; pairs: number[][]; positions: { x: number; y: number }[] };
type Galaxy = { symbols: string[]; frames: Frame[]; source: string; provider: string; as_of: string; fetched_at: string; stale: boolean; sectors: Record<string, string>; size_basis: string; sector_source: string; liquidity?: Record<string, number> };
const stockColors = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];
const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const displayDate = (date: string) => {
  const [year, month, day] = date.slice(0, 10).split("-").map(Number);
  return dateFormat.format(new Date(Date.UTC(year, month - 1, day)));
};
const dateNumber = (date: string) => { const [year, month, day] = date.split("-").map(Number); return Date.UTC(year, month - 1, day); };
const randomColors = (symbols: string[]) => {
  const shuffled = [...stockColors];
  for (let i = shuffled.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]; }
  return Object.fromEntries(symbols.map((symbol, i) => [symbol, shuffled[i]]));
};
const initial = "AAPL, MSFT, NVDA, JPM, XOM, JNJ";
const declaredSectors: Record<string, string> = { AAPL: "Technology", MSFT: "Technology", NVDA: "Technology", JPM: "Financials", XOM: "Energy", JNJ: "Healthcare" };
const fmt = (r: number) => `${r >= 0 ? "+" : ""}${r.toFixed(2)}`;
function similarityGroups(frame: Frame, visible: { name: string; i: number }[], threshold: number) {
  const remaining = new Set(visible.map(stock => stock.i));
  const groups: string[][] = [];
  while (remaining.size) {
    const first = remaining.values().next().value as number;
    const group = new Set([first]);
    for (let pass = 0; pass < visible.length; pass++) for (const i of group) for (const j of remaining) if (frame.matrix[i][j] >= threshold) group.add(j);
    groups.push(visible.filter(stock => group.has(stock.i)).map(stock => stock.name));
    for (const i of group) remaining.delete(i);
  }
  return groups;
}

export default function CorrelationGalaxy({ market }: { market: Market }) {
  const [symbols, setSymbols] = useState(() => market === "US" ? initial : markets.IN.tickers.join(", "));
  const [windowSize, setWindowSize] = useState(40);
  const [data, setData] = useState<Galaxy | null>(null);
  const [colors, setColors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [threshold, setThreshold] = useState(.75);
  const [sector, setSector] = useState("All sectors");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [trail, setTrail] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(2);
  const [playing, setPlaying] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const mapRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const update = () => setFullscreen(document.fullscreenElement === stageRef.current);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement === stageRef.current) await document.exitFullscreen();
      else await stageRef.current?.requestFullscreen();
    } catch { setError("Fullscreen is unavailable in this browser."); }
  };
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => { setReducedMotion(query.matches); if (query.matches) setPlaying(false); };
    update(); query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const run = async () => {
    setData(null); setPlaying(false);
    const tickers = symbols.split(/[\s,]+/).map(s => s.trim().toUpperCase()).filter(Boolean);
    if (tickers.length < 3 || tickers.length > 8 || new Set(tickers).size !== tickers.length) {
      setError("Enter 3–8 different stock symbols, separated by commas."); return;
    }
    setLoading(true); setError(""); setPlaying(false);
    try {
      const end = new Date();
      const start = new Date(end); start.setUTCFullYear(end.getUTCFullYear() - 2);
      const response = await fetch("/api/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "correlation_galaxy", market, tickers, sectors: Object.fromEntries(tickers.filter(s => declaredSectors[s]).map(s => [s, declaredSectors[s]])), start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10), window: windowSize, step: 5 }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(typeof payload.error === "string" ? payload.error : "Correlation history unavailable.");
      const result = payload.result as Galaxy;
      if (!Array.isArray(result.frames) || !result.frames.length || !Array.isArray(result.symbols) || result.frames.some(frame => frame.positions.length !== result.symbols.length)) throw new Error("Correlation response is incomplete.");
      setColors(randomColors(result.symbols)); setData(result); setIndex(0); setPlaying(!reducedMotion && result.frames.length > 1); setSelected(null); setSector("All sectors");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Correlation history unavailable."); }
    finally { setLoading(false); }
  };
  const frame = data?.frames[index];
  const sectors = useMemo(() => ["All sectors", ...new Set(data?.symbols.map(s => data.sectors[s] || "Unknown") || [])], [data]);
  const visible = useMemo(() => data?.symbols.map((name, i) => ({ name, i })).filter(({ name }) => sector === "All sectors" || (data.sectors[name] || "Unknown") === sector) || [], [data, sector]);
  const active = hovered || selected;
  const closest = useMemo(() => selected && frame && data ? data.symbols.map((name, i) => ({ name, r: frame.matrix[data.symbols.indexOf(selected)][i] })).filter(item => item.name !== selected && visible.some(stock => stock.name === item.name)).sort((a, b) => Math.abs(b.r) - Math.abs(a.r)).slice(0, 2).map(item => item.name) : [], [selected, frame, data, visible]);
  const edges = useMemo(() => {
    if (!frame) return [];
    return visible.flatMap(({ name, i }, k) => visible.slice(k + 1).filter(({ name: other, i: j }) => Math.abs(frame.matrix[i][j]) >= threshold || selected && (name === selected && closest.includes(other) || other === selected && closest.includes(name))).map(({ name: other, i: j }) => ({ i, j, name, other, r: frame.matrix[i][j] }))).sort((a, b) => Math.abs(b.r) - Math.abs(a.r)).slice(0, 20);
  }, [frame, visible, threshold, selected, closest]);
  const prior = index > 0 ? data?.frames[index - 1] : undefined;
  const changes = prior && frame ? visible.flatMap(({ name, i }, k) => visible.slice(k + 1).map(({ name: other, i: j }) => ({ name, other, was: Math.abs(prior.matrix[i][j]) >= threshold, now: Math.abs(frame.matrix[i][j]) >= threshold }))) : [];
  const emerging = changes.filter(change => change.now && !change.was);
  const breaking = changes.filter(change => change.was && !change.now);
  const groups = frame ? similarityGroups(frame, visible, threshold).filter(group => group.length > 1) : [];
  const previousGroups = prior ? similarityGroups(prior, visible, threshold).filter(group => group.length > 1) : [];
  const emergingGroups = groups.filter(group => !previousGroups.some(previous => group.every(name => previous.includes(name))));
  const pick = useCallback((position: number) => setIndex(position), []);
  const pickDate = (date: string) => {
    if (!date || !data) return index;
    const target = dateNumber(date);
    const nearest = data.frames.reduce((closest, current, i) => Math.abs(dateNumber(current.date) - target) < Math.abs(dateNumber(data.frames[closest].date) - target) ? i : closest, 0);
    setIndex(nearest);
    return nearest;
  };
  const position = (i: number, f = frame) => ({ x: 300 + pan.x + (f?.positions[i].x || 0) * 390 * zoom, y: 220 + pan.y + (f?.positions[i].y || 0) * 340 * zoom });
  const volumes = Object.values(data?.liquidity || {}).filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0);
  const largest = Math.max(0, ...volumes);
  const radius = (name: string) => data?.liquidity?.[name] && largest ? 7 + 7 * Math.sqrt(data.liquidity[name] / largest) : 8;
  const focused = data && active ? data.symbols.indexOf(active) : -1;
  return <section className="galaxy" role="region" aria-label="Correlation Galaxy">
    <header className="galaxy-heading"><div><h1>Correlation Galaxy</h1><p>Historical stock relationships, mapped by similarity—not sector.</p></div><span>Daily returns · historical</span></header>
    <div className="galaxy-inputs"><label>Stocks <input value={symbols} onChange={event => setSymbols(event.target.value)} aria-label="Stocks" /></label>{!data && <label>Lookback <select value={windowSize} onChange={event => setWindowSize(Number(event.target.value))}><option value={20}>20 returns</option><option value={40}>40 returns</option><option value={60}>60 returns</option></select></label>}<button type="button" disabled={loading} onClick={run}>{loading ? "Calculating…" : "Run galaxy"}</button></div>
    {error && <p role="alert" className="galaxy-error">{error}</p>}
    {!frame && <p className="galaxy-empty">Choose a basket, then run a dated study. No live quotes are displayed.</p>}
    {data && frame && <>
      <div className="galaxy-controls"><label>Date <input aria-label="Historical date" type="date" min={data.frames[0].date} max={data.frames[data.frames.length - 1].date} value={frame.date} onChange={event => { setPlaying(false); event.currentTarget.value = data.frames[pickDate(event.currentTarget.value)].date; }} /></label><span className="galaxy-date-readout">{displayDate(frame.date)}<small>Nearest available window</small></span><label>Lookback <select value={windowSize} onChange={event => setWindowSize(Number(event.target.value))} aria-label="Lookback for next study"><option value={20}>20 returns</option><option value={40}>40 returns</option><option value={60}>60 returns</option></select></label><label>Sector <select value={sector} onChange={event => setSector(event.target.value)}>{sectors.map(name => <option key={name}>{name}</option>)}</select></label><label>Correlation threshold <input aria-label="Relationship threshold" type="range" min="0.5" max="0.99" step="0.01" value={threshold} onChange={event => setThreshold(Number(event.target.value))} /> <output>{threshold.toFixed(2)}</output></label></div>
      <div className="galaxy-grid"><div className="galaxy-stage" ref={stageRef} style={{ "--galaxy-motion-duration": `${Math.min(400, 800 / playbackSpeed)}ms` } as React.CSSProperties}><div className="galaxy-map" ref={mapRef}><svg viewBox="0 0 600 440" role="img" aria-label={`Correlation map for ${displayDate(frame.date)}; positions approximate correlation distances`}>
        <defs><pattern id="galaxy-grid" width="30" height="30" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#31434c" /></pattern></defs><rect width="600" height="440" fill="url(#galaxy-grid)" />
        {trail && selected && data.frames.slice(Math.max(0, index - 9), index + 1).map((f, k, array) => { const i = data.symbols.indexOf(selected); const next = array[k + 1]; if (!next || i < 0) return null; const a = position(i, f), b = position(i, next); return <line className="galaxy-trail" key={k} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#f5d498" strokeOpacity={.18 + .6*k/array.length} strokeWidth="2" strokeDasharray="3 4" />; })}
        {edges.map(({ i, j, name, other, r }) => { const a = position(i), b = position(j); const linked = selected && (name === selected && closest.includes(other) || other === selected && closest.includes(name)); return <line key={`${i}-${j}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={r < 0 ? "#e49b95" : "#77b6a7"} strokeWidth={linked ? 2.6 : 1} opacity={selected ? linked ? .85 : .09 : active && active !== name && active !== other ? .13 : .36} strokeDasharray={r < 0 ? "5 5" : undefined} />; })}
        {visible.map(({ name, i }) => { const p = position(i), lit = active === name, related = selected && closest.includes(name); return <g key={name} className="galaxy-node" transform={`translate(${p.x} ${p.y})`} opacity={selected && !lit && !related ? .25 : active && !lit && !related ? .55 : 1}><circle r={radius(name) + (lit ? 4 : 0)} fill={colors[name] || stockColors[i % stockColors.length]} stroke={lit ? "#f1f5f6" : "#0b171c"} strokeWidth="2" /><text x="0" y="-26" textAnchor="middle">{name}</text><circle className="galaxy-target" r="23" fill="transparent" role="button" tabIndex={0} aria-label={`Select ${name}`} onMouseEnter={() => setHovered(name)} onMouseLeave={() => setHovered(null)} onFocus={() => setHovered(name)} onBlur={() => setHovered(null)} onClick={() => setSelected(name)} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelected(name); } }} /></g>; })}
      </svg><div className="galaxy-map-tools"><div aria-label="Map navigation"><button type="button" onClick={() => setZoom(z => Math.max(.6, z - .2))} aria-label="Zoom out"><ZoomOut size={16} /></button><button type="button" onClick={() => setZoom(z => Math.min(1.6, z + .2))} aria-label="Zoom in"><ZoomIn size={16} /></button><button type="button" onClick={() => setPan(p => ({ ...p, x: p.x - 35 }))} aria-label="Pan left"><MoveLeft size={16} /></button><button type="button" onClick={() => setPan(p => ({ ...p, x: p.x + 35 }))} aria-label="Pan right"><MoveRight size={16} /></button><button type="button" onClick={() => setPan(p => ({ ...p, y: p.y - 35 }))} aria-label="Pan up"><MoveUp size={16} /></button><button type="button" onClick={() => setPan(p => ({ ...p, y: p.y + 35 }))} aria-label="Pan down"><MoveDown size={16} /></button><button type="button" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} aria-label="Reset view"><RotateCcw size={16} /></button></div><button type="button" onClick={toggleFullscreen} aria-label={fullscreen ? "Exit fullscreen" : "Expand map"}>{fullscreen ? <Minimize size={16} /> : <Expand size={16} />}</button></div></div>
      <div className="galaxy-under-map"><PlaybackControl index={index} count={data.frames.length} dates={data.frames.map(f => displayDate(f.date))} onChange={pick} reducedMotion={reducedMotion} playing={playing} onPlayingChange={setPlaying} onSpeedChange={setPlaybackSpeed} /><div className="galaxy-meta"><strong>{displayDate(frame.start)} – {displayDate(frame.date)}</strong><span>{frame.observations} aligned daily returns · {data.symbols.length} stocks · {data.source}{data.stale ? " · stale provider batch" : ""}</span></div><div className="galaxy-legend" aria-label="Stock colors"><span><i className="galaxy-size-key" />Size: provider liquidity</span>{data.symbols.map(name => <span key={name}><i style={{ background: colors[name] }} />{name}</span>)}<span>Distance: approximate correlation · solid positive / dashed negative</span></div><label className="galaxy-trail-option"><input type="checkbox" checked={trail} onChange={event => setTrail(event.target.checked)} /> Show selected trail</label></div></div>
      <div className="galaxy-inspect"><p role="status">{focused >= 0 ? `${active}: ${data.sectors[active!] || "Unknown"}` : "Select a stock to inspect its relationships."}</p>{focused >= 0 && <ol className="galaxy-relations">{data.symbols.map(name => ({ name, r: frame.matrix[focused][data.symbols.indexOf(name)] })).filter(item => item.name !== active && visible.some(stock => stock.name === item.name)).sort((a, b) => Math.abs(b.r) - Math.abs(a.r)).map(item => <li key={item.name} data-close={closest.includes(item.name)}><span><i style={{ background: colors[item.name] }} />{item.name}</span><strong>{fmt(item.r)}</strong></li>)}</ol>}<div role="status" className="galaxy-changes">{emerging.length ? `Emerging: ${emerging.map(e => `${e.name}/${e.other}`).join(", ")}` : "No newly strong pairs"}<br />{breaking.length ? `Breaking: ${breaking.map(e => `${e.name}/${e.other}`).join(", ")}` : "No newly broken pairs"}</div><p>Similarity groups: {groups.length ? groups.map(group => group.join(" / ")).join("; ") : "none above threshold"}</p><p>Emerging groups: {emergingGroups.length ? emergingGroups.map(group => group.join(" / ")).join("; ") : "none"}</p><p>Strong links: {edges.filter(edge => Math.abs(edge.r) >= threshold).length} of {visible.length * (visible.length - 1) / 2} pairs · solid positive / dashed negative</p>
      <div className="galaxy-matrix-wrap" role="region" aria-label="Matrix table" tabIndex={0}><table aria-label="Correlation matrix"><caption>Pearson correlation · rounded to 2 decimals · {displayDate(frame.start)} – {displayDate(frame.date)} · {frame.observations} paired returns per cell</caption><thead><tr><th scope="col">Stock</th>{visible.map(({ name }) => <th scope="col" key={name}>{name}</th>)}</tr></thead><tbody>{visible.map(({ name, i }) => <tr key={name} data-selected={name === selected}><th scope="row"><button type="button" onClick={() => setSelected(name)}>{name}</button></th>{visible.map(({ name: other, i: j }) => <td key={other} title={`${name} / ${other}: ${frame.pairs[i][j]} observations · exact ${frame.matrix[i][j]}`} data-polarity={frame.matrix[i][j] < 0 ? "negative" : "positive"}>{frame.matrix[i][j].toFixed(2)}</td>)}</tr>)}</tbody></table></div></div></div>
      <p className="galaxy-disclosure">Map distances approximate correlations; matrix values are rounded to two decimal places (hover a cell for the unrounded value). Adjacent windows overlap. Cluster/link changes describe this sample only, not causes or forecasts. {data.size_basis}. {data.sector_source}. Updated {displayDate(data.fetched_at)} {new Date(data.fetched_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC · last close {displayDate(data.as_of)}.</p>
    </>}
  </section>;
}
