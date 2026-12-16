import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Network, Pencil, Plus, Trash2 } from 'lucide-react'
import { useApp } from '../components/AppLayout'
import { api } from '../lib/endpoints'
import { ApiError, errorMessage } from '../lib/api'
import { Button, Dialog, Empty, IconButton, PageHead, TextField, useConfirm, useToast } from '../components/ui'
import type { Endpoint } from '../lib/types'

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.:/\- ]*$/

export default function Endpoints() {
  const { app, appId } = useApp()
  const qc = useQueryClient()
  const toast = useToast()
  const { confirm, node } = useConfirm()
  const [editing, setEditing] = useState<Endpoint | 'new' | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['app', appId] })
    qc.invalidateQueries({ queryKey: ['config-summary', appId] })
    qc.invalidateQueries({ queryKey: ['apps'] })
  }
  const save = useMutation({
    mutationFn: (body: { target_name: string; container_name: string }) =>
      editing === 'new' || !editing ? api.addEndpoint(appId, body) : api.updateEndpoint(appId, editing.id, body),
    onSuccess: () => {
      toast(editing === 'new' ? 'Endpoint added.' : 'Endpoint saved.')
      setEditing(null)
      refresh()
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 422) setErrors(e.fieldErrors)
      else toast(errorMessage(e), 'error')
    },
  })
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteEndpoint(appId, id),
    onSuccess: () => {
      toast('Endpoint removed.')
      refresh()
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  })

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const target_name = String(f.get('target_name') ?? '').trim()
    const container_name = String(f.get('container_name') ?? '').trim()
    const errs: Record<string, string> = {}
    if (!NAME_RE.test(target_name)) errs.target_name = 'Write the target name: letters, numbers, and _ . : / - only.'
    if (!NAME_RE.test(container_name)) errs.container_name = 'Write the container name: letters, numbers, and _ . : / - only.'
    setErrors(errs)
    if (Object.keys(errs).length) {
      setTimeout(() => (e.target as HTMLFormElement).querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(), 0)
      return
    }
    save.mutate({ target_name, container_name })
  }

  const current = editing && editing !== 'new' ? editing : null

  return (
    <div className="page">
      {node}
      <PageHead
        title="Endpoints"
        sub="The services Chamora scrapes. The target name must match the label in your metrics, the container the one that runs it."
        actions={
          <Button
            variant="primary"
            onClick={() => {
              setErrors({})
              setEditing('new')
            }}
          >
            <Plus aria-hidden="true" /> Add endpoint
          </Button>
        }
      />
      <section className="card">
        {app.endpoints.length === 0 ? (
          <Empty icon={<Network />} title="No endpoints">
            Add the first service to watch.
          </Empty>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Target name</th>
                  <th>Container</th>
                  <th className="r">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {app.endpoints.map((ep) => (
                  <tr key={ep.id}>
                    <td style={{ fontWeight: 550 }}>{ep.target_name}</td>
                    <td className="mono">{ep.container_name}</td>
                    <td className="r">
                      <IconButton
                        label={`Edit ${ep.target_name}`}
                        onClick={() => {
                          setErrors({})
                          setEditing(ep)
                        }}
                      >
                        <Pencil />
                      </IconButton>
                      <IconButton
                        label={`Remove ${ep.target_name}`}
                        onClick={async () => {
                          if (await confirm(`Remove ${ep.target_name}?`, 'Its detection rule and open anomalies are removed too.', 'Remove endpoint')) remove.mutate(ep.id)
                        }}
                      >
                        <Trash2 />
                      </IconButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Dialog open={!!editing} onClose={() => setEditing(null)} title={current ? `Edit ${current.target_name}` : 'Add an endpoint'}>
        {editing && (
          <form className="form" onSubmit={submit} noValidate>
            <TextField label="Target name" name="target_name" defaultValue={current?.target_name} error={errors.target_name} maxLength={255} placeholder="checkout-api" />
            <TextField label="Container name" name="container_name" defaultValue={current?.container_name} error={errors.container_name} maxLength={255} placeholder="shop-checkout-1" />
            <div className="btn-row" style={{ justifyContent: 'flex-end' }}>
              <Button onClick={() => setEditing(null)}>Cancel</Button>
              <Button type="submit" variant="primary" loading={save.isPending}>
                {current ? 'Save endpoint' : 'Add endpoint'}
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  )
}
