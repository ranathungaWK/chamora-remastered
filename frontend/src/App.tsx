import { lazy, Suspense, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from './lib/auth'
import { Shell } from './components/Shell'
import { AppLayout } from './components/AppLayout'
import { LoadingRows } from './components/ui'
import { LoginPage, SignupPage } from './pages/Auth'
import { AppsPage } from './pages/Apps'

const Overview = lazy(() => import('./pages/Overview'))
const Anomalies = lazy(() => import('./pages/Anomalies'))
const Detection = lazy(() => import('./pages/Detection'))
const Endpoints = lazy(() => import('./pages/Endpoints'))
const LoadTests = lazy(() => import('./pages/LoadTests'))
const Compare = lazy(() => import('./pages/Compare'))
const Documents = lazy(() => import('./pages/Documents'))
const Assistant = lazy(() => import('./pages/Assistant'))
const Settings = lazy(() => import('./pages/Settings'))
const NewApp = lazy(() => import('./pages/NewApp'))

function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth()
  const loc = useLocation()
  if (status === 'loading')
    return (
      <div className="shell">
        <LoadingRows />
      </div>
    )
  if (status === 'anon') return <Navigate to="/login" replace state={{ from: loc.pathname }} />
  return <>{children}</>
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { status } = useAuth()
  if (status === 'authed') return <Navigate to="/apps" replace />
  return <>{children}</>
}

const page = (el: ReactNode) => <Suspense fallback={<LoadingRows />}>{el}</Suspense>

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
      <Route path="/signup" element={<PublicOnly><SignupPage /></PublicOnly>} />
      <Route
        element={
          <RequireAuth>
            <Shell />
          </RequireAuth>
        }
      >
        <Route path="/apps" element={<AppsPage />} />
        <Route path="/apps/new" element={page(<NewApp />)} />
        <Route path="/apps/:appId" element={<AppLayout />}>
          <Route index element={page(<Overview />)} />
          <Route path="anomalies" element={page(<Anomalies />)} />
          <Route path="detection" element={page(<Detection />)} />
          <Route path="endpoints" element={page(<Endpoints />)} />
          <Route path="load-tests" element={page(<LoadTests />)} />
          <Route path="compare" element={page(<Compare />)} />
          <Route path="documents" element={page(<Documents />)} />
          <Route path="assistant" element={page(<Assistant />)} />
          <Route path="settings" element={page(<Settings />)} />
        </Route>
      </Route>
      <Route path="/" element={<Navigate to="/apps" replace />} />
      <Route path="*" element={<Navigate to="/apps" replace />} />
    </Routes>
  )
}
