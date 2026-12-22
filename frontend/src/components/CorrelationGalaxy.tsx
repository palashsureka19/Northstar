import { useCallback, useEffect, useMemo, useState } from "react";
import PlaybackControl from "./PlaybackControl";
import "./correlation-galaxy.css";

type Frame = { start: string; date: string; observations: number; matrix: number[][]; pairs: number[][]; positions: { x: number; y: number }[] };
type Galaxy = { symbols: string[]; frames: Frame[]; source: string; provider: string; as_of: string; fetched_at: string; stale: boolean; sectors: Record<string, string>; size_basis: string; sector_source: string; liquidity?: Record<string, number> };
const palette: Record<string, string> = { Technology: "#338ced", Financials: "#e76624", Energy: "#00a888", Other: "#a6afb8", Unknown: "#a6afb8" };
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

export default function CorrelationGalaxy() {
  const [symbols, setSymbols] = useState(initial);
  const [market, setMarket] = useState("US");
  const [windowSize, setWindowSize] = useState(40);
  const [data, setData] = useState<Galaxy | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [threshold, setThreshold] = useState(.75);
  const [sector, setSector] = useState("All sectors");
  const [zoom, setZoom] = useState(1);
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update(); query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const run = async () => {
    setData(null);
    const tickers = symbols.split(/[\s,]+/).map(s => s.trim().toUpperCase()).filter(Boolean);
    if (tickers.length < 3 || tickers.length > 8 || new Set(tickers).size !== tickers.length) {
      setError("Enter 3–8 different stock symbols, separated by commas."); return;
    }
    setLoading(true); setError("");
    try {
      const end = new Date();
      const start = new Date(end); start.setUTCFullYear(end.getUTCFullYear() - 2);
      const response = await fetch("/api/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "correlation_galaxy", market, tickers, sectors: Object.fromEntries(tickers.filter(s => declaredSectors[s]).map(s => [s, declaredSectors[s]])), start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10), window: windowSize, step: 5 }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(typeof payload.error === "string" ? payload.error : "Correlation history unavailable.");
      const result = payload.result as Galaxy;
      if (!Array.isArray(result.frames) || !result.frames.length || !Array.isArray(result.symbols) || result.frames.some(frame => frame.positions.length !== result.symbols.length)) throw new Error("Correlation response is incomplete.");
      setData(result); setIndex(result.frames.length - 1); setSelected(null); setSector("All sectors");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Correlation history unavailable."); }
    finally { setLoading(false); }
  };
  const frame = data?.frames[index];
  const sectors = useMemo(() => ["All sectors", ...new Set(data?.symbols.map(s => data.sectors[s] || "Unknown") || [])], [data]);
  const visible = useMemo(() => data?.symbols.map((name, i) => ({ name, i })).filter(({ name }) => sector === "All sectors" || (data.sectors[name] || "Unknown") === sector) || [], [data, sector]);
  const active = hovered || selected;
  const edges = useMemo(() => {
    if (!frame) return [];
    return visible.flatMap(({ name, i }, k) => visible.slice(k + 1).filter(({ i: j }) => Math.abs(frame.matrix[i][j]) >= threshold).map(({ name: other, i: j }) => ({ i, j, name, other, r: frame.matrix[i][j] }))).sort((a, b) => Math.abs(b.r) - Math.abs(a.r)).slice(0, 20);
  }, [frame, visible, threshold]);
  const prior = index > 0 ? data?.frames[index - 1] : undefined;
  const changes = prior && frame ? visible.flatMap(({ name, i }, k) => visible.slice(k + 1).map(({ name: other, i: j }) => ({ name, other, was: Math.abs(prior.matrix[i][j]) >= threshold, now: Math.abs(frame.matrix[i][j]) >= threshold }))) : [];
  const emerging = changes.filter(change => change.now && !change.was);
  const breaking = changes.filter(change => change.was && !change.now);
  const groups = frame ? similarityGroups(frame, visible, threshold).filter(group => group.length > 1) : [];
  const previousGroups = prior ? similarityGroups(prior, visible, threshold).filter(group => group.length > 1) : [];
  const emergingGroups = groups.filter(group => !previousGroups.some(previous => group.every(name => previous.includes(name))));
  const pick = useCallback((position: number) => setIndex(position), []);
  const position = (i: number, f = frame) => ({ x: 300 + (f?.positions[i].x || 0) * 390 * zoom, y: 220 + (f?.positions[i].y || 0) * 340 * zoom });
  const volumes = Object.values(data?.liquidity || {}).filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0);
  const largest = Math.max(0, ...volumes);
  const radius = (name: string) => data?.liquidity?.[name] && largest ? 7 + 7 * Math.sqrt(data.liquidity[name] / largest) : 8;
  const focused = data && active ? data.symbols.indexOf(active) : -1;
  return <section className="galaxy" role="region" aria-label="Correlation Galaxy">
    <header className="galaxy-heading"><div><h2>Correlation Galaxy</h2><p>Historical stock relationships, mapped by similarity—not sector.</p></div><span>Daily returns · historical</span></header>
    <div className="galaxy-inputs"><label>Market <select value={market} onChange={event => setMarket(event.target.value)}><option value="US">US</option><option value="IN">India</option></select></label><label>Stocks <input value={symbols} onChange={event => setSymbols(event.target.value)} aria-label="Stocks" /></label><label>Window <select value={windowSize} onChange={event => setWindowSize(Number(event.target.value))}><option value={20}>20 returns</option><option value={40}>40 returns</option><option value={60}>60 returns</option></select></label><button type="button" disabled={loading} onClick={run}>{loading ? "Calculating…" : "Run galaxy"}</button></div>
    {error && <p role="alert" className="galaxy-error">{error}</p>}
    {!frame && <p className="galaxy-empty">Choose a basket, then run a dated study. No live quotes are displayed.</p>}
    {data && frame && <>
      <div className="galaxy-meta"><strong>{frame.start} – {frame.date}</strong><span>{frame.observations} aligned daily returns · {data.symbols.length} stocks · {data.source}{data.stale ? " · stale provider batch" : ""}</span></div>
      <PlaybackControl index={index} count={data.frames.length} dates={data.frames.map(f => f.date)} onChange={pick} reducedMotion={reducedMotion} />
      <div className="galaxy-controls"><label>Relationship threshold <input type="range" min="0.5" max="0.99" step="0.01" value={threshold} onChange={event => setThreshold(Number(event.target.value))} /> <output>{threshold.toFixed(2)}</output></label><label>Sector <select value={sector} onChange={event => setSector(event.target.value)}>{sectors.map(name => <option key={name}>{name}</option>)}</select></label><div aria-label="Map zoom"><button type="button" onClick={() => setZoom(z => Math.max(.6, z - .2))} aria-label="Zoom out">−</button><button type="button" onClick={() => setZoom(z => Math.min(1.6, z + .2))} aria-label="Zoom in">+</button></div></div>
      <div className="galaxy-legend" aria-label="Sector colors">{["Technology", "Financials", "Energy", "Other / unknown"].map((name, i) => <span key={name}><i style={{ background: [palette.Technology, palette.Financials, palette.Energy, palette.Other][i] }} />{name}</span>)}</div>
      <div className="galaxy-grid"><div className="galaxy-map"><svg viewBox="0 0 600 440" role="img" aria-label={`Correlation map for ${frame.date}; positions approximate correlation distances`}>
        <defs><pattern id="galaxy-grid" width="30" height="30" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#31434c" /></pattern></defs><rect width="600" height="440" fill="url(#galaxy-grid)" />
        {selected && data.frames.slice(Math.max(0, index - 9), index + 1).map((f, k, array) => { const i = data.symbols.indexOf(selected); const next = array[k + 1]; if (!next || i < 0) return null; const a = position(i, f), b = position(i, next); return <line key={k} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#f5d498" strokeOpacity={.18 + .6*k/array.length} strokeWidth="2" strokeDasharray="3 4" />; })}
        {edges.map(({ i, j, name, other, r }) => { const a = position(i), b = position(j); return <line key={`${i}-${j}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={r < 0 ? "#e49b95" : "#77b6a7"} strokeWidth={Math.abs(r) * 2} opacity={active && active !== name && active !== other ? .13 : .55} strokeDasharray={r < 0 ? "5 5" : undefined} />; })}
        {visible.map(({ name, i }) => { const p = position(i), lit = active === name; return <g key={name} className="galaxy-node" transform={`translate(${p.x} ${p.y})`} opacity={active && !lit ? .55 : 1}><circle r={radius(name) + (lit ? 13 : 9)} fill={palette[data.sectors[name]] || palette.Unknown} opacity=".15" /><circle r={radius(name) + (lit ? 3 : 0)} fill={palette[data.sectors[name]] || palette.Unknown} stroke="#0b171c" strokeWidth="2" /><text x="0" y="-26" textAnchor="middle">{name}</text></g>; })}
      </svg><div className="galaxy-hits">{visible.map(({ name, i }) => { const p = position(i); return <button key={name} type="button" style={{ left: `${p.x/6}%`, top: `${p.y/4.4}%` }} onMouseEnter={() => setHovered(name)} onMouseLeave={() => setHovered(null)} onFocus={() => setHovered(name)} onBlur={() => setHovered(null)} onClick={() => setSelected(name)} aria-label={name} title={name}>{name}</button>; })}</div></div>
      <div className="galaxy-inspect"><p role="status">{focused >= 0 ? `${active}: ${data.sectors[active!] || "Unknown"} · ${data.symbols.filter(name => name !== active).map(name => `${name} ${fmt(frame.matrix[focused][data.symbols.indexOf(name)])}`).join(" · ")}` : "Select a stock to inspect its relationships and trail."}</p><div role="status" className="galaxy-changes">{emerging.length ? `Emerging: ${emerging.map(e => `${e.name}/${e.other}`).join(", ")}` : "No newly strong pairs"}<br />{breaking.length ? `Breaking: ${breaking.map(e => `${e.name}/${e.other}`).join(", ")}` : "No newly broken pairs"}</div><p>Similarity groups: {groups.length ? groups.map(group => group.join(" / ")).join("; ") : "none above threshold"}</p><p>Emerging groups: {emergingGroups.length ? emergingGroups.map(group => group.join(" / ")).join("; ") : "none"}</p><p>Strong links: {edges.length} of {visible.length * (visible.length - 1) / 2} pairs · solid positive / dashed negative</p></div></div>
      <div className="galaxy-matrix-wrap" role="region" aria-label="Matrix table" tabIndex={0}><table aria-label="Correlation matrix"><caption>Exact Pearson correlations · {frame.start} – {frame.date} · {frame.observations} paired returns per cell</caption><thead><tr><th scope="col">Stock</th>{visible.map(({ name }) => <th scope="col" key={name}>{name}</th>)}</tr></thead><tbody>{visible.map(({ name, i }) => <tr key={name} data-selected={name === selected}><th scope="row"><button type="button" onClick={() => setSelected(name)}>{name}</button></th>{visible.map(({ name: other, i: j }) => <td key={other} title={`${name} / ${other}: ${frame.pairs[i][j]} observations`} data-polarity={frame.matrix[i][j] < 0 ? "negative" : "positive"}>{fmt(frame.matrix[i][j])}</td>)}</tr>)}</tbody></table></div>
      <p className="galaxy-disclosure">Map distances approximate correlations; read the matrix for exact values. Adjacent windows overlap. Cluster/link changes describe this sample only, not causes or forecasts. {data.size_basis}. {data.sector_source}. Updated {data.fetched_at} · last close {data.as_of}.</p>
    </>}
  </section>;
}
