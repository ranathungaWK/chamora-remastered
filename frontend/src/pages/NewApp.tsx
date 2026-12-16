import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Plus, Trash2 } from 'lucide-react'
import { api } from '../lib/endpoints'
import { ApiError, errorMessage } from '../lib/api'
import { Button, IconButton, PageHead, TextArea, TextField, useToast } from '../components/ui'

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.:/\- ]*$/
const URL_RE = /^(https?:\/\/)?[^\s/$.?#][^\s]*$/i

interface Row {
  key: number
  target_name: string
  container_name: string
}

export default function NewApp() {
  const nav = useNavigate()
  const qc = useQueryClient()
  const toast = useToast()
  const formRef = useRef<HTMLFormElement>(null)
  const [rows, setRows] = useState<Row[]>([{ key: 1, target_name: '', container_name: '' }])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [status, setStatus] = useState('')

  const create = useMutation({
    mutationFn: api.createApp,
    onSuccess: (app) => {
      qc.invalidateQueries({ queryKey: ['apps'] })
      toast(`${app.name} is registered. Detection starts with the next scrape.`)
      nav(`/apps/${app.id}`)
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 422) setErrors(e.fieldErrors)
      setStatus(errorMessage(e))
    },
  })

  const setRow = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const get = (k: string) => String(f.get(k) ?? '').trim()
    const errs: Record<string, string> = {}
    if (!get('name')) errs.name = 'Write a name for the application.'
    for (const k of ['victoria_metrics_url', 'grafana_url', 'health_endpoint', 'github_repo']) {
      const v = get(k)
      if (v && !URL_RE.test(v)) errs[k] = 'Write a web address, like http://victoria:8428.'
    }
    const filled = rows.filter((r) => r.target_name.trim() || r.container_name.trim())
    filled.forEach((r) => {
      if (!NAME_RE.test(r.target_name.trim())) errs[`t${r.key}`] = 'Letters, numbers, and _ . : / - only.'
      if (!NAME_RE.test(r.container_name.trim())) errs[`c${r.key}`] = 'Letters, numbers, and _ . : / - only.'
    })
    setErrors(errs)
    const n = Object.keys(errs).length
    if (n) {
      setStatus(n === 1 ? 'One field needs a fix.' : `${n} fields need a fix.`)
      setTimeout(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(), 0)
      return
    }
    setStatus('')
    const opt = (k: string) => get(k) || null
    create.mutate({
      name: get('name'),
      description: opt('description'),
      victoria_metrics_url: opt('victoria_metrics_url'),
      grafana_url: opt('grafana_url'),
      health_endpoint: opt('health_endpoint'),
      github_repo: opt('github_repo'),
      endpoints: filled.map((r) => ({ target_name: r.target_name.trim(), container_name: r.container_name.trim() })),
    })
  }

  return (
    <main className="page page--narrow" id="main">
      <Link to="/apps" className="link" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', marginBottom: 16, fontSize: 15 }}>
        <ArrowLeft size={16} aria-hidden="true" /> Applications
      </Link>
      <PageHead title="Add an application" sub="Tell Chamora where the metrics live and which endpoints to watch. You can change all of this later." />
      <form ref={formRef} className="section-gap" onSubmit={onSubmit} noValidate>
        <section className="card">
          <div className="card__head">
            <h2>Basics</h2>
          </div>
          <div className="card__body form-grid">
            <TextField className="span-2" label="Application name" name="name" maxLength={255} error={errors.name} required />
            <TextArea className="span-2" label="Description" name="description" maxLength={5000} hint="Optional. The assistant uses it as context." rows={3} />
          </div>
        </section>

        <section className="card">
          <div className="card__head">
            <h2>Sources</h2>
          </div>
          <div className="card__body form-grid">
            <TextField
              className="span-2"
              label="VictoriaMetrics query URL"
              name="victoria_metrics_url"
              placeholder="http://victoria:8428/api/v1/query"
              hint="Chamora scrapes container metrics from here every few seconds."
              error={errors.victoria_metrics_url}
              inputMode="url"
            />
            <TextField label="Health endpoint" name="health_endpoint" placeholder="https://app.example/health" error={errors.health_endpoint} inputMode="url" />
            <TextField label="Grafana URL" name="grafana_url" placeholder="https://grafana.example" error={errors.grafana_url} inputMode="url" />
            <TextField className="span-2" label="GitHub repository" name="github_repo" placeholder="https://github.com/org/repo" error={errors.github_repo} inputMode="url" />
          </div>
        </section>

        <section className="card">
          <div className="card__head">
            <div>
              <h2>Endpoints</h2>
              <p className="field__hint" style={{ marginTop: 4 }}>
                A target name (the service as your metrics label it) and the container that serves it.
              </p>
            </div>
          </div>
          <div className="card__body" style={{ display: 'grid', gap: 16 }}>
            {rows.map((r, i) => (
              <div key={r.key} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 40px', gap: 16, alignItems: 'start' }}>
                <TextField
                  label={`Target name ${i + 1}`}
                  value={r.target_name}
                  onChange={(e) => setRow(r.key, { target_name: e.target.value })}
                  placeholder="checkout-api"
                  error={errors[`t${r.key}`]}
                  maxLength={255}
                />
                <TextField
                  label={`Container ${i + 1}`}
                  value={r.container_name}
                  onChange={(e) => setRow(r.key, { container_name: e.target.value })}
                  placeholder="shop-checkout-1"
                  error={errors[`c${r.key}`]}
                  maxLength={255}
                />
                <div style={{ paddingTop: 30 }}>
                  <IconButton label={`Remove endpoint ${i + 1}`} disabled={rows.length === 1} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                    <Trash2 />
                  </IconButton>
                </div>
              </div>
            ))}
            <div>
              <Button size="sm" onClick={() => setRows((rs) => [...rs, { key: Date.now(), target_name: '', container_name: '' }])} disabled={rows.length >= 100}>
                <Plus aria-hidden="true" /> Add endpoint
              </Button>
            </div>
          </div>
        </section>

        <div className="btn-row" style={{ justifyContent: 'flex-end' }}>
          <Link to="/apps" className="btn btn--secondary">
            Cancel
          </Link>
          <Button type="submit" variant="primary" loading={create.isPending}>
            Register application
          </Button>
        </div>
        <p className="form__status" role="status" data-tone={status ? 'error' : undefined} style={{ textAlign: 'right' }}>
          {create.isPending ? 'Registering' : status}
        </p>
      </form>
    </main>
  )
}
