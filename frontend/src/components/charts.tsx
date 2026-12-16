import { useMemo, useState } from 'react'
import { Table2, BarChart3 } from 'lucide-react'
import type { AnomalyFlag } from '../lib/types'
import { fmtDay, toDate } from '../lib/format'

/* Severity over time: stacked columns (critical on the baseline, warning above),
   status colours with a legend, a hover tooltip per column and a table view. */

interface Bucket {
  start: Date
  label: string
  critical: number
  warning: number
}

function bucketize(items: AnomalyFlag[], days: number): Bucket[] {
  const hourly = days <= 1
  const now = new Date()
  const step = hourly ? 3600_000 : 86_400_000
  const n = hourly ? 24 : days
  const end = hourly
    ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + 1).getTime()
    : new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime()
  const startMs = end - n * step
  const buckets: Bucket[] = Array.from({ length: n }, (_, i) => {
    const start = new Date(startMs + i * step)
    return {
      start,
      label: hourly ? start.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : fmtDay(start),
      critical: 0,
      warning: 0,
    }
  })
  for (const a of items) {
    const d = toDate(a.window_timestamp)
    if (!d) continue
    const idx = Math.floor((d.getTime() - startMs) / step)
    if (idx < 0 || idx >= n) continue
    if (a.severity === 'CRITICAL') buckets[idx].critical++
    else buckets[idx].warning++
  }
  return buckets
}

function niceMax(v: number) {
  if (v <= 4) return 4
  const pow = 10 ** Math.floor(Math.log10(v))
  const n = v / pow
  const m = n <= 2 ? 2 : n <= 5 ? 5 : 10
  return m * pow
}

export function SeverityTimeline({ items, days }: { items: AnomalyFlag[]; days: number }) {
  const [view, setView] = useState<'chart' | 'table'>('chart')
  const [hover, setHover] = useState<number | null>(null)
  const data = useMemo(() => bucketize(items, days), [items, days])
  const max = niceMax(Math.max(1, ...data.map((d) => d.critical + d.warning)))

  const W = 720
  const H = 220
  const pad = { l: 32, r: 8, t: 12, b: 28 }
  const iw = W - pad.l - pad.r
  const ih = H - pad.t - pad.b
  const slot = iw / data.length
  const bw = Math.max(3, Math.min(28, slot - 4))
  const y = (v: number) => pad.t + ih - (v / max) * ih
  const ticks = [0, max / 2, max]
  const labelEvery = Math.ceil(data.length / 8)
  const total = data.reduce((s, d) => s + d.critical + d.warning, 0)

  return (
    <div className="section-gap" style={{ gap: 16 }}>
      <div className="view-switch">
        <div className="legend" aria-hidden={view === 'table'}>
          <span>
            <i style={{ background: 'var(--critical-mark)' }} />
            Critical
          </span>
          <span>
            <i style={{ background: 'var(--warning-mark)' }} />
            Warning
          </span>
        </div>
        <div className="seg" role="group" aria-label="View">
          <button type="button" aria-pressed={view === 'chart'} onClick={() => setView('chart')}>
            <BarChart3 size={15} aria-hidden="true" /> Chart
          </button>
          <button type="button" aria-pressed={view === 'table'} onClick={() => setView('table')}>
            <Table2 size={15} aria-hidden="true" /> Table
          </button>
        </div>
      </div>

      {view === 'chart' ? (
        <div className="chart" onMouseLeave={() => setHover(null)}>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Anomalies over the last ${days === 1 ? '24 hours' : `${days} days`}: ${total} in total`}>
            {ticks.map((t) => (
              <g key={t}>
                <line className="grid-line" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
                <text x={pad.l - 8} y={y(t) + 4} textAnchor="end">
                  {t}
                </text>
              </g>
            ))}
            {data.map((d, i) => {
              const cx = pad.l + slot * i + slot / 2
              const x = cx - bw / 2
              const ch = (d.critical / max) * ih
              const wh = (d.warning / max) * ih
              const gap = d.critical && d.warning ? 2 : 0
              const dim = hover !== null && hover !== i
              return (
                <g key={i} opacity={dim ? 0.45 : 1} style={{ transition: 'opacity .12s' }}>
                  {d.critical > 0 && <rect x={x} y={y(d.critical)} width={bw} height={ch} rx={Math.min(3, bw / 3)} fill="var(--critical-mark)" />}
                  {d.warning > 0 && (
                    <rect x={x} y={y(d.critical + d.warning)} width={bw} height={Math.max(0, wh - gap)} rx={Math.min(3, bw / 3)} fill="var(--warning-mark)" />
                  )}
                  {i % labelEvery === 0 && (
                    <text x={cx} y={H - 8} textAnchor="middle">
                      {d.label}
                    </text>
                  )}
                  <rect
                    x={pad.l + slot * i}
                    y={pad.t}
                    width={slot}
                    height={ih}
                    fill="transparent"
                    onMouseEnter={() => setHover(i)}
                    onFocus={() => setHover(i)}
                  />
                </g>
              )
            })}
            <line className="axis-line" x1={pad.l} x2={W - pad.r} y1={pad.t + ih} y2={pad.t + ih} />
          </svg>
          {hover !== null && (
            <div
              className="chart__tip"
              style={{
                left: `${((pad.l + slot * hover + slot / 2) / W) * 100}%`,
                top: `${(y(data[hover].critical + data[hover].warning) / H) * 100}%`,
              }}
            >
              <strong>{data[hover].label}</strong>
              <div>
                <span className="dot dot--critical" /> Critical {data[hover].critical}
              </div>
              <div>
                <span className="dot dot--warning" /> Warning {data[hover].warning}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="table-wrap" style={{ maxHeight: 260, overflowY: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th>{days <= 1 ? 'Hour' : 'Day'}</th>
                <th className="r">Critical</th>
                <th className="r">Warning</th>
                <th className="r">Total</th>
              </tr>
            </thead>
            <tbody>
              {data.map((d, i) => (
                <tr key={i}>
                  <td>{d.label}</td>
                  <td className="r num">{d.critical}</td>
                  <td className="r num">{d.warning}</td>
                  <td className="r num">{d.critical + d.warning}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

/* A single horizontal meter row with its value written out. */
export function Meter({ value, max = 100, label }: { value: number | null; max?: number; label: string }) {
  const pct = value === null ? 0 : Math.max(0, Math.min(100, (value / max) * 100))
  const tone = pct >= 85 ? 'var(--critical-mark)' : pct >= 70 ? 'var(--warning-mark)' : 'var(--action)'
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
        <span>{label}</span>
        <span className="num" style={{ fontWeight: 600 }}>
          {value === null ? 'Not measured' : `${value.toFixed(1)}%`}
        </span>
      </div>
      <div className="bar-meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value ?? undefined}>
        <span style={{ width: `${pct}%`, background: tone }} />
      </div>
    </div>
  )
}
