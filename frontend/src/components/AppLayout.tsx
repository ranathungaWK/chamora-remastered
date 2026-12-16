import { useState } from 'react'
import { NavLink, Outlet, useOutletContext, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  Activity,
  AlertTriangle,
  BotMessageSquare,
  FileText,
  GitCompareArrows,
  Gauge,
  Menu,
  Network,
  Settings,
  SlidersHorizontal,
} from 'lucide-react'
import { api } from '../lib/endpoints'
import type { Application } from '../lib/types'
import { ApiError } from '../lib/api'
import { Empty, IconButton, LoadingRows } from './ui'
import { Link } from 'react-router-dom'

export interface AppCtx {
  app: Application
  appId: number
}

// eslint-disable-next-line react-refresh/only-export-components
export const useApp = () => useOutletContext<AppCtx>()

export function AppLayout() {
  const { appId: raw } = useParams()
  const appId = Number(raw)
  const valid = Number.isInteger(appId) && appId > 0
  const [open, setOpen] = useState(false)

  const { data: app, error, isLoading } = useQuery({ queryKey: ['app', appId], queryFn: () => api.app(appId), enabled: valid })
  const { data: counts } = useQuery({
    queryKey: ['anomaly-counts', appId],
    queryFn: () => api.anomalyCounts(appId),
    enabled: valid && !!app,
    refetchInterval: 30_000,
  })

  if (!valid || (error instanceof ApiError && (error.status === 404 || error.status === 403)))
    return (
      <div className="page page--narrow">
        <Empty icon={<AlertTriangle />} title="Application not found" action={<Link to="/apps">Back to applications</Link>}>
          It may have been removed, or it belongs to another account.
        </Empty>
      </div>
    )

  const items = [
    { to: '', end: true, label: 'Overview', icon: Gauge },
    { to: 'anomalies', label: 'Anomalies', icon: AlertTriangle, count: counts?.total },
    { to: 'detection', label: 'Detection', icon: SlidersHorizontal },
    { to: 'endpoints', label: 'Endpoints', icon: Network },
  ]
  const testing = [
    { to: 'load-tests', label: 'Load tests', icon: Activity },
    { to: 'compare', label: 'Compare runs', icon: GitCompareArrows },
  ]
  const knowledge = [
    { to: 'assistant', label: 'Assistant', icon: BotMessageSquare },
    { to: 'documents', label: 'Documents', icon: FileText },
    { to: 'settings', label: 'Settings', icon: Settings },
  ]
  const link = (i: { to: string; end?: boolean; label: string; icon: typeof Gauge; count?: number }) => (
    <NavLink key={i.label} to={i.to} end={i.end}>
      <i.icon aria-hidden="true" />
      {i.label}
      {!!i.count && (
        <span className="rail__count" aria-label={`${i.count} open`}>
          {i.count > 99 ? '99+' : i.count}
        </span>
      )}
    </NavLink>
  )

  return (
    <div className="app-layout">
      <aside className="rail" data-open={open} aria-label="Application sections">
        <div className="rail__app">
          <div className="field__hint">Application</div>
          <div className="rail__app-name" title={app?.name}>
            {app?.name ?? '…'}
          </div>
        </div>
        <nav onClick={() => setOpen(false)}>
          {items.map(link)}
          <div className="rail__group">Testing</div>
          {testing.map(link)}
          <div className="rail__group">Knowledge</div>
          {knowledge.map(link)}
        </nav>
      </aside>
      <main className="app-main" id="main" tabIndex={-1}>
        <div className="rail-toggle" style={{ padding: '12px 16px 0' }}>
          <IconButton label="Open sections menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            <Menu />
          </IconButton>
        </div>
        {isLoading || !app ? <LoadingRows rows={6} /> : <Outlet context={{ app, appId } satisfies AppCtx} />}
      </main>
    </div>
  )
}
