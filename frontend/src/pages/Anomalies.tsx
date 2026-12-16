import { useMemo, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Brain, Check, CheckCheck, ChevronLeft, ChevronRight, ShieldCheck } from 'lucide-react'
import { useApp } from '../components/AppLayout'
import { api } from '../lib/endpoints'
import { errorMessage } from '../lib/api'
import { fmtDateTime, fmtNumber, fmtRelative, humanize } from '../lib/format'
import { Button, Dialog, Empty, LoadingRows, Notice, PageHead, SeverityBadge, useConfirm, useToast } from '../components/ui'
import type { AnomalyFlag, RCAResult } from '../lib/types'

const PAGE = 25

type SortKey = 'window_timestamp' | 'severity' | 'score'

function evidenceRows(ev: Record<string, unknown>): [string, string][] {
  const raw = (ev?.raw_values && typeof ev.raw_values === 'object' ? ev.raw_values : ev) as Record<string, unknown>
  return Object.entries(raw)
    .filter(([, v]) => ['number', 'string', 'boolean'].includes(typeof v))
    .slice(0, 24)
    .map(([k, v]) => [humanize(k), typeof v === 'number' ? fmtNumber(v, 4) : String(v)])
}

function RcaPanel({ anomaly }: { anomaly: AnomalyFlag }) {
  const rca = useMutation({ mutationFn: () => api.analyze(anomaly) })
  const r: RCAResult | undefined = rca.data
  if (!r)
    return (
      <div style={{ display: 'grid', gap: 12 }}>
        <p className="muted" style={{ fontSize: 15 }}>
          Ask the AI model to read this window&rsquo;s metrics and explain the most likely root cause, with actions.
        </p>
        <div>
          <Button variant="primary" onClick={() => rca.mutate()} loading={rca.isPending}>
            <Brain aria-hidden="true" /> Find the root cause
          </Button>
        </div>
        {rca.isPending && (
          <p className="form__status" role="status">
            Analysing metrics, this takes a few seconds
          </p>
        )}
        {rca.error && <Notice tone="error">{errorMessage(rca.error)}</Notice>}
      </div>
    )
  return (
    <div style={{ display: 'grid', gap: 16 }} aria-live="polite">
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <h3 style={{ fontSize: 20 }}>{humanize(r.root_cause.toLowerCase())}</h3>
        <span className="badge badge--info">{Math.round(r.confidence * 100)}% confidence</span>
      </div>
      <dl className="kv">
        <dt>Component</dt>
        <dd>{r.affected_component}</dd>
        <dt>Source</dt>
        <dd>{r.analysis_source === 'llm' ? 'AI model' : 'Rule-based estimate'}</dd>
      </dl>
      {r.reasoning && <p className="prose" style={{ fontSize: 15 }}>{r.reasoning}</p>}
      {r.evidence && (
        <div>
          <div className="field__label" style={{ marginBottom: 6 }}>
            Evidence
          </div>
          <p className="prose muted" style={{ fontSize: 15 }}>
            {r.evidence}
          </p>
        </div>
      )}
      {r.recommended_actions.length > 0 && (
        <div>
          <div className="field__label" style={{ marginBottom: 6 }}>
            What to do
          </div>
          <ol style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 6, fontSize: 15 }}>
            {r.recommended_actions.map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ol>
        </div>
      )}
    </div>
  )
}

export default function Anomalies() {
  const { appId, app } = useApp()
  const qc = useQueryClient()
  const toast = useToast()
  const { confirm, node: confirmNode } = useConfirm()
  const [severity, setSeverity] = useState<'' | 'CRITICAL' | 'WARNING'>('')
  const [configId, setConfigId] = useState<number | ''>('')
  const [sort, setSort] = useState<{ by: SortKey; order: 'asc' | 'desc' }>({ by: 'window_timestamp', order: 'desc' })
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState<AnomalyFlag | null>(null)

  const configs = useQuery({ queryKey: ['config-summary', appId], queryFn: () => api.configSummary(appId) })
  const endpointName = useMemo(() => {
    const m = new Map<number, string>()
    configs.data?.forEach((c) => m.set(c.config_id, c.endpoint_name))
    return m
  }, [configs.data])

  const q = useQuery({
    queryKey: ['anomalies', appId, severity, configId, sort, page],
    queryFn: () =>
      api.anomalies(appId, {
        severity: severity || undefined,
        config_id: configId || undefined,
        sort_by: sort.by,
        order: sort.order,
        limit: PAGE,
        offset: page * PAGE,
      }),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  })

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['anomalies'] })
    qc.invalidateQueries({ queryKey: ['anomalies-window'] })
    qc.invalidateQueries({ queryKey: ['anomaly-counts'] })
    qc.invalidateQueries({ queryKey: ['config-summary'] })
  }
  const ack = useMutation({
    mutationFn: api.acknowledge,
    onSuccess: () => {
      toast('Anomaly acknowledged.')
      setOpen(null)
      invalidate()
      setTimeout(() => document.getElementById('anomaly-table')?.focus(), 0)
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  })
  const ackAll = useMutation({
    mutationFn: () => api.acknowledgeAll(appId, severity || undefined, configId || undefined),
    onSuccess: () => {
      toast('All matching anomalies acknowledged.')
      setPage(0)
      invalidate()
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  })

  const total = q.data?.total ?? 0
  const pages = Math.max(1, Math.ceil(total / PAGE))
  const setSortBy = (by: SortKey) => {
    setPage(0)
    setSort((s) => (s.by === by ? { by, order: s.order === 'asc' ? 'desc' : 'asc' } : { by, order: 'desc' }))
  }
  const sortIcon = (by: SortKey) => (sort.by === by ? sort.order === 'asc' ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" /> : null)
  const ariaSort = (by: SortKey) => (sort.by === by ? (sort.order === 'asc' ? 'ascending' : 'descending') : 'none')

  return (
    <div className="page">
      {confirmNode}
      <PageHead
        title="Anomalies"
        sub={`Windows where ${app.name} broke a detection rule or the ML model flagged unusual behaviour. Acknowledge one once it is handled.`}
        actions={
          <Button
            onClick={async () => {
              const label = severity ? severity.toLowerCase() : 'open'
              const where = configId ? `on ${endpointName.get(configId) ?? 'this endpoint'}` : `for ${app.name}`
              if (await confirm('Acknowledge all?', `This clears all ${total} ${label} ${total === 1 ? 'anomaly' : 'anomalies'} ${where}. It cannot be undone.`, `Acknowledge ${total}`))
                ackAll.mutate()
            }}
            disabled={!total}
            loading={ackAll.isPending}
          >
            <CheckCheck aria-hidden="true" /> Acknowledge {severity || configId ? 'shown' : 'all'}
          </Button>
        }
      />

      <section className="card" id="anomaly-table" tabIndex={-1} aria-label="Anomaly list">
        <div className="toolbar">
          <div className="seg" role="group" aria-label="Severity">
            {(['', 'CRITICAL', 'WARNING'] as const).map((s) => (
              <button
                key={s || 'all'}
                type="button"
                aria-pressed={severity === s}
                onClick={() => {
                  setSeverity(s)
                  setPage(0)
                }}
              >
                {s && <span className={`dot dot--${s.toLowerCase()}`} aria-hidden="true" />}
                {s ? humanize(s.toLowerCase()) : 'All'}
              </button>
            ))}
          </div>
          <label className="sr-only" htmlFor="ep-filter">
            Endpoint
          </label>
          <select
            id="ep-filter"
            className="select select--sm"
            value={configId}
            onChange={(e) => {
              setConfigId(e.target.value ? Number(e.target.value) : '')
              setPage(0)
            }}
          >
            <option value="">All endpoints</option>
            {configs.data?.map((c) => (
              <option key={c.config_id} value={c.config_id}>
                {c.endpoint_name}
              </option>
            ))}
          </select>
          <span className="muted num" style={{ marginLeft: 'auto', fontSize: 14 }}>
            {q.isFetching && !q.isLoading ? 'Updating…' : `${total} ${total === 1 ? 'anomaly' : 'anomalies'}`}
          </span>
        </div>

        {q.isLoading ? (
          <LoadingRows rows={6} />
        ) : q.error ? (
          <div style={{ padding: 24 }}>
            <Notice tone="error">{errorMessage(q.error)}</Notice>
          </div>
        ) : total === 0 ? (
          <Empty icon={<ShieldCheck />} title="All clear">
            {severity || configId ? 'No anomalies match these filters.' : 'No open anomalies. New detections show up here within seconds.'}
          </Empty>
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th aria-sort={ariaSort('severity')}>
                      <button type="button" className="th-sort" onClick={() => setSortBy('severity')}>
                        Severity {sortIcon('severity')}
                      </button>
                    </th>
                    <th className="hide-sm">Endpoint</th>
                    <th className="hide-sm">Likely cause</th>
                    <th className="r" aria-sort={ariaSort('score')}>
                      <button type="button" className="th-sort" onClick={() => setSortBy('score')}>
                        Score {sortIcon('score')}
                      </button>
                    </th>
                    <th aria-sort={ariaSort('window_timestamp')}>
                      <button type="button" className="th-sort" onClick={() => setSortBy('window_timestamp')}>
                        Window {sortIcon('window_timestamp')}
                      </button>
                    </th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {q.data!.items.map((a) => (
                    <tr key={a.id} className="is-clickable" onClick={() => setOpen(a)}>
                      <td>
                        <SeverityBadge severity={a.severity} />
                      </td>
                      <td className="hide-sm">{endpointName.get(a.config_id) ?? `Config ${a.config_id}`}</td>
                      <td className="hide-sm">{a.root_cause ? humanize(a.root_cause.toLowerCase()) : <span className="muted">Not classified</span>}</td>
                      <td className="r num">{fmtNumber(a.score)}</td>
                      <td title={fmtDateTime(a.window_timestamp)}>{fmtRelative(a.window_timestamp)}</td>
                      <td className="r" onClick={(e) => e.stopPropagation()}>
                        <div className="btn-row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                          <Button size="sm" onClick={() => setOpen(a)}>
                            Details
                          </Button>
                          <Button size="sm" onClick={() => ack.mutate(a.id)} loading={ack.isPending && ack.variables === a.id} aria-label={`Acknowledge anomaly from ${fmtDateTime(a.window_timestamp)}`}>
                            <Check aria-hidden="true" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="toolbar" style={{ borderBottom: 0, borderTop: '1px solid var(--line)', justifyContent: 'space-between' }}>
              <span className="muted num" style={{ fontSize: 14 }}>
                Showing {page * PAGE + 1}–{Math.min(total, (page + 1) * PAGE)} of {total}
              </span>
              <div className="btn-row">
                <Button size="sm" onClick={() => setPage((p) => p - 1)} disabled={page === 0}>
                  <ChevronLeft aria-hidden="true" /> Previous
                </Button>
                <Button size="sm" onClick={() => setPage((p) => p + 1)} disabled={page + 1 >= pages}>
                  Next <ChevronRight aria-hidden="true" />
                </Button>
              </div>
            </div>
          </>
        )}
      </section>

      <Dialog
        drawer
        open={!!open}
        onClose={() => setOpen(null)}
        title="Anomaly details"
      >
        {open && (
          <div style={{ display: 'grid', gap: 24 }}>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <SeverityBadge severity={open.severity} />
              <span className="muted" style={{ fontSize: 14 }}>
                {fmtDateTime(open.window_timestamp)}
              </span>
            </div>
            <dl className="kv">
              <dt>Endpoint</dt>
              <dd>{endpointName.get(open.config_id) ?? `Config ${open.config_id}`}</dd>
              <dt>Score</dt>
              <dd className="num">{fmtNumber(open.score, 4)}</dd>
              <dt>ML label</dt>
              <dd>{open.root_cause ? humanize(open.root_cause.toLowerCase()) : '—'}</dd>
            </dl>
            <section style={{ display: 'grid', gap: 12 }}>
              <h3>Root cause analysis</h3>
              <RcaPanel key={open.id} anomaly={open} />
            </section>
            <section style={{ display: 'grid', gap: 12 }}>
              <h3>Measured in this window</h3>
              {evidenceRows(open.evidence).length ? (
                <dl className="kv">
                  {evidenceRows(open.evidence).map(([k, v]) => (
                    <div key={k} style={{ display: 'contents' }}>
                      <dt>{k}</dt>
                      <dd className="num">{v}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="muted">No metric values were stored with this anomaly.</p>
              )}
            </section>
            <div>
              <Button variant="secondary" onClick={() => ack.mutate(open.id)} loading={ack.isPending}>
                <Check aria-hidden="true" /> Acknowledge
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  )
}
