import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, FileCode2, Play, Square, Upload, Activity } from 'lucide-react'
import { useApp } from '../components/AppLayout'
import { api } from '../lib/endpoints'
import { errorMessage } from '../lib/api'
import { fmtDateTime, fmtDuration } from '../lib/format'
import { Button, Empty, LoadingRows, Notice, PageHead, StatusBadge, useToast } from '../components/ui'
import type { TestScript } from '../lib/types'

const MAX_SCRIPT = 2 * 1024 * 1024

function ScriptHistory({ script }: { script: TestScript }) {
  const toast = useToast()
  const q = useQuery({
    queryKey: ['history', script.id],
    queryFn: () => api.scriptHistory(script.id),
    refetchInterval: (query) => (query.state.data?.some((r) => r.status === 'queued' || r.status === 'running') ? 3000 : false),
  })
  const download = async () => {
    try {
      const res = await api.downloadResult(script.id)
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${script.script_name.replace(/\.js$/, '')}-result.json`
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }
  if (q.isLoading) return <LoadingRows rows={2} />
  if (q.error) return <Notice tone="error">{errorMessage(q.error)}</Notice>
  if (!q.data?.length) return <p className="muted" style={{ fontSize: 14, padding: '0 24px 20px' }}>Not run yet.</p>
  const hasResult = q.data.some((r) => r.status === 'completed' && r.result_file_path)
  return (
    <div>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Run</th>
              <th>Status</th>
              <th>Started</th>
              <th>Finished</th>
            </tr>
          </thead>
          <tbody>
            {q.data.slice(0, 8).map((r) => (
              <tr key={r.id}>
                <td className="num">#{r.id}</td>
                <td>
                  <StatusBadge status={r.status} />
                </td>
                <td>{fmtDateTime(r.start_time)}</td>
                <td>{fmtDateTime(r.end_time)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {hasResult && (
        <div style={{ padding: '12px 24px 20px' }}>
          <Button size="sm" onClick={download}>
            <Download aria-hidden="true" /> Latest result
          </Button>
        </div>
      )}
    </div>
  )
}

export default function LoadTests() {
  const { appId } = useApp()
  const qc = useQueryClient()
  const toast = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [fileError, setFileError] = useState('')

  const scripts = useQuery({ queryKey: ['scripts', appId], queryFn: () => api.scripts(appId) })
  const cycles = useQuery({
    queryKey: ['cycles', appId],
    queryFn: () => api.cycles(appId),
    refetchInterval: (query) => (query.state.data?.some((c) => c.status === 'running') ? 5000 : false),
  })

  const upload = useMutation({
    mutationFn: (f: File) => api.uploadScript(appId, f),
    onSuccess: (s) => {
      toast(`${s.script_name} uploaded.`)
      qc.invalidateQueries({ queryKey: ['scripts', appId] })
    },
    onError: (e) => setFileError(errorMessage(e)),
  })
  const run = useMutation({
    mutationFn: api.runScript,
    onSuccess: (r) => {
      toast('Run queued. The k6 worker picks it up in a moment.')
      qc.invalidateQueries({ queryKey: ['history', r.test_script_id] })
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  })
  const startCycle = useMutation({
    mutationFn: api.startCycle,
    onSuccess: () => {
      toast('Test cycle started. Run your load now; end the cycle when it finishes.')
      qc.invalidateQueries({ queryKey: ['cycles', appId] })
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  })
  const [outcome, setOutcome] = useState<'passed' | 'failed' | 'aborted'>('passed')
  const endCycle = useMutation({
    mutationFn: (id: number) => api.endCycle(id, outcome),
    onSuccess: () => {
      toast('Test cycle ended. You can compare it now.')
      qc.invalidateQueries({ queryKey: ['cycles', appId] })
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  })

  const pick = (f: File | undefined) => {
    setFileError('')
    if (!f) return
    if (!f.name.toLowerCase().endsWith('.js')) return setFileError('Choose a k6 script ending in .js.')
    if (f.size > MAX_SCRIPT) return setFileError('Scripts can be 2 MB at most.')
    upload.mutate(f)
  }

  const running = cycles.data?.find((c) => c.status === 'running')

  return (
    <div className="page">
      <PageHead title="Load tests" sub="Upload k6 scripts, run them on the worker, and mark test cycles so runs can be compared metric by metric." />
      <div className="section-gap">
        <section className="card">
          <div className="card__head">
            <h2>Scripts</h2>
          </div>
          <div className="card__body" style={{ display: 'grid', gap: 16 }}>
            <label
              className="dropzone"
              data-over={over}
              onDragOver={(e) => {
                e.preventDefault()
                setOver(true)
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => {
                e.preventDefault()
                setOver(false)
                pick(e.dataTransfer.files[0])
              }}
            >
              <Upload aria-hidden="true" />
              <span style={{ fontWeight: 550, color: 'var(--ink)' }}>{upload.isPending ? 'Uploading…' : 'Drop a k6 script here, or choose a file'}</span>
              <span className="field__hint">A .js file, up to 2 MB</span>
              <input
                ref={fileRef}
                type="file"
                accept=".js,text/javascript,application/javascript"
                className="sr-only"
                onChange={(e) => {
                  pick(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </label>
            {fileError && (
              <p className="field__error" role="alert">
                {fileError}
              </p>
            )}
          </div>
          {scripts.isLoading && <LoadingRows rows={3} />}
          {scripts.error && (
            <div style={{ padding: 24 }}>
              <Notice tone="error">{errorMessage(scripts.error)}</Notice>
            </div>
          )}
          {scripts.data?.length === 0 && (
            <Empty icon={<FileCode2 />} title="No scripts yet">
              Upload your first k6 script above.
            </Empty>
          )}
          {scripts.data?.map((s) => (
            <div key={s.id} style={{ borderTop: '1px solid var(--line)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, padding: '16px 24px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: 12, alignItems: 'center', minWidth: 0 }}>
                  <FileCode2 size={20} className="muted" aria-hidden="true" />
                  <span className="mono" style={{ fontWeight: 550 }}>
                    {s.script_name}
                  </span>
                </div>
                <div className="btn-row">
                  <Button size="sm" onClick={() => startCycle.mutate(s.id)} disabled={!!running} loading={startCycle.isPending && startCycle.variables === s.id}>
                    Start cycle
                  </Button>
                  <Button size="sm" variant="primary" onClick={() => run.mutate(s.id)} loading={run.isPending && run.variables === s.id}>
                    <Play aria-hidden="true" /> Run on worker
                  </Button>
                </div>
              </div>
              <ScriptHistory script={s} />
            </div>
          ))}
        </section>

        <section className="card">
          <div className="card__head">
            <h2>Test cycles</h2>
            {running && (
              <div className="btn-row">
                <label className="sr-only" htmlFor="cycle-outcome">
                  Outcome of cycle #{running.id}
                </label>
                <select id="cycle-outcome" className="select select--sm" style={{ width: 'auto' }} value={outcome} onChange={(e) => setOutcome(e.target.value as typeof outcome)}>
                  <option value="passed">Passed</option>
                  <option value="failed">Failed</option>
                  <option value="aborted">Aborted</option>
                </select>
                <Button size="sm" danger onClick={() => endCycle.mutate(running.id)} loading={endCycle.isPending}>
                  <Square aria-hidden="true" /> End cycle #{running.id}
                </Button>
              </div>
            )}
          </div>
          {cycles.isLoading && <LoadingRows rows={3} />}
          {cycles.error && (
            <div style={{ padding: 24 }}>
              <Notice tone="error">{errorMessage(cycles.error)}</Notice>
            </div>
          )}
          {cycles.data?.length === 0 && (
            <Empty icon={<Activity />} title="No cycles yet">
              A cycle marks the time window of one load test. Start one from a script, run the load, then end it.
            </Empty>
          )}
          {!!cycles.data?.length && (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Cycle</th>
                    <th>Script</th>
                    <th>Status</th>
                    <th>Started</th>
                    <th className="r">Duration</th>
                  </tr>
                </thead>
                <tbody>
                  {cycles.data.map((c) => (
                    <tr key={c.id}>
                      <td className="num">#{c.id}</td>
                      <td className="mono">{c.script_name ?? `Script ${c.test_script_id}`}</td>
                      <td>
                        <StatusBadge status={c.status} />
                      </td>
                      <td>{fmtDateTime(c.start_time)}</td>
                      <td className="r num">{fmtDuration(c.duration_seconds)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
