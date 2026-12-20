import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { SmaRun } from './SmaReport'
import ResearchSurface from './ResearchSurface'
import TimeSeriesChart from './TimeSeriesChart'
import './start-date-surface.css'

type Settings = {
  ticker: string; market: string; currency: string; source: string; start: string; end: string
  history_from: string; history_to: string; fast: number; slow: number; fee: number; slippage: number
  capital: number; synthetic: boolean; total_start_months: number; displayed_start_months: number
}
type Complete = {
  status: 'complete'; month: string; months: number; x: number; y: number; start: string; end: string
  strategy_return: number; buy_hold_return: number; excess_pp: number; max_drawdown: number; fills: number
}
type Blank = { status: 'unfinished_horizon' | 'partial_start_month' | 'insufficient_warmup' | 'missing_history'; month: string; months: number; x: number; y: number }
type Sweep = { settings: Settings; months: string[]; horizons: number[]; cells: (Complete | Blank)[]; summary: { wins: number; complete: number } }
type Replay = { settings: Settings; cell: Complete; replay: { dates: string[]; strategy: number[]; buy_hold: number[]; fills: { date: string; side: string; price: number }[] } }
const percent = (value: number) => `${(value * 100).toFixed(2)}%`
const pp = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(2)} pp`
const monthIndex = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1
const monthLabel = (index: number) => `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}`
const horizonLabel = (months: number) => `${months} months`
const reasons = { unfinished_horizon: 'Unfinished horizon', partial_start_month: 'Partial start month', insufficient_warmup: 'Insufficient warmup', missing_history: 'Missing history' }
const describe = (cell: Complete) => `${cell.start} to ${cell.end} · SMA ${percent(cell.strategy_return)} · buy & hold ${percent(cell.buy_hold_return)} · difference ${pp(cell.excess_pp)} · max drawdown ${percent(cell.max_drawdown)} · ${cell.fills} fills`

function snapshot(run: SmaRun | null): Record<string, unknown> | null {
  if (!run?.parameters || !run.fast || !run.slow || !run.market || !run.currency || !run.result.price_series?.length) return null
  return { ...run.parameters, ticker: run.ticker, market: run.market, currency: run.currency,
    fast: run.fast, slow: run.slow, source: run.source,
    csv: 'date,close\n' + run.result.price_series.map(price => `${price.date},${price.value}`).join('\n') }
}

export default function StartDateSurface({ run }: { run: SmaRun | null }) {
  const [sweep, setSweep] = useState<Sweep>()
  const [replay, setReplay] = useState<Replay>()
  const [body, setBody] = useState<Record<string, unknown>>()
  const [selected, setSelected] = useState<{ x: number; y: number }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  const replayPanel = useRef<HTMLElement>(null)
  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => { if (replay) replayPanel.current?.focus({ preventScroll: true }) }, [replay])

  async function calculate(input: Record<string, unknown>, selection?: Complete) {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setError('')
    setReplay(undefined)
    if (!selection) { setSweep(undefined); setSelected(undefined) }
    else setSelected({ x: selection.x, y: selection.y })
    try {
      const response = await fetch('/api/analyze', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({ ...input, kind: 'sma_start_dates', ...(selection ? { replay: { month: selection.month, months: selection.months } } : {}) }),
      })
      const payload = await response.json()
      if (controller.signal.aborted) return
      if (!response.ok || !payload.result?.settings) throw new Error(payload.error || 'Start-date analysis unavailable.')
      if (selection) {
        if (payload.result.cell?.status !== 'complete' || !Array.isArray(payload.result.replay?.dates)) throw new Error('Replay returned an invalid window.')
        setReplay(payload.result)
      } else {
        if (!Array.isArray(payload.result.cells) || !payload.result.summary) throw new Error('Start-date analysis returned an invalid grid.')
        setSweep(payload.result)
        setBody(input)
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not reach the analysis server.')
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  const original = snapshot(run)
  const complete = sweep?.cells.filter((cell): cell is Complete => cell.status === 'complete') ?? []
  const blanks = sweep?.cells.filter((cell): cell is Blank => cell.status !== 'complete') ?? []
  const settings = sweep?.settings
  const money = (value: number) => new Intl.NumberFormat(settings?.currency === 'INR' ? 'en-IN' : 'en-US', {
    style: 'currency', currency: settings?.currency ?? 'USD', maximumFractionDigits: 2,
  }).format(value)
  return <section className="sma-panel start-date-surface" aria-label="Start-Date Surface" aria-busy={busy}>
    <div className="start-date-heading"><h2>Start-Date Surface</h2><div className="start-date-actions">
      {original && <Button type="button" disabled={busy} onClick={() => void calculate(original)}>Test start dates</Button>}
      <Button type="button" variant="outline" disabled={busy} onClick={() => void calculate({ example: true })}>Run synthetic example</Button>
    </div></div>
    {!original && run && <p className="sma-meta">This saved run lacks its original settings, market, or prices. Rerun it to test its start dates.</p>}
    {!sweep && run && <p className="sma-meta">{run.ticker} · {run.currency ?? 'Currency unrecorded'} · {run.source} · {run.from} – {run.to}</p>}
    {busy && <p role="status">{selected ? 'Opening exact replay…' : 'Testing recorded history…'}</p>}
    {error && <p role="alert" className="error-box">{error}</p>}
    {sweep && settings && <>
      <p className="start-date-source">{settings.ticker} · {settings.currency} · {settings.source} · {settings.history_from} – {settings.history_to}</p>
      <p className="sma-meta">Open in 3D by default; switch to 2D heatmap for keyboard selection.</p>
      <p className="start-date-summary" role="status">{sweep.summary.complete > 0
        ? `Beat buy-and-hold in ${sweep.summary.wins} of ${sweep.summary.complete} complete 12-month windows.`
        : 'No complete 12-month windows (0 supported by this history and warmup).'}</p>
      <p className="sma-meta">Overlapping historical windows, not a probability.</p>
      {settings.total_start_months > settings.displayed_start_months && <p className="sma-meta">Latest {settings.displayed_start_months} of {settings.total_start_months} start months.</p>}
      <ResearchSurface title="Excess over buy-and-hold" xLabel="Start month" yLabel="Holding period" zLabel="Net difference (pp)"
        cells={complete.map(cell => ({ x: cell.x, y: cell.y, z: cell.excess_pp, detail: describe(cell) }))}
        xValues={sweep.months.map(monthIndex)} yValues={sweep.horizons} formatX={monthLabel} formatY={horizonLabel}
        formatZ={pp} strictMissing fillCard zeroLabel="Tied with buy-and-hold" selected={selected}
        blankLabel={(x, y) => `${monthLabel(x)} · ${horizonLabel(y)} · ${reasons[blanks.find(cell => cell.x === x && cell.y === y)?.status ?? 'missing_history']}`}
        onSelect={(x, y) => { const cell = complete.find(cell => cell.x === x && cell.y === y); if (cell && body) void calculate(body, cell) }} />
      <details className="model-method"><summary>Method · {blanks.length} blank cells</summary>
        <p>SMA {settings.fast}/{settings.slow} · {money(settings.capital)} · commission {settings.fee} + slippage {settings.slippage} bps per side. Same-ticker buy-and-hold; ties are not wins. Maximum 288 cells.</p>
        <p>Each window begins on the first calendar-verified session of its start month and ends on the last session strictly before that month plus the holding period. The full calendar interval must fit inside the original requested range.</p>
        <p>Only prior closes warm up the fixed SMA windows. Each cell starts flat with fresh capital. Signals fill at the next close. Both portfolios pay the same entry cost; strategy sales pay exit costs. Open positions are marked at the final close, without forced liquidation.</p>
        <p>Missing warmup or sessions and unfinished horizons stay blank. No interpolation across gaps. The inherited market determines the pinned regular-session calendar; CSV market identity is user-declared. No providers are called.</p>
        <ul>{Object.entries(reasons).map(([status, label]) => <li key={status}>{label}: {blanks.filter(cell => cell.status === status).length}</li>)}</ul>
      </details>
    </>}
    {replay && <section className="start-date-replay" aria-label="Start-date replay" ref={replayPanel} tabIndex={-1}>
      <h3>Exact replay · {replay.cell.start} – {replay.cell.end}</h3>
      <details className="model-method"><summary>Window statistics</summary><p>{describe(replay.cell)}</p><p>Original SMA run unchanged.</p></details>
      <TimeSeriesChart title="Window equity" primary={replay.replay.dates.map((date, i) => ({ date, value: replay.replay.strategy[i] }))}
        overlays={[{ name: 'Same-ticker buy & hold', color: '#38bdf8', lineStyle: 2, points: replay.replay.dates.map((date, i) => ({ date, value: replay.replay.buy_hold[i] })) }]}
        formatter={money} kind="line" showDelta={false} rangeControls={false} height={260} />
      <details className="model-method"><summary>Fills ({replay.replay.fills.length})</summary>
        <div className="sma-table-scroll"><table className="sma-table"><caption className="sr-only">Exact replay fills</caption><thead><tr><th>Date</th><th>Side</th><th>Price</th></tr></thead>
          <tbody>{replay.replay.fills.map((fill, i) => <tr key={i}><td>{fill.date}</td><td>{fill.side}</td><td>{money(fill.price)}</td></tr>)}</tbody></table></div>
      </details>
    </section>}
  </section>
}
