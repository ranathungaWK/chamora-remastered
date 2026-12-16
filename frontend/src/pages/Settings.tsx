import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useApp } from '../components/AppLayout'
import { api } from '../lib/endpoints'
import { ApiError, errorMessage } from '../lib/api'
import { Button, PageHead, TextField, useToast } from '../components/ui'

type Field = 'victoria-metrics' | 'grafana' | 'github-repo' | 'health-endpoint'

const ROWS: { field: Field; key: 'victoria_metrics_url' | 'grafana_url' | 'github_repo' | 'health_endpoint'; label: string; hint: string; placeholder: string }[] = [
  { field: 'victoria-metrics', key: 'victoria_metrics_url', label: 'VictoriaMetrics query URL', hint: 'Where Chamora reads container metrics.', placeholder: 'http://victoria:8428/api/v1/query' },
  { field: 'health-endpoint', key: 'health_endpoint', label: 'Health endpoint', hint: 'Probed for the health status on the overview.', placeholder: 'https://app.example/health' },
  { field: 'grafana', key: 'grafana_url', label: 'Grafana URL', hint: 'Your Grafana, for reference in the assistant and reports.', placeholder: 'https://grafana.example' },
  { field: 'github-repo', key: 'github_repo', label: 'GitHub repository', hint: 'Helps the assistant recognise the tech stack.', placeholder: 'https://github.com/org/repo' },
]

function SettingRow({ row }: { row: (typeof ROWS)[number] }) {
  const { app, appId } = useApp()
  const qc = useQueryClient()
  const toast = useToast()
  const [error, setError] = useState('')
  const save = useMutation({
    mutationFn: (v: string) => api.updateAppField(appId, row.field, v),
    onSuccess: () => {
      setError('')
      toast(save.variables ? `${row.label} saved.` : `${row.label} cleared.`)
      qc.invalidateQueries({ queryKey: ['app', appId] })
      qc.invalidateQueries({ queryKey: ['monitoring', appId] })
      qc.invalidateQueries({ queryKey: ['health', appId] })
    },
    onError: (e) => setError(e instanceof ApiError && e.status === 422 ? `Write a valid web address for the ${row.label.toLowerCase()}.` : errorMessage(e)),
  })
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const v = String(new FormData(e.currentTarget).get('v') ?? '').trim()
    if (!v && !app[row.key]) return setError(`Write the ${row.label.toLowerCase()}.`)
    save.mutate(v) // empty clears the value
  }
  return (
    <form onSubmit={onSubmit} noValidate style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 16, alignItems: 'end', padding: '20px 24px', borderBottom: '1px solid var(--line)' }}>
      <TextField label={row.label} name="v" defaultValue={app[row.key] ?? ''} placeholder={row.placeholder} hint={row.hint} error={error} inputMode="url" maxLength={500} />
      <div style={{ paddingBottom: error || row.hint ? 26 : 0 }}>
        <Button type="submit" loading={save.isPending}>
          Save
        </Button>
      </div>
    </form>
  )
}

export default function Settings() {
  return (
    <div className="page page--narrow" style={{ marginLeft: 0 }}>
      <PageHead title="Settings" sub="Where this application's metrics, health and code live." />
      <section className="card">
        {ROWS.map((r) => (
          <SettingRow key={r.field} row={r} />
        ))}
      </section>
    </div>
  )
}
