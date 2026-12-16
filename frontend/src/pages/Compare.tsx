import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowDownRight, ArrowUpRight, GitCompareArrows, Minus, Sparkles } from 'lucide-react'
import { useApp } from '../components/AppLayout'
import { api } from '../lib/endpoints'
import { errorMessage } from '../lib/api'
import { fmtDateTime, fmtDuration, fmtNumber, fmtPct, humanize } from '../lib/format'
import { Button, Empty, LoadingRows, Notice, PageHead, TextField } from '../components/ui'
import { Markdown } from '../components/Markdown'
import type { CompareResponse, Comparison, MetricResult } from '../lib/types'

function Change({ c }: { c: Comparison | undefined }) {
  if (!c || c.classification === null) return <span className="muted">—</span>
  const Icon = c.classification === 'regressed' ? ArrowUpRight : c.classification === 'improved' ? ArrowDownRight : Minus
  const cls = c.classification === 'regressed' ? 'badge--critical' : c.classification === 'improved' ? 'badge--good' : ''
  return (
    <span className={`badge ${cls}`} title={humanize(c.classification)}>
      <Icon aria-hidden="true" />
      {fmtPct(c.pct_change)}
      <span className="sr-only">{c.classification}</span>
    </span>
  )
}

function Results({ data, labels }: { data: CompareResponse; labels: Map<string, string> }) {
  const [only, setOnly] = useState<'all' | 'changed'>('all')
  const cycles = data.cycles.map((c) => c.cycle_id)
  const rows = Object.entries(data.metrics)
    .filter(([, m]) => m.values)
    .map(([key, m]) => ({ key, m }))
    .sort((a, b) => (b.m.significance?.score ?? 0) - (a.m.significance?.score ?? 0))
  const visible = only === 'changed' ? rows.filter((r) => r.m.comparisons?.some((c) => c.classification === 'regressed' || c.classification === 'improved')) : rows
  const val = (m: MetricResult, id: number) => m.values?.find((v) => v.cycle_id === id)?.value ?? null

  return (
    <div className="section-gap">
      <div className="stats">
        <div className="stat">
          <span className="stat__label">
            <ArrowUpRight aria-hidden="true" style={{ color: 'var(--critical)' }} /> Regressed
          </span>
          <span className="stat__value">{data.regression_count}</span>
          <span className="stat__meta">beyond the threshold</span>
        </div>
        <div className="stat">
          <span className="stat__label">
            <ArrowDownRight aria-hidden="true" style={{ color: 'var(--good)' }} /> Improved
          </span>
          <span className="stat__value">{data.improvement_count}</span>
          <span className="stat__meta">beyond the threshold</span>
        </div>
        <div className="stat">
          <span className="stat__label">
            <Minus aria-hidden="true" /> Unchanged
          </span>
          <span className="stat__value">{data.unchanged_count}</span>
          <span className="stat__meta">within the threshold</span>
        </div>
        <div className="stat">
          <span className="stat__label">Baseline</span>
          <span className="stat__value">#{data.baseline_cycle_id}</span>
          <span className="stat__meta">{fmtDuration(data.cycles.find((c) => c.cycle_id === data.baseline_cycle_id)?.duration_seconds)}</span>
        </div>
      </div>

      {data.summary?.summary && (
        <section className="card">
          <div className="card__head">
            <h2>Summary</h2>
            <span className="badge badge--info">
              <Sparkles aria-hidden="true" />
              {data.summary.source === 'llm' ? 'AI summary' : 'Rule-based'}
            </span>
          </div>
          <div className="card__body">
            <div className="measure" style={{ maxWidth: '78ch' }}>
              <Markdown text={data.summary.summary} />
            </div>
          </div>
        </section>
      )}

      <section className="card">
        <div className="card__head">
          <h2>Metrics</h2>
          <div className="seg" role="group" aria-label="Rows">
            <button type="button" aria-pressed={only === 'all'} onClick={() => setOnly('all')}>
              All
            </button>
            <button type="button" aria-pressed={only === 'changed'} onClick={() => setOnly('changed')}>
              Changed only
            </button>
          </div>
        </div>
        {visible.length === 0 ? (
          <Empty icon={<Minus />} title="Nothing changed">
            No metric moved past the {data.regression_threshold_pct}% threshold.
          </Empty>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Metric</th>
                  {cycles.map((id) => (
                    <th key={id} className="r">
                      Cycle #{id}
                      {id === data.baseline_cycle_id ? ' (baseline)' : ''}
                    </th>
                  ))}
                  {cycles
                    .filter((id) => id !== data.baseline_cycle_id)
                    .map((id) => (
                      <th key={`d${id}`}>Change #{id}</th>
                    ))}
                </tr>
              </thead>
              <tbody>
                {visible.map(({ key, m }) => (
                  <tr key={key}>
                    <td>
                      <div style={{ fontWeight: 550 }}>{labels.get(key) ?? humanize(key)}</div>
                      <div className="field__hint">
                        {m.category ? humanize(m.category) : ''}
                        {m.unit ? ` · ${m.unit}` : ''}
                      </div>
                    </td>
                    {cycles.map((id) => (
                      <td key={id} className="r num">
                        {fmtNumber(val(m, id), 3)}
                      </td>
                    ))}
                    {cycles
                      .filter((id) => id !== data.baseline_cycle_id)
                      .map((id) => (
                        <td key={`d${id}`}>
                          <Change c={m.comparisons?.find((c) => c.cycle_id === id)} />
                        </td>
                      ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data.missing_metric_keys.length > 0 && (
          <div style={{ padding: '0 24px 20px' }}>
            <p className="field__hint">Not measured in every cycle: {data.missing_metric_keys.map((k) => labels.get(k) ?? humanize(k)).join(', ')}.</p>
          </div>
        )}
      </section>
    </div>
  )
}

export default function Compare() {
  const { app, appId } = useApp()
  const cycles = useQuery({ queryKey: ['cycles', appId], queryFn: () => api.cycles(appId) })
  const catalog = useQuery({ queryKey: ['catalog', appId], queryFn: () => api.catalog(appId), retry: false, staleTime: 300_000 })
  const done = useMemo(() => (cycles.data ?? []).filter((c) => c.status !== 'running' && c.status !== 'queued' && !!c.end_time && (c.duration_seconds ?? 1) > 0), [cycles.data])

  const [picked, setPicked] = useState<number[]>([])
  const [baseline, setBaseline] = useState<number | ''>('')
  const [endpoints, setEndpoints] = useState<number[]>([])
  const [metrics, setMetrics] = useState<string[]>([])
  const [threshold, setThreshold] = useState('10')
  const [formError, setFormError] = useState('')

  const labels = useMemo(() => {
    const m = new Map<string, string>()
    catalog.data?.metrics.forEach((x) => m.set(x.key, x.label ?? x.display_name ?? x.name ?? humanize(x.key)))
    return m
  }, [catalog.data])

  const compare = useMutation({ mutationFn: api.compare })

  const toggle = <T,>(list: T[], v: T, max = Infinity) => (list.includes(v) ? list.filter((x) => x !== v) : list.length >= max ? list : [...list, v])

  const submit = () => {
    const t = Number(threshold)
    if (picked.length === 0) return setFormError('Choose at least one cycle.')
    if (endpoints.length === 0) return setFormError('Choose at least one endpoint.')
    if (picked.length > 1 && metrics.length === 0) return setFormError('Choose the metrics to compare.')
    if (!Number.isFinite(t) || t < 0) return setFormError('Write the regression threshold as a percent, 0 or more.')
    setFormError('')
    const sorted = [...picked]
    compare.mutate({
      cycle_ids: sorted,
      endpoint_ids: endpoints,
      metric_keys: metrics.length ? metrics : undefined,
      baseline_cycle_id: baseline && picked.includes(baseline) ? baseline : undefined,
      regression_threshold_pct: t,
      include_summary: true,
    })
  }

  const byCategory = useMemo(() => {
    const g = new Map<string, { key: string; label: string }[]>()
    catalog.data?.metrics.forEach((m) => {
      const list = g.get(m.category) ?? []
      list.push({ key: m.key, label: labels.get(m.key) ?? m.key })
      g.set(m.category, list)
    })
    return [...g.entries()]
  }, [catalog.data, labels])

  if (cycles.isLoading) return <LoadingRows rows={6} />

  return (
    <div className="page">
      <PageHead title="Compare runs" sub="Put up to four finished test cycles side by side. Chamora marks each metric that regressed or improved past your threshold." />
      {cycles.error && <Notice tone="error">{errorMessage(cycles.error)}</Notice>}
      {done.length === 0 && !cycles.error ? (
        <div className="card">
          <Empty icon={<GitCompareArrows />} title="No finished cycles yet" action={<Link className="btn btn--primary" to="../load-tests">Go to load tests</Link>}>
            Start and end a test cycle around a load test, then come back to compare.
          </Empty>
        </div>
      ) : (
        <div className="section-gap">
          <section className="card">
            <div className="card__head">
              <h2>Choose what to compare</h2>
            </div>
            <div className="card__body" style={{ display: 'grid', gap: 24 }}>
              <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 8 }}>
                <legend className="field__label" style={{ marginBottom: 8 }}>
                  Cycles <span className="muted">(up to 4)</span>
                </legend>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 8 }}>
                  {done.map((c) => (
                    <label key={c.id} className="card" style={{ display: 'flex', gap: 12, padding: '10px 14px', alignItems: 'center', cursor: 'pointer', borderColor: picked.includes(c.id) ? 'var(--action)' : undefined }}>
                      <input type="checkbox" checked={picked.includes(c.id)} onChange={() => setPicked((p) => toggle(p, c.id, 4))} disabled={!picked.includes(c.id) && picked.length >= 4} style={{ width: 18, height: 18, accentColor: 'var(--action)' }} />
                      <span style={{ display: 'grid', fontSize: 14 }}>
                        <strong style={{ fontWeight: 550 }}>
                          #{c.id} · <span className="mono">{c.script_name ?? 'script'}</span>
                        </strong>
                        <span className="muted">
                          {fmtDateTime(c.start_time)} · {fmtDuration(c.duration_seconds)}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="form-grid">
                <div className="field">
                  <label className="field__label" htmlFor="baseline">
                    Baseline
                  </label>
                  <select id="baseline" className="select" value={baseline} onChange={(e) => setBaseline(e.target.value ? Number(e.target.value) : '')}>
                    <option value="">Earliest chosen cycle</option>
                    {picked.map((id) => (
                      <option key={id} value={id}>
                        Cycle #{id}
                      </option>
                    ))}
                  </select>
                </div>
                <TextField label="Regression threshold (%)" inputMode="decimal" value={threshold} onChange={(e) => setThreshold(e.target.value)} hint="Smaller moves count as unchanged." />
              </div>

              <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className="field__label" style={{ marginBottom: 8 }}>
                  Endpoints
                </legend>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 20px' }}>
                  {app.endpoints.map((e) => (
                    <label key={e.id} className="check">
                      <input type="checkbox" checked={endpoints.includes(e.id)} onChange={() => setEndpoints((p) => toggle(p, e.id, 50))} />
                      {e.target_name}
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className="field__label" style={{ marginBottom: 8 }}>
                  Metrics {picked.length <= 1 && <span className="muted">(optional for one cycle: the defaults are used)</span>}
                </legend>
                {catalog.isLoading && <LoadingRows rows={2} />}
                {catalog.error && <Notice tone="warning">The metric list could not be read from this application&rsquo;s metrics source. {errorMessage(catalog.error)}</Notice>}
                <div style={{ display: 'grid', gap: 16 }}>
                  {byCategory.map(([cat, list]) => (
                    <div key={cat}>
                      <div className="field__hint" style={{ marginBottom: 4 }}>
                        {humanize(cat)}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 20px' }}>
                        {list.map((m) => (
                          <label key={m.key} className="check">
                            <input type="checkbox" checked={metrics.includes(m.key)} onChange={() => setMetrics((p) => toggle(p, m.key, 50))} />
                            {m.label}
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </fieldset>

              <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
                <Button variant="primary" onClick={submit} loading={compare.isPending}>
                  <GitCompareArrows aria-hidden="true" /> Compare
                </Button>
                <p className="form__status" role="status" data-tone={formError || compare.error ? 'error' : undefined}>
                  {formError || (compare.error ? errorMessage(compare.error) : compare.isPending ? 'Reading metrics for each cycle' : '')}
                </p>
              </div>
            </div>
          </section>

          {compare.data && <Results data={compare.data} labels={labels} />}
        </div>
      )}
    </div>
  )
}
