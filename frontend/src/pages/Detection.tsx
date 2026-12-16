import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BarChart2, Pencil, SlidersHorizontal } from 'lucide-react'
import { useApp } from '../components/AppLayout'
import { api } from '../lib/endpoints'
import { ApiError, errorMessage } from '../lib/api'
import { fmtDateTime, fmtNumber } from '../lib/format'
import { Button, Dialog, Empty, LoadingRows, Notice, PageHead, StatusBadge, Switch, TextField, useToast } from '../components/ui'
import type { AnomalyConfigSummary, Endpoint, ThresholdFields } from '../lib/types'

interface FieldDef {
  key: keyof ThresholdFields
  label: string
  unit: 'pct' | 's' | 'count'
  hint: string
}

const FIELDS: FieldDef[] = [
  { key: 'latency_threshold', label: 'Latency p95', unit: 's', hint: 'Seconds. Flag when the 95th percentile goes above it.' },
  { key: 'error_rate_threshold', label: 'Error rate', unit: 'pct', hint: 'Percent of requests that fail.' },
  { key: 'failure_streak_limit', label: 'Failure streak', unit: 'count', hint: 'Consecutive failed windows before flagging.' },
  { key: 'cpu_usage_threshold', label: 'CPU use', unit: 'pct', hint: 'Percent of the container CPU limit.' },
  { key: 'memory_pressure_threshold', label: 'Memory pressure', unit: 'pct', hint: 'Percent of the memory limit.' },
  { key: 'disk_io_threshold', label: 'Disk I/O', unit: 'pct', hint: 'Percent of disk throughput.' },
  { key: 'cpu_node_ratio_threshold', label: 'CPU share of node', unit: 'pct', hint: 'Container CPU against the whole node.' },
]

const DEFAULTS: ThresholdFields = {
  latency_threshold: 1.5,
  error_rate_threshold: 0.05,
  failure_streak_limit: 3,
  cpu_usage_threshold: 0.8,
  memory_pressure_threshold: 0.9,
  disk_io_threshold: 0.7,
  cpu_node_ratio_threshold: 0.5,
}

const show = (f: FieldDef, v: number) => (f.unit === 'pct' ? `${fmtNumber(v * 100, 1)}%` : f.unit === 's' ? `${fmtNumber(v)} s` : String(v))

function ThresholdForm({
  initial,
  onSubmit,
  busy,
  submitLabel,
  serverErrors,
}: {
  initial: ThresholdFields
  onSubmit: (v: ThresholdFields) => void
  busy: boolean
  submitLabel: string
  serverErrors?: Record<string, string>
}) {
  const [errors, setErrors] = useState<Record<string, string>>({})
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const out = {} as ThresholdFields
    const errs: Record<string, string> = {}
    for (const d of FIELDS) {
      const text = String(f.get(d.key) ?? '').trim().replace(',', '.')
      const raw = text === '' ? NaN : Number(text)
      if (!Number.isFinite(raw) || raw < 0) {
        errs[d.key] = `Write a number for ${d.label.toLowerCase()}, 0 or more.`
        continue
      }
      if (d.unit === 'pct') {
        if (raw > 100) errs[d.key] = `${d.label} is a percent, 100 at most.`
        out[d.key] = raw / 100
      } else if (d.unit === 'count') {
        if (!Number.isInteger(raw) || raw < 1 || raw > 1000) errs[d.key] = 'Write a whole number from 1 to 1000.'
        out[d.key] = raw
      } else {
        if (raw > 3600) errs[d.key] = 'Latency is in seconds, 3600 at most.'
        out[d.key] = raw
      }
    }
    setErrors(errs)
    if (Object.keys(errs).length) {
      setTimeout(() => (e.target as HTMLFormElement).querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(), 0)
      return
    }
    onSubmit(out)
  }
  const merged = { ...serverErrors, ...errors }
  return (
    <form className="form" onSubmit={submit} noValidate id="threshold-form">
      <div className="form-grid">
        {FIELDS.map((d) => (
          <TextField
            key={d.key}
            label={d.unit === 'pct' ? `${d.label} (%)` : d.unit === 's' ? `${d.label} (s)` : d.label}
            name={d.key}
            inputMode="decimal"
            defaultValue={d.unit === 'pct' ? +(initial[d.key] * 100).toFixed(2) : initial[d.key]}
            hint={d.hint}
            error={merged[d.key]}
          />
        ))}
      </div>
      <div className="btn-row" style={{ justifyContent: 'flex-end' }}>
        <Button type="submit" variant="primary" loading={busy}>
          {submitLabel}
        </Button>
      </div>
    </form>
  )
}

function ModelsDialog({ config, onClose }: { config: AnomalyConfigSummary | null; onClose: () => void }) {
  const q = useQuery({ queryKey: ['models', config?.config_id], queryFn: () => api.models(config!.config_id), enabled: !!config })
  return (
    <Dialog open={!!config} onClose={onClose} title={`ML models for ${config?.endpoint_name ?? ''}`} wide>
      {q.isLoading && <LoadingRows />}
      {q.error && <Notice tone="error">{errorMessage(q.error)}</Notice>}
      {q.data && q.data.length === 0 && (
        <p className="muted">No model has been trained for this endpoint yet. Models train once enough history has been collected.</p>
      )}
      {q.data && q.data.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Version</th>
                <th className="r">F1</th>
                <th className="r">Precision</th>
                <th className="r">Recall</th>
                <th className="r">Accuracy</th>
                <th>Evaluated</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {q.data.map((m) => (
                <tr key={m.id}>
                  <td className="mono">{m.model_version}</td>
                  <td className="r num">{fmtNumber(m.f1_score, 3)}</td>
                  <td className="r num">{fmtNumber(m.precision_score, 3)}</td>
                  <td className="r num">{fmtNumber(m.recall_score, 3)}</td>
                  <td className="r num">{fmtNumber(m.accuracy_score, 3)}</td>
                  <td>{fmtDateTime(m.created_at)}</td>
                  <td>{m.is_promoted ? <StatusBadge status="active" label="In use" /> : <span className="badge">Candidate</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Dialog>
  )
}

export default function Detection() {
  const { appId, app } = useApp()
  const qc = useQueryClient()
  const toast = useToast()
  const [editing, setEditing] = useState<AnomalyConfigSummary | null>(null)
  const [creating, setCreating] = useState<Endpoint | null>(null)
  const [models, setModels] = useState<AnomalyConfigSummary | null>(null)
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({})

  const q = useQuery({ queryKey: ['config-summary', appId], queryFn: () => api.configSummary(appId) })
  const refresh = () => qc.invalidateQueries({ queryKey: ['config-summary', appId] })
  const onErr = (e: unknown) => {
    if (e instanceof ApiError && e.status === 422) setServerErrors(e.fieldErrors)
    toast(errorMessage(e), 'error')
  }

  const update = useMutation({
    mutationFn: ({ endpointId, body }: { endpointId: number; body: Partial<ThresholdFields> & { is_active?: boolean } }) => api.updateConfig(endpointId, body),
    onSuccess: () => {
      refresh()
      setEditing(null)
      toast('Detection rule saved.')
    },
    onError: onErr,
  })
  const create = useMutation({
    mutationFn: (body: ThresholdFields & { endpoint_id: number }) => api.createConfig(body),
    onSuccess: () => {
      refresh()
      setCreating(null)
      toast('Detection is on for this endpoint.')
    },
    onError: onErr,
  })
  const toggleMl = useMutation({
    mutationFn: api.toggleMl,
    onSuccess: (c) => {
      refresh()
      toast(c.ml_inference_need ? 'ML detection is on.' : 'ML detection is off.')
    },
    onError: onErr,
  })

  const configured = new Set(q.data?.map((c) => c.endpoint_id))
  const unconfigured = app.endpoints.filter((e) => !configured.has(e.id))

  return (
    <div className="page">
      <PageHead
        title="Detection rules"
        sub="Each endpoint has thresholds that flag a window right away, and an optional ML model that learns its normal behaviour."
      />
      {q.isLoading && <LoadingRows rows={5} />}
      {q.error && <Notice tone="error">{errorMessage(q.error)}</Notice>}
      {q.data && app.endpoints.length === 0 && (
        <div className="card">
          <Empty icon={<SlidersHorizontal />} title="No endpoints yet" action={<Link className="btn btn--primary" to="../endpoints">Add an endpoint</Link>}>
            Detection rules belong to endpoints. Add one first.
          </Empty>
        </div>
      )}
      {q.data && (
        <div className="section-gap">
          {q.data.map((c) => (
            <section key={c.config_id} className="card">
              <div className="card__head">
                <div style={{ minWidth: 0 }}>
                  <h2 style={{ fontSize: 17 }}>{c.endpoint_name}</h2>
                  <div className="field__hint mono">{c.container_name}</div>
                </div>
                <div className="btn-row">
                  <span className="badge">{c.anomaly_count} open</span>
                  <Switch
                    label="Rules on"
                    ariaLabel={`Detection rules for ${c.endpoint_name}`}
                    checked={c.is_active}
                    disabled={update.isPending}
                    onChange={(v) => update.mutate({ endpointId: c.endpoint_id, body: { is_active: v } })}
                  />
                  <Switch label="ML model" ariaLabel={`ML model for ${c.endpoint_name}`} checked={c.ml_inference_need} disabled={toggleMl.isPending} onChange={() => toggleMl.mutate(c.config_id)} />
                </div>
              </div>
              <div className="card__body" style={{ display: 'grid', gap: 20 }}>
                <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(124px, 1fr))', gap: 16, margin: 0 }}>
                  {FIELDS.map((f) => (
                    <div key={f.key} style={{ display: 'grid', gap: 2 }}>
                      <dt className="field__hint">{f.label}</dt>
                      <dd style={{ margin: 0, fontWeight: 600, fontSize: 18 }} className="num">
                        {show(f, c[f.key])}
                      </dd>
                    </div>
                  ))}
                </dl>
                <div className="btn-row">
                  <Button
                    size="sm"
                    onClick={() => {
                      setServerErrors({})
                      setEditing(c)
                    }}
                  >
                    <Pencil aria-hidden="true" /> Edit thresholds
                  </Button>
                  <Button size="sm" onClick={() => setModels(c)}>
                    <BarChart2 aria-hidden="true" /> Model scores
                  </Button>
                </div>
              </div>
            </section>
          ))}

          {unconfigured.length > 0 && (
            <section className="card">
              <div className="card__head">
                <h2>Endpoints without rules</h2>
              </div>
              <ul className="list-plain">
                {unconfigured.map((e) => (
                  <li key={e.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '14px 24px', borderBottom: '1px solid var(--line)' }}>
                    <div>
                      <div style={{ fontWeight: 550 }}>{e.target_name}</div>
                      <div className="field__hint mono">{e.container_name}</div>
                    </div>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        setServerErrors({})
                        setCreating(e)
                      }}
                    >
                      Turn on detection
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      <Dialog open={!!editing} onClose={() => setEditing(null)} title={`Thresholds for ${editing?.endpoint_name ?? ''}`} wide>
        {editing && (
          <ThresholdForm
            initial={editing}
            busy={update.isPending}
            submitLabel="Save thresholds"
            serverErrors={serverErrors}
            onSubmit={(v) => update.mutate({ endpointId: editing.endpoint_id, body: v })}
          />
        )}
      </Dialog>
      <Dialog open={!!creating} onClose={() => setCreating(null)} title={`Detection for ${creating?.target_name ?? ''}`} wide>
        {creating && (
          <ThresholdForm
            initial={DEFAULTS}
            busy={create.isPending}
            submitLabel="Turn on detection"
            serverErrors={serverErrors}
            onSubmit={(v) => create.mutate({ ...v, endpoint_id: creating.id })}
          />
        )}
      </Dialog>
      <ModelsDialog config={models} onClose={() => setModels(null)} />
    </div>
  )
}
