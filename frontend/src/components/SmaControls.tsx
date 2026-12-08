import { Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { FormEvent } from 'react'

import { benchmarkRerunHint, presetStart, today, type SmaDraft } from './sma-draft'
import BenchmarkField from './BenchmarkField'
import { isHosted } from '../hosting'

export function RangePresets({ selected, onSelect }: { selected: string; onSelect: (label: string, years: number | null) => void }) {
  return <div className="quick-ranges" role="group" aria-label="Date presets">
    {([['1Y', 1], ['3Y', 3], ['5Y', 5], ['Max', null]] as const).map(([label, years]) => <button key={label} type="button" aria-pressed={selected === label} onClick={() => onSelect(label, years)}>{label}</button>)}
  </div>
}

export function SourceToggle({ csv, onProvider, onCsv }: { csv: boolean; onProvider: () => void; onCsv: () => void }) {
  return <div className="source-switch" role="group" aria-label="Price data source">
    <button type="button" aria-pressed={!csv} onClick={onProvider}>Twelve Data</button>
    <button type="button" aria-pressed={csv} aria-haspopup="dialog" onClick={onCsv}>Paste CSV</button>
  </div>
}

type Props = {
  draft: SmaDraft
  update: (patch: Partial<SmaDraft>) => void
  onPaste: (target: 'primary' | 'benchmark') => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  loading: boolean
  error: string
  replayNote: string
}
export default function SmaControls({ draft, update, onPaste, onSubmit, loading, error, replayNote }: Props) {
  const imported = draft.source === 'csv'
  const csvLabel = imported || Boolean(draft.benchmarkCsv) || draft.savedBenchmarkSource === 'csv'
  const hint = benchmarkRerunHint(draft)
  const savedReferenceNote = hint
    ? `${draft.savedBenchmarkSource === 'csv' ? 'Paste the saved comparison’s benchmark CSV again in Advanced settings' : hint}, or `
    : draft.useBenchmark && imported && draft.savedBenchmarkSource === 'primary' ? `Saved reference reuses ${draft.benchmarkTicker} prices from the primary CSV. ` : ''
  return <section className="config-card sma-config" aria-labelledby="sma-title">
    <div className="config-head">
      <div className="config-title"><h1 id="sma-title">SMA crossover</h1><p>Trend following backtest</p><span className="config-source"><i className="status-dot" />{imported ? 'CSV import · Daily closes' : 'Twelve Data · Adjusted daily closes'}</span></div>
      <SourceToggle csv={imported} onProvider={() => update({ source: 'provider', range: '' })} onCsv={() => onPaste('primary')} />
    </div>
    <form className="sma-form" onSubmit={onSubmit}>
      <div className="sma-parameters">
        <div className="field sma-ticker"><Label htmlFor="sma-ticker">Primary ticker</Label><Input id="sma-ticker" value={draft.ticker} onChange={event => update({ ticker: event.target.value.toUpperCase() })} maxLength={20} required /></div>
        {([
          ['fast', 'Fast SMA', 1, undefined, 1], ['slow', 'Slow SMA', 2, undefined, 1],
          ['capital', 'Capital ($)', 1, 1e9, 'any'], ['slippage', 'Slip (bps)', 0, 1000, 'any'],
        ] as const).map(([name, label, min, max, step]) => <div className={`field sma-${name}`} key={name}>
          <Label htmlFor={`sma-${name}`}>{label}</Label><Input id={`sma-${name}`} type="number" value={draft[name]} min={min} max={max} step={step} onChange={event => update({ [name]: event.target.value })} required />
        </div>)}
        <div className="field sma-dates">
          <div className="sma-legend" aria-hidden="true">Date window</div>
          <div className="sma-date-window">
            <Input aria-label="Start date" type="date" value={draft.start} max={draft.end || today} onChange={event => update({ start: event.target.value, range: '' })} required />
            <span aria-hidden="true">→</span>
            <Input aria-label="End date" type="date" value={draft.end} min={draft.start || undefined} max={today} onChange={event => update({ end: event.target.value, range: '' })} required />
          </div>
        </div>
        <div className="field sma-ranges"><span className="sma-legend" aria-hidden="true">Range preset</span><RangePresets selected={draft.range} onSelect={(range, years) => {
          const start = presetStart(draft.end, years, imported ? draft.csv : '')
          if (start) update({ start, range })
        }} /></div>
        <Button className="sma-run" type="submit" disabled={loading}><Play aria-hidden="true" size={14} fill="currentColor" />{loading ? 'Running…' : 'Run analysis'}</Button>
      </div>
      <div className="sma-form-bottom">
        <details className="advanced-fields sma-advanced"><summary>Advanced settings</summary><div className="sma-advanced-grid">
          <div className="field"><Label htmlFor="sma-fee">Commission (bps)</Label><Input id="sma-fee" type="number" value={draft.fee} onChange={event => update({ fee: event.target.value })} min={0} max={1000} step="any" /></div>
          <BenchmarkField enabled={draft.useBenchmark} onEnabledChange={useBenchmark => update({ useBenchmark })}
            ticker={csvLabel ? draft.benchmarkCsvTicker : draft.benchmarkTicker} csvLabel={csvLabel}
            onTickerChange={value => update(csvLabel ? { benchmarkCsvTicker: value } : { benchmarkTicker: value, savedBenchmarkSource: null })}
            help={draft.benchmarkCsv ? 'Blank uses a generic label for the attached CSV. Use Remove CSV to detach it and clear its ticker.' : csvLabel ? 'Optional label for the benchmark CSV. No provider lookup for the benchmark.' : 'Uncheck to keep only primary buy-and-hold.'} />
          <div className="sma-advanced-actions"><Button type="button" variant="outline" size="sm" aria-haspopup="dialog" disabled={!draft.useBenchmark} onClick={() => onPaste('benchmark')}>{draft.benchmarkCsv ? 'Replace benchmark CSV' : 'Paste benchmark CSV'}</Button>
            {draft.benchmarkCsv && <button type="button" onClick={() => update({ useBenchmark: false, benchmarkCsv: '', benchmarkTicker: '', benchmarkCsvTicker: '', savedBenchmarkSource: null })}>Remove CSV</button>}
            <label><input type="checkbox" checked={draft.includeGrid} onChange={event => update({ includeGrid: event.target.checked })} /> Include sensitivity grid</label>
          </div>
        </div></details>
        <span>{imported ? (draft.csv ? (isHosted ? 'CSV applied · sent on run' : 'CSV applied · stays local') : 'Paste daily data before running') : 'Costs are per side · Max starts in 2020'}</span>
      </div>
      {savedReferenceNote && <p className="replay-note">{savedReferenceNote}<button type="button" onClick={() => update({ useBenchmark: false, benchmarkTicker: '', benchmarkCsvTicker: '', savedBenchmarkSource: null })}>Clear saved reference</button>.</p>}
      {replayNote && <p className="replay-note" role="status">{replayNote}</p>}
      {error && <p className="error-box" role="alert">{error}</p>}
    </form>
  </section>
}
