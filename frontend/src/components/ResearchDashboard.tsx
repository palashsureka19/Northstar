import { ArrowRight, CalendarClock, CandlestickChart, Globe, History, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import './research-dashboard.css'

type RecentRun = { ticker: string; source: string; metrics: { total_return?: number; max_drawdown?: number } }
type Props = {
  latest?: RecentRun
  count: number
  historyStatus: 'loading' | 'ready' | 'error'
  onSelect: (target: 'sma' | 'market_watch' | 'intraday_seasonality' | 'monte_carlo') => void
  onHistory: () => void
}

const featured = [
  { id: 'market_watch', label: 'India Market Watch', detail: 'Nifty 50, Sensex and Nifty Bank in one place.', icon: Globe },
  { id: 'intraday_seasonality', label: 'Intraday Seasonality', detail: 'Map your CSV returns by weekday and bar-close time.', icon: CalendarClock },
  { id: 'monte_carlo', label: 'Monte Carlo', detail: 'Explore the range of outcomes implied by historical returns.', icon: Sparkles },
] as const
const pct = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 })
const formatReturn = (value?: number) => typeof value === 'number' && Number.isFinite(value) ? pct.format(value) : '—'

export default function ResearchDashboard({ latest, count, historyStatus, onSelect, onHistory }: Props) {
  return <div className="research-dashboard">
    <section aria-labelledby="dashboard-title" className="dashboard-overview">
      <div className="dashboard-intro">
        <h1 id="dashboard-title">Research dashboard</h1>
        <p>Test a strategy against historical prices. See what survives execution costs, then inspect the trades behind the result.</p>
        <Button type="button" onClick={() => onSelect('sma')}><CandlestickChart size={16} aria-hidden="true" />Open SMA backtest<ArrowRight size={15} aria-hidden="true" /></Button>
        <ul className="dashboard-method" aria-label="SMA report features">
          <li>Equity and drawdown</li><li>Window sensitivity</li><li>Trade-by-trade ledger</li>
        </ul>
      </div>
      <section className="dashboard-record" aria-labelledby="dashboard-latest">
        <div className="dashboard-record-title"><History size={16} aria-hidden="true" /><h2 id="dashboard-latest">Latest saved backtest</h2></div>
        {latest ? <>
          <div className="dashboard-record-id"><strong>{latest.ticker}</strong><span>{latest.source}</span></div>
          <dl className="dashboard-record-stats">
            <div><dt>Total return</dt><dd>{formatReturn(latest.metrics.total_return)}</dd></div>
            <div><dt>Max drawdown</dt><dd>{formatReturn(latest.metrics.max_drawdown)}</dd></div>
          </dl>
        </> : historyStatus !== 'error' && <p role="status">{historyStatus === 'loading' ? 'Loading saved runs…' : 'No backtests saved yet. Your latest completed SMA run will appear here.'}</p>}
        {historyStatus === 'error' && <p role="status">Couldn’t refresh History. Open saved runs to retry.</p>}
        <Button type="button" variant="outline" onClick={onHistory}>Browse saved runs{count > 0 && <span aria-hidden="true" className="dashboard-count">{count}</span>}</Button>
      </section>
    </section>
    <section aria-labelledby="dashboard-tools" className="dashboard-featured">
      <h2 id="dashboard-tools">Featured workspaces</h2>
      <ul>{featured.map(({ id, label, detail, icon: Icon }) => <li key={id}>
        <button type="button" aria-label={`Open ${label}`} onClick={() => onSelect(id)}>
          <Icon className="dashboard-study-icon" size={18} aria-hidden="true" />
          <span><strong>{label}</strong><small>{detail}</small></span>
          <ArrowRight className="dashboard-study-arrow" size={15} aria-hidden="true" />
        </button>
      </li>)}</ul>
    </section>
  </div>
}
