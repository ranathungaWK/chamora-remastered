import { useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { AlertOctagon, AlertTriangle } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { ApiError, errorMessage } from '../lib/api'
import { Button, Logo, Notice, TextField } from '../components/ui'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function Aside() {
  return (
    <aside className="auth__aside" aria-hidden="true">
      <div className="logo" style={{ color: '#fff' }}>
        <Logo />
        <span>Chamora</span>
      </div>
      <div>
        <h2>Know what broke, why, and what changed between runs.</h2>
        <p>
          Chamora reads your containers&rsquo; metrics, flags anomalies per endpoint, explains the likely root cause and compares load-test
          cycles side by side.
        </p>
        <div className="auth__preview">
          <div className="row">
            <AlertOctagon size={16} color="#e5484d" />
            <b>Memory leak</b> checkout-api
            <span>0.95</span>
          </div>
          <div className="row">
            <AlertTriangle size={16} color="#fbb315" />
            <b>Latency p95</b> orders-api
            <span>0.71</span>
          </div>
          <div className="row">
            <AlertTriangle size={16} color="#fbb315" />
            <b>Error rate</b> payments
            <span>0.64</span>
          </div>
        </div>
      </div>
      <p style={{ fontSize: 13, color: '#8b8d94' }}>Self-hosted observability for container workloads.</p>
    </aside>
  )
}

interface Errors {
  name?: string
  email?: string
  password?: string
}

function useAuthForm(mode: 'login' | 'signup') {
  const { login, signup, expired } = useAuth()
  const nav = useNavigate()
  const loc = useLocation()
  const [errors, setErrors] = useState<Errors>({})
  const [status, setStatus] = useState<{ tone: 'error' | 'info'; text: string } | null>(
    expired ? { tone: 'info', text: 'Your session ended. Sign in again to continue.' } : null,
  )
  const [busy, setBusy] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const name = String(f.get('name') ?? '').trim()
    const email = String(f.get('email') ?? '').trim()
    const password = String(f.get('password') ?? '')
    const errs: Errors = {}
    if (mode === 'signup' && name.length < 2) errs.name = 'Write your name, at least 2 letters.'
    if (!EMAIL_RE.test(email)) errs.email = 'Write an email address with an @, like you@company.com.'
    if (mode === 'signup' && password.length < 8) errs.password = 'Use at least 8 characters for the password.'
    if (mode === 'login' && !password) errs.password = 'Write your password.'
    setErrors(errs)
    const n = Object.keys(errs).length
    if (n) {
      setStatus({ tone: 'error', text: n === 1 ? 'One field needs a fix.' : `${n} fields need a fix.` })
      const first = formRef.current?.querySelector<HTMLInputElement>('[aria-invalid="true"]')
      setTimeout(() => (formRef.current?.querySelector<HTMLInputElement>('[aria-invalid="true"]') ?? first)?.focus(), 0)
      return
    }
    setBusy(true)
    setStatus(null)
    try {
      if (mode === 'login') await login(email, password)
      else await signup(name, email, password)
      const from = (loc.state as { from?: string } | null)?.from
      nav(from && from.startsWith('/apps') ? from : '/apps', { replace: true })
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setErrors({ email: 'An account with this email already exists. Sign in instead.' })
        setStatus({ tone: 'error', text: 'This email is already registered.' })
      } else if (err instanceof ApiError && err.status === 401) {
        setStatus({ tone: 'error', text: 'That email and password do not match an account.' })
      } else if (err instanceof ApiError && err.status === 422) {
        const fe = err.fieldErrors
        setErrors({ name: fe.full_name, email: fe.email, password: fe.password })
        setStatus({ tone: 'error', text: err.message })
      } else setStatus({ tone: 'error', text: errorMessage(err) })
    } finally {
      setBusy(false)
    }
  }
  return { errors, status, busy, onSubmit, formRef }
}

export function LoginPage() {
  const { errors, status, busy, onSubmit, formRef } = useAuthForm('login')
  return (
    <div className="auth">
      <main className="auth__panel" id="main">
        <div className="auth__card">
          <div className="logo">
            <Logo />
            <span>Chamora</span>
          </div>
          <div style={{ display: 'grid', gap: 8 }}>
            <h1>Sign in</h1>
            <p className="muted">Welcome back. Your applications are waiting.</p>
          </div>
          <form ref={formRef} className="form" onSubmit={onSubmit} noValidate>
            {status?.tone === 'info' && <Notice>{status.text}</Notice>}
            <TextField label="Email" name="email" type="email" autoComplete="email" error={errors.email} required />
            <TextField label="Password" name="password" type="password" autoComplete="current-password" error={errors.password} required />
            <Button type="submit" variant="primary" block loading={busy}>
              Sign in
            </Button>
            <p className="form__status" role="status" data-tone={status?.tone === 'error' ? 'error' : undefined}>
              {status?.tone === 'error' ? status.text : busy ? 'Signing in' : ''}
            </p>
          </form>
          <p className="muted" style={{ fontSize: 15 }}>
            New to Chamora? <Link to="/signup">Create an account</Link>
          </p>
        </div>
      </main>
      <Aside />
    </div>
  )
}

export function SignupPage() {
  const { errors, status, busy, onSubmit, formRef } = useAuthForm('signup')
  return (
    <div className="auth">
      <main className="auth__panel" id="main">
        <div className="auth__card">
          <div className="logo">
            <Logo />
            <span>Chamora</span>
          </div>
          <div style={{ display: 'grid', gap: 8 }}>
            <h1>Create your account</h1>
            <p className="muted">Register an application and start detecting anomalies in minutes.</p>
          </div>
          <form ref={formRef} className="form" onSubmit={onSubmit} noValidate>
            <TextField label="Full name" name="name" autoComplete="name" error={errors.name} maxLength={50} required />
            <TextField label="Work email" name="email" type="email" autoComplete="email" error={errors.email} required />
            <TextField
              label="Password"
              name="password"
              type="password"
              autoComplete="new-password"
              hint="At least 8 characters."
              error={errors.password}
              maxLength={128}
              required
            />
            <Button type="submit" variant="primary" block loading={busy}>
              Create account
            </Button>
            <p className="form__status" role="status" data-tone={status?.tone === 'error' ? 'error' : undefined}>
              {status?.tone === 'error' ? status.text : busy ? 'Creating your account' : ''}
            </p>
          </form>
          <p className="muted" style={{ fontSize: 15 }}>
            Already have an account? <Link to="/login">Sign in</Link>
          </p>
        </div>
      </main>
      <Aside />
    </div>
  )
}
