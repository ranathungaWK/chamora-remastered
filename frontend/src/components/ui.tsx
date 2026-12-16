import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'
import { AlertOctagon, AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react'

/* ---------- buttons ---------- */

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary'
  size?: 'md' | 'sm'
  loading?: boolean
  danger?: boolean
  block?: boolean
}

export function Button({ variant = 'secondary', size = 'md', loading, danger, block, className = '', children, disabled, ...rest }: BtnProps) {
  const cls = ['btn', `btn--${variant}`, size === 'sm' && 'btn--sm', danger && 'btn--danger', block && 'btn--block', className]
    .filter(Boolean)
    .join(' ')
  return (
    <button type="button" className={cls} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading && <span className="spinner" aria-hidden="true" />}
      {children}
    </button>
  )
}

export function IconButton({ label, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" className="icon-btn" aria-label={label} title={label} {...rest}>
      {children}
    </button>
  )
}

/* ---------- form fields ---------- */

interface FieldShell {
  label: string
  hint?: ReactNode
  error?: string
  className?: string
}

function useFieldIds(error?: string, hint?: ReactNode) {
  const id = useId()
  const describedBy = [error ? `${id}-err` : null, hint ? `${id}-hint` : null].filter(Boolean).join(' ') || undefined
  return { id, describedBy }
}

export function TextField({ label, hint, error, className = '', ...input }: FieldShell & InputHTMLAttributes<HTMLInputElement>) {
  const { id, describedBy } = useFieldIds(error, hint)
  return (
    <div className={`field ${className}`}>
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <input id={id} className="input" aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...input} />
      {hint && !error && (
        <span className="field__hint" id={`${id}-hint`}>
          {hint}
        </span>
      )}
      {error && (
        <span className="field__error" id={`${id}-err`}>
          {error}
        </span>
      )}
    </div>
  )
}

export function TextArea({ label, hint, error, className = '', ...input }: FieldShell & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const { id, describedBy } = useFieldIds(error, hint)
  return (
    <div className={`field ${className}`}>
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <textarea id={id} className="textarea" aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...input} />
      {hint && !error && (
        <span className="field__hint" id={`${id}-hint`}>
          {hint}
        </span>
      )}
      {error && (
        <span className="field__error" id={`${id}-err`}>
          {error}
        </span>
      )}
    </div>
  )
}

export function SelectField({
  label,
  hint,
  error,
  className = '',
  children,
  ...select
}: FieldShell & SelectHTMLAttributes<HTMLSelectElement>) {
  const { id, describedBy } = useFieldIds(error, hint)
  return (
    <div className={`field ${className}`}>
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <select id={id} className="select" aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...select}>
        {children}
      </select>
      {hint && !error && (
        <span className="field__hint" id={`${id}-hint`}>
          {hint}
        </span>
      )}
      {error && (
        <span className="field__error" id={`${id}-err`}>
          {error}
        </span>
      )}
    </div>
  )
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
  hideLabel,
  ariaLabel,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  disabled?: boolean
  hideLabel?: boolean
  ariaLabel?: string
}) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-label={ariaLabel ?? (hideLabel ? label : undefined)} />
      <span className="switch__track" aria-hidden="true" />
      {!hideLabel && <span>{label}</span>}
    </label>
  )
}

/* ---------- badges ---------- */

export function SeverityBadge({ severity }: { severity: string }) {
  if (severity === 'CRITICAL')
    return (
      <span className="badge badge--critical">
        <AlertOctagon aria-hidden="true" />
        Critical
      </span>
    )
  if (severity === 'WARNING')
    return (
      <span className="badge badge--warning">
        <AlertTriangle aria-hidden="true" />
        Warning
      </span>
    )
  return <span className="badge">{severity}</span>
}

const statusTone: Record<string, 'good' | 'warning' | 'critical' | 'info' | undefined> = {
  completed: 'good',
  passed: 'good',
  aborted: 'warning',
  active: 'good',
  connected: 'good',
  running: 'info',
  queued: 'info',
  pending: 'warning',
  failed: 'critical',
  inactive: 'critical',
  error: 'critical',
}

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const tone = statusTone[status.toLowerCase()]
  const text = label ?? status.charAt(0).toUpperCase() + status.slice(1).toLowerCase()
  return (
    <span className={`badge ${tone ? `badge--${tone}` : ''}`}>
      {tone === 'good' && <CheckCircle2 aria-hidden="true" />}
      {tone === 'critical' && <XCircle aria-hidden="true" />}
      {tone === 'warning' && <AlertTriangle aria-hidden="true" />}
      {tone === 'info' && <span className="spinner" style={{ width: 12, height: 12, borderWidth: 1.5 }} aria-hidden="true" />}
      {text}
    </span>
  )
}

/* ---------- states ---------- */

export function Empty({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty__icon" aria-hidden="true">
        {icon}
      </div>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  )
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error' | 'warning'; children: ReactNode }) {
  const Icon = tone === 'error' ? XCircle : tone === 'warning' ? AlertTriangle : Info
  return (
    <div className={`notice notice--${tone}`} role={tone === 'error' ? 'alert' : undefined}>
      <Icon aria-hidden="true" />
      <div>{children}</div>
    </div>
  )
}

export function Skeleton({ h = 16, w = '100%', style }: { h?: number; w?: number | string; style?: React.CSSProperties }) {
  return <div className="skeleton" style={{ height: h, width: w, ...style }} aria-hidden="true" />
}

export function LoadingRows({ rows = 4 }: { rows?: number }) {
  return (
    <div style={{ display: 'grid', gap: 14, padding: 24 }} role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} h={18} w={`${90 - i * 12}%`} />
      ))}
    </div>
  )
}

/* ---------- dialog ---------- */

export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
  drawer,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
  drawer?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      className={drawer ? 'drawer' : `dialog ${wide ? 'dialog--wide' : ''}`}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
    >
      {open && (
        <>
          <div className="dialog__head">
            <h2 id={titleId}>{title}</h2>
            <IconButton label="Close" onClick={onClose}>
              <X />
            </IconButton>
          </div>
          <div className="dialog__body">{children}</div>
          {footer && <div className="dialog__foot">{footer}</div>}
        </>
      )}
    </dialog>
  )
}

export function useConfirm() {
  const [state, setState] = useState<null | { title: string; body: ReactNode; action: string; resolve: (v: boolean) => void }>(null)
  const confirm = useCallback(
    (title: string, body: ReactNode, action = 'Confirm') => new Promise<boolean>((resolve) => setState({ title, body, action, resolve })),
    [],
  )
  const close = (v: boolean) => {
    state?.resolve(v)
    setState(null)
  }
  const node = (
    <Dialog
      open={!!state}
      onClose={() => close(false)}
      title={state?.title ?? ''}
      footer={
        <>
          <Button onClick={() => close(false)}>Cancel</Button>
          <Button variant="primary" onClick={() => close(true)}>
            {state?.action}
          </Button>
        </>
      }
    >
      <p className="muted">{state?.body}</p>
    </Dialog>
  )
  return { confirm, node }
}

/* ---------- toasts ---------- */

interface Toast {
  id: number
  tone: 'ok' | 'error' | 'info'
  text: string
}
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => {})

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const push = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t.slice(-3), { id, tone, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'error' ? 6000 : 3500)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast--${t.tone}`}>
            {t.tone === 'error' ? <XCircle aria-hidden="true" /> : t.tone === 'ok' ? <CheckCircle2 aria-hidden="true" /> : <Info aria-hidden="true" />}
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export const useToast = () => useContext(ToastCtx)

export function PageHead({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {actions && <div className="btn-row">{actions}</div>}
    </div>
  )
}

export function Logo() {
  return (
    <svg className="logo__mark" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="var(--ink)" />
      <path d="M6 19h5l3-8 4 12 3-7h5" fill="none" stroke="var(--action)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
