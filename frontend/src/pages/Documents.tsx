import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileText, Trash2, Upload } from 'lucide-react'
import { useApp } from '../components/AppLayout'
import { api } from '../lib/endpoints'
import { errorMessage } from '../lib/api'
import { Empty, IconButton, LoadingRows, Notice, PageHead, useConfirm, useToast } from '../components/ui'

const ALLOWED = ['.txt', '.md', '.pdf']
const MAX = 10 * 1024 * 1024

export default function Documents() {
  const { appId } = useApp()
  const qc = useQueryClient()
  const toast = useToast()
  const { confirm, node } = useConfirm()
  const [err, setErr] = useState('')
  const [over, setOver] = useState(false)
  const q = useQuery({ queryKey: ['documents', appId], queryFn: () => api.documents(appId) })
  const upload = useMutation({
    mutationFn: (f: File) => api.uploadDocument(appId, f),
    onSuccess: (d) => {
      toast(`${d.file_name} added. The assistant can use it now.`)
      qc.invalidateQueries({ queryKey: ['documents', appId] })
    },
    onError: (e) => setErr(errorMessage(e)),
  })
  const remove = useMutation({
    mutationFn: api.deleteDocument,
    onSuccess: () => {
      toast('Document removed.')
      qc.invalidateQueries({ queryKey: ['documents', appId] })
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  })
  const pick = (f?: File) => {
    setErr('')
    if (!f) return
    if (!ALLOWED.some((x) => f.name.toLowerCase().endsWith(x))) return setErr('Choose a .txt, .md or .pdf file.')
    if (f.size > MAX) return setErr('Documents can be 10 MB at most.')
    upload.mutate(f)
  }
  return (
    <div className="page">
      {node}
      <PageHead title="Documents" sub="Runbooks, architecture notes and post-mortems. The assistant reads them to answer questions about this application." />
      <section className="card">
        <div className="card__body" style={{ display: 'grid', gap: 12 }}>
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
            <span style={{ fontWeight: 550, color: 'var(--ink)' }}>{upload.isPending ? 'Uploading…' : 'Drop a document here, or choose a file'}</span>
            <span className="field__hint">.txt, .md or .pdf, up to 10 MB</span>
            <input
              type="file"
              className="sr-only"
              accept=".txt,.md,.pdf,text/plain,text/markdown,application/pdf"
              onChange={(e) => {
                pick(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </label>
          {err && (
            <p className="field__error" role="alert">
              {err}
            </p>
          )}
        </div>
        {q.isLoading && <LoadingRows rows={3} />}
        {q.error && (
          <div style={{ padding: 24 }}>
            <Notice tone="error">{errorMessage(q.error)}</Notice>
          </div>
        )}
        {q.data?.length === 0 && (
          <Empty icon={<FileText />} title="No documents yet">
            Add a runbook so the assistant can point to your own procedures.
          </Empty>
        )}
        {!!q.data?.length && (
          <ul className="list-plain" style={{ borderTop: '1px solid var(--line)' }}>
            {q.data.map((d) => (
              <li key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 24px', borderBottom: '1px solid var(--line)' }}>
                <FileText size={18} className="muted" aria-hidden="true" />
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{d.file_name}</span>
                <IconButton
                  label={`Remove ${d.file_name}`}
                  onClick={async () => {
                    if (await confirm(`Remove ${d.file_name}?`, 'The assistant will stop using it.', 'Remove document')) remove.mutate(d.id)
                  }}
                >
                  <Trash2 />
                </IconButton>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
