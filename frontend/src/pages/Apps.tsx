import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Boxes, GitBranch, Network, Plus } from 'lucide-react'
import { api } from '../lib/endpoints'
import type { Application } from '../lib/types'
import { Empty, LoadingRows, Notice, PageHead, StatusBadge } from '../components/ui'
import { errorMessage } from '../lib/api'

function AppCard({ app }: { app: Application }) {
  const { data: counts } = useQuery({ queryKey: ['anomaly-counts', app.id], queryFn: () => api.anomalyCounts(app.id) })
  const { data: mon } = useQuery({ queryKey: ['monitoring', app.id], queryFn: () => api.monitoringStatus(app.id), staleTime: 60_000 })
  const crit = counts?.CRITICAL ?? 0
  const warn = counts?.WARNING ?? 0
  return (
    <Link to={`/apps/${app.id}`} className="card card--link card--pad" style={{ display: 'grid', gap: 16, alignContent: 'start', minHeight: 196 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
        <h2 style={{ fontSize: 18, overflow: 'hidden', textOverflow: 'ellipsis' }}>{app.name}</h2>
        {mon && <StatusBadge status={mon.status} label={mon.status === 'connected' ? 'Monitoring' : mon.status === 'pending' ? 'No metrics source' : 'Metrics unreachable'} />}
      </div>
      <p className="muted" style={{ fontSize: 15, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', minHeight: 46 }}>
        {app.description || 'No description yet.'}
      </p>
      <div style={{ display: 'flex', gap: 20, fontSize: 14, alignItems: 'center', flexWrap: 'wrap', marginTop: 'auto' }}>
        <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
          <Network size={16} aria-hidden="true" className="muted" />
          {app.endpoints.length} {app.endpoints.length === 1 ? 'endpoint' : 'endpoints'}
        </span>
        <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
          <span className="dot dot--critical" aria-hidden="true" />
          {crit} critical
        </span>
        <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
          <span className="dot dot--warning" aria-hidden="true" />
          {warn} warning
        </span>
        {app.github_repo && <GitBranch size={16} aria-label="Repository linked" className="muted" />}
      </div>
    </Link>
  )
}

export function AppsPage() {
  const { data, isLoading, error } = useQuery({ queryKey: ['apps'], queryFn: api.apps })
  return (
    <main className="page" id="main">
      <PageHead
        title="Applications"
        sub="Each application groups the endpoints Chamora watches, their detection rules and their load tests."
        actions={
          data && data.length > 0 ? (
            <Link to="/apps/new" className="btn btn--primary">
              <Plus aria-hidden="true" /> Add application
            </Link>
          ) : undefined
        }
      />
      {isLoading && <LoadingRows rows={5} />}
      {error && <Notice tone="error">{errorMessage(error)}</Notice>}
      {data && data.length === 0 && (
        <div className="card">
          <Empty
            icon={<Boxes />}
            title="Add your first application"
            action={
              <Link to="/apps/new" className="btn btn--primary">
                <Plus aria-hidden="true" /> Add application
              </Link>
            }
          >
            Point Chamora at the VictoriaMetrics source for your containers and name the endpoints to watch. Detection starts on its own.
          </Empty>
        </div>
      )}
      {data && data.length > 0 && (
        <div className="grid-3">
          {data.map((a) => (
            <AppCard key={a.id} app={a} />
          ))}
        </div>
      )}
    </main>
  )
}
