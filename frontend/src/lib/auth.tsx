import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { authEvents, tokenStore } from './api'
import { api } from './endpoints'
import type { User } from './types'

interface AuthState {
  user: User | null
  status: 'loading' | 'authed' | 'anon'
  login: (email: string, password: string) => Promise<void>
  signup: (name: string, email: string, password: string) => Promise<void>
  logout: () => void
  expired: boolean
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const [user, setUser] = useState<User | null>(null)
  const [status, setStatus] = useState<AuthState['status']>(() => (tokenStore.get() ? 'loading' : 'anon'))
  const [expired, setExpired] = useState(false)

  const loadMe = useCallback(async () => {
    try {
      const me = await api.me()
      setUser(me)
      setStatus('authed')
    } catch {
      tokenStore.clear()
      setUser(null)
      setStatus('anon')
    }
  }, [])

  useEffect(() => {
    if (tokenStore.get()) void loadMe()
  }, [loadMe])

  useEffect(() => {
    const onExpired = () => {
      setUser(null)
      setStatus('anon')
      setExpired(true)
      qc.clear()
    }
    authEvents.addEventListener('expired', onExpired)
    return () => authEvents.removeEventListener('expired', onExpired)
  }, [qc])

  const login = useCallback(
    async (email: string, password: string) => {
      const { access_token } = await api.login(email, password)
      tokenStore.set(access_token)
      setExpired(false)
      await loadMe()
    },
    [loadMe],
  )

  const signup = useCallback(
    async (name: string, email: string, password: string) => {
      const { access_token } = await api.signup(name, email, password)
      tokenStore.set(access_token)
      setExpired(false)
      await loadMe()
    },
    [loadMe],
  )

  const logout = useCallback(() => {
    tokenStore.clear()
    setUser(null)
    setStatus('anon')
    qc.clear()
  }, [qc])

  const value = useMemo(() => ({ user, status, login, signup, logout, expired }), [user, status, login, signup, logout, expired])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth outside AuthProvider')
  return ctx
}
