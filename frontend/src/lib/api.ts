// Thin fetch client. One place adds the token, turns FastAPI errors into
// readable messages and signs the user out on an expired session.

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '/api/v1'
const COMPARE_BASE = (import.meta.env.VITE_COMPARE_BASE as string | undefined) ?? '/compare-api'

const TOKEN_KEY = 'chamora.token'

export const tokenStore = {
  get: (): string | null => {
    try {
      return localStorage.getItem(TOKEN_KEY)
    } catch {
      return null
    }
  },
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
}

export class ApiError extends Error {
  status: number
  fieldErrors: Record<string, string>
  constructor(status: number, message: string, fieldErrors: Record<string, string> = {}) {
    super(message)
    this.status = status
    this.fieldErrors = fieldErrors
  }
}

type Detail = string | { loc?: (string | number)[]; msg?: string }[] | Record<string, unknown> | undefined

function readDetail(detail: Detail, status: number): { message: string; fields: Record<string, string> } {
  const fields: Record<string, string> = {}
  if (typeof detail === 'string') return { message: detail, fields }
  if (Array.isArray(detail)) {
    for (const d of detail) {
      const key = String(d.loc?.[d.loc.length - 1] ?? '')
      const msg = (d.msg ?? 'Invalid value').replace(/^Value error, /, '')
      if (key && !fields[key]) fields[key] = msg
    }
    const n = detail.length
    return { message: n === 1 ? Object.values(fields)[0] ?? 'Check the highlighted field.' : `Check the ${n} highlighted fields.`, fields }
  }
  return { message: statusMessage(status), fields }
}

function statusMessage(status: number): string {
  if (status === 401) return 'Your session has ended. Sign in again.'
  if (status === 403) return 'You do not have access to this.'
  if (status === 404) return 'Not found.'
  if (status === 413) return 'That file is too large.'
  if (status === 415) return 'That file type is not supported.'
  if (status === 429) return 'Too many attempts. Wait a minute and try again.'
  if (status >= 500) return 'The server could not complete this. Try again shortly.'
  return 'Something went wrong.'
}

export const authEvents = new EventTarget()

interface RequestOptions {
  method?: string
  body?: unknown
  form?: FormData
  query?: Record<string, string | number | boolean | undefined | null>
  base?: 'api' | 'compare'
  raw?: boolean
  signal?: AbortSignal
}

export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const base = opts.base === 'compare' ? COMPARE_BASE : API_BASE
  let url = base + path
  if (opts.query) {
    const qs = new URLSearchParams()
    for (const [k, v] of Object.entries(opts.query)) if (v !== undefined && v !== null && v !== '') qs.set(k, String(v))
    const s = qs.toString()
    if (s) url += (url.includes('?') ? '&' : '?') + s
  }
  const headers: Record<string, string> = { Accept: 'application/json' }
  const token = tokenStore.get()
  if (token) headers.Authorization = `Bearer ${token}`
  let body: BodyInit | undefined
  if (opts.form) body = opts.form
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(opts.body)
  }

  let res: Response
  try {
    res = await fetch(url, { method: opts.method ?? (body ? 'POST' : 'GET'), headers, body, signal: opts.signal })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new ApiError(0, 'Cannot reach the server. Check your connection.')
  }

  if (res.status === 401 && token) {
    tokenStore.clear()
    authEvents.dispatchEvent(new Event('expired'))
  }
  if (!res.ok) {
    let detail: Detail
    try {
      detail = (await res.json())?.detail
    } catch {
      detail = undefined
    }
    const { message, fields } = readDetail(detail, res.status)
    throw new ApiError(res.status, res.status >= 500 ? statusMessage(res.status) : message, fields)
  }
  if (opts.raw) return res as unknown as T
  if (res.status === 204) return undefined as T
  const ct = res.headers.get('content-type') ?? ''
  return (ct.includes('json') ? await res.json() : await res.text()) as T
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message
  if (e instanceof Error) return e.message
  return 'Something went wrong.'
}
