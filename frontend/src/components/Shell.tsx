import { useEffect, useRef, useState } from 'react'
import { Link, Outlet, useMatch } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, LogOut, Moon, Sun, LayoutGrid } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useTheme } from '../lib/theme'
import { api } from '../lib/endpoints'
import { initials } from '../lib/format'
import { IconButton, Logo } from './ui'

export function Shell() {
  const { user, logout } = useAuth()
  const [theme, toggleTheme] = useTheme()
  const [menu, setMenu] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const match = useMatch('/apps/:appId/*')
  const appId = match?.params.appId && /^\d+$/.test(match.params.appId) ? Number(match.params.appId) : null
  const { data: app } = useQuery({ queryKey: ['app', appId], queryFn: () => api.app(appId!), enabled: appId !== null })

  useEffect(() => {
    if (!menu) return
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [menu])

  return (
    <>
      <header className="topbar">
        <div className="topbar__inner">
          <a className="skip-link" href="#main">
            Skip to content
          </a>
          <Link to="/apps" className="logo" aria-label="Chamora, all applications">
            <Logo />
            <span>Chamora</span>
          </Link>
          <nav className="topbar__crumbs" aria-label="Breadcrumb">
            <ChevronRight size={16} aria-hidden="true" />
            <Link to="/apps">Applications</Link>
            {appId !== null && (
              <>
                <ChevronRight size={16} aria-hidden="true" />
                <strong aria-current="page">{app?.name ?? '…'}</strong>
              </>
            )}
          </nav>
          <div className="topbar__spacer" />
          <IconButton label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'} onClick={toggleTheme}>
            {theme === 'dark' ? <Sun /> : <Moon />}
          </IconButton>
          <div ref={menuRef} style={{ position: 'relative' }}>
            <button type="button" className="user-chip" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
              <span className="avatar" aria-hidden="true">
                {initials(user?.username ?? '')}
              </span>
              <span className="sr-only">Account menu</span>
            </button>
            {menu && (
              <div className="menu" role="menu">
                <div className="menu__meta">
                  <div style={{ fontWeight: 550 }}>{user?.username}</div>
                  <div className="muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {user?.email}
                  </div>
                </div>
                <Link className="menu__item" role="menuitem" to="/apps" onClick={() => setMenu(false)}>
                  <LayoutGrid aria-hidden="true" /> All applications
                </Link>
                <button className="menu__item" role="menuitem" type="button" onClick={logout}>
                  <LogOut aria-hidden="true" /> Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>
      <div className="shell">
        <Outlet />
      </div>
    </>
  )
}
