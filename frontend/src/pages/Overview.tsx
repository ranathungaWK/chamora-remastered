import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { AlertOctagon, AlertTriangle, ArrowRight, Cpu, HeartPulse, Lightbulb, Network, Radio, Sparkles } from 'lucide-react'
import { useApp } from '../components/AppLayout'
import { api } from '../lib/endpoints'
import { errorMessage } from '../lib/api'
import { fmtDateTime, fmtNumber, fmtRelative } from '../lib/format'
import { Meter, SeverityTimeline } from '../components/charts'
import { Button, Empty, LoadingRows, Notice, PageHead, SeverityBadge, StatusBadge } from '../components/ui'
import type { AnomalyFlag, Recommendation } from '../lib/types'

const RANGES = [
  { days: 1, label: '24 h' },
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
]

function isoDaysAgo(days: number) {
  return new Date(Date.now() - days * 86_400_000).toISOString()
}

function buildFindings(appId: number, items: AnomalyFlag[]) {
  const critical = items.filter((a) => a.severity === 'CRITICAL').length
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const raw = (a: AnomalyFlag) => {
    const ev = a.evidence ?? {}
    const r = (ev as { raw_values?: Record<string, unknown> }).raw_values
    return (r && typeof r === 'object' ? r : ev) as Record<string, unknown>
  }
  const mem = items.map((a) => num(raw(a).memory_pressure)).filter((v): v is number => v !== null)
  const err = items.map((a) => num(raw(a).error_rate)).filter((v): v is number => v !== null)
  const restarts = items.filter((a) => raw(a).has_restart === true || num(raw(a).restart_flag) === 1).length
  return {
    app_id: appId,
    totals: { detections: items.length, critical, warning: items.length - critical },
    signals: {
      peak_memory_pressure: mem.length ? Math.max(...mem) : undefined,
      max_error_rate: err.length ? Math.max(...err) : undefined,
      restarts,
    },
    top_incidents: [...items]
      .sort((a, b) => b.score - a.score)
      .slice(0, 8)
      .map((a) => ({ severity: a.severity, score: a.score, root_cause: a.root_cause, window: a.window_timestamp })),
  }
}

function priorityTone(p: string) {
  const s = p.toLowerCase()
  if (s.startsWith('p0') || s.includes('critical') || s.includes('high')) return 'critical'
  if (s.startsWith('p1') || s.includes('medium')) return 'warning'
  return ''
}

export default function Overview() {
  const { app, appId } = useApp()
  const [days, setDays] = useState(7)
  const since = useMemo(() => isoDaysAgo(days), [days])

  const anomalies = useQuery({
    queryKey: ['anomalies-window', appId, days],
    queryFn: () => api.anomalies(appId, { date_from: since, limit: 5000, sort_by: 'window_timestamp', order: 'desc' }),
    refetchInterval: 30_000,
  })
  const health = useQuery({ queryKey: ['health', appId], queryFn: () => api.healthCheck(appId), staleTime: 30_000 })
  const mon = useQuery({ queryKey: ['monitoring', appId], queryFn: () => api.monitoringStatus(appId), staleTime: 30_000 })
  const dash = useQuery({ queryKey: ['dashboard', appId], queryFn: () => api.dashboard(appId), staleTime: 30_000, retry: false })
  const recs = useMutation({ mutationFn: () => api.recommendations(appId, buildFindings(appId, anomalies.data?.items ?? [])) })

  const items = anomalies.data?.items ?? []
  const crit = items.filter((a) => a.severity === 'CRITICAL').length
  const warn = items.length - crit
  const latest = items.slice(0, 6)
  const rangeLabel = RANGES.find((r) => r.days === days)?.label

  return (
    <div className="page">
      <PageHead
        title="Overview"
        sub={app.description || 'Health, detections and resource use for this application.'}
        actions={
          <div className="seg" role="group" aria-label="Time range">
            {RANGES.map((r) => (
              <button key={r.days} type="button" aria-pressed={days === r.days} onClick={() => setDays(r.days)}>
                {r.label}
              </button>
            ))}
          </div>
        }
      />

      <div className="section-gap">
        <div className="stats">
          <div className="stat">
            <span className="stat__label">
              <AlertOctagon aria-hidden="true" style={{ color: 'var(--critical-mark)' }} /> Critical
            </span>
            <span className="stat__value">{anomalies.isLoading ? '—' : crit}</span>
            <span className="stat__meta">in the last {rangeLabel}</span>
          </div>
          <div className="stat">
            <span className="stat__label">
              <AlertTriangle aria-hidden="true" style={{ color: 'var(--warning-mark)' }} /> Warning
            </span>
            <span className="stat__value">{anomalies.isLoading ? '—' : warn}</span>
            <span className="stat__meta">in the last {rangeLabel}</span>
          </div>
          <div className="stat">
            <span className="stat__label">
              <HeartPulse aria-hidden="true" /> Health check
            </span>
            <span>{health.data ? <StatusBadge status={health.data.status} label={health.data.status === 'active' ? 'Responding' : app.health_endpoint ? 'Not responding' : 'Not set'} /> : '—'}</span>
            <span className="stat__meta">{app.health_endpoint ? <span className="mono">{app.health_endpoint}</span> : <Link to="../settings">Add a health endpoint</Link>}</span>
          </div>
          <div className="stat">
            <span className="stat__label">
              <Radio aria-hidden="true" /> Metrics source
            </span>
            <span>{mon.data ? <StatusBadge status={mon.data.status} label={mon.data.status === 'connected' ? 'Connected' : mon.data.status === 'pending' ? 'Not set' : 'Unreachable'} /> : '—'}</span>
            <span className="stat__meta">
              <Network size={13} aria-hidden="true" style={{ verticalAlign: -2 }} /> {app.endpoints.length} endpoints watched
            </span>
          </div>
        </div>

        <div className="grid-main">
          <section className="card">
            <div className="card__head">
              <h2>Detections over time</h2>
              <Link to="anomalies" className="link" style={{ fontSize: 14 }}>
                All anomalies
              </Link>
            </div>
            <div className="card__body">
              {anomalies.isLoading ? <LoadingRows /> : anomalies.error ? <Notice tone="error">{errorMessage(anomalies.error)}</Notice> : <SeverityTimeline items={items} days={days} />}
            </div>
          </section>

          <section className="card">
            <div className="card__head">
              <h2>Resource use</h2>
              <Cpu size={18} className="muted" aria-hidden="true" />
            </div>
            <div className="card__body" style={{ display: 'grid', gap: 20 }}>
              {dash.isLoading && <LoadingRows rows={3} />}
              {dash.error && <p className="muted">{errorMessage(dash.error)}</p>}
              {dash.data && (
                <>
                  <Meter label="CPU" value={dash.data.metrics.cpu_percent} />
                  <Meter label="Memory" value={dash.data.metrics.memory_percent} />
                  <dl className="kv">
                    <dt>Memory used</dt>
                    <dd className="num">{dash.data.metrics.memory_used ?? '—'}</dd>
                    <dt>Containers</dt>
                    <dd>{dash.data.containers.length ? dash.data.containers.map((c) => c.name).join(', ') : '—'}</dd>
                    <dt>Source</dt>
                    <dd>{dash.data.metrics.source === 'unavailable' ? 'No live reading' : dash.data.metrics.source}</dd>
                  </dl>
                </>
              )}
            </div>
          </section>
        </div>

        <div className="grid-main">
          <section className="card">
            <div className="card__head">
              <h2>Latest detections</h2>
            </div>
            {anomalies.isLoading ? (
              <LoadingRows />
            ) : latest.length === 0 ? (
              <Empty icon={<Sparkles />} title="Nothing flagged">
                No anomalies in the last {rangeLabel}. Chamora keeps watching.
              </Empty>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Severity</th>
                      <th>Likely cause</th>
                      <th className="r">Score</th>
                      <th>When</th>
                    </tr>
                  </thead>
                  <tbody>
                    {latest.map((a) => (
                      <tr key={a.id}>
                        <td>
                          <SeverityBadge severity={a.severity} />
                        </td>
                        <td>{a.root_cause ? a.root_cause.replace(/_/g, ' ').toLowerCase() : <span className="muted">Not classified</span>}</td>
                        <td className="r num">{fmtNumber(a.score)}</td>
                        <td title={fmtDateTime(a.window_timestamp)}>{fmtRelative(a.window_timestamp)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card">
            <div className="card__head">
              <h2>Recommendations</h2>
              <Lightbulb size={18} className="muted" aria-hidden="true" />
            </div>
            <div className="card__body" style={{ display: 'grid', gap: 16 }}>
              {!recs.data && (
                <>
                  <p className="muted" style={{ fontSize: 15 }}>
                    Turn the detections from the last {rangeLabel} into a short, prioritised list of fixes.
                  </p>
                  <div>
                    <Button variant="primary" onClick={() => recs.mutate()} loading={recs.isPending} disabled={anomalies.isLoading}>
                      Write recommendations
                    </Button>
                  </div>
                  {recs.error && <Notice tone="error">{errorMessage(recs.error)}</Notice>}
                </>
              )}
              {recs.data && (
                <>
                  {recs.data.recommendations.length === 0 && <p className="muted">No action needed for this window.</p>}
                  <ol className="list-plain" style={{ display: 'grid', gap: 16 }}>
                    {recs.data.recommendations.map((r: Recommendation, i) => (
                      <li key={i} style={{ display: 'grid', gap: 6, paddingBottom: 16, borderBottom: '1px solid var(--line)' }}>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                          <span className={`badge ${priorityTone(r.priority) ? `badge--${priorityTone(r.priority)}` : ''}`}>{r.priority}</span>
                          <strong style={{ fontWeight: 600 }}>{r.title}</strong>
                        </div>
                        {r.observation && <p style={{ fontSize: 15 }}>{r.observation}</p>}
                        {r.actions.length > 0 && (
                          <ul style={{ margin: 0, paddingLeft: 20, fontSize: 15, display: 'grid', gap: 4 }}>
                            {r.actions.map((a, j) => (
                              <li key={j}>{a}</li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ol>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                    <span className="field__hint">{recs.data.source === 'llm' ? 'Written by the AI model from your detections' : 'Rule-based (AI model unavailable)'}</span>
                    <Button size="sm" onClick={() => recs.mutate()} loading={recs.isPending}>
                      Refresh
                    </Button>
                  </div>
                </>
              )}
            </div>
          </section>
        </div>

        {app.endpoints.length === 0 && (
          <Notice tone="warning">
            No endpoints yet, so nothing is being watched.{' '}
            <Link to="endpoints">
              Add an endpoint <ArrowRight size={14} aria-hidden="true" style={{ verticalAlign: -2 }} />
            </Link>
          </Notice>
        )}
      </div>
    </div>
  )
}
