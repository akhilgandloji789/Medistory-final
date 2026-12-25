import { useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { LogOut, Menu, X } from 'lucide-react'
import { motion, useReducedMotion } from 'framer-motion'
import { useAuth } from '../../context/AuthContext'
import { MedistoryLogo } from '../ui/MedistoryLogo'
import { DisclaimerBanner } from './DisclaimerBanner'

export function AppShell({ title, subtitle, navItems = [], children }) {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()
  const reduce = useReducedMotion()

  const handleLogout = async () => {
    await signOut()
    navigate('/login')
  }

  const navLinks = (onNavigate) =>
    navItems.map((item) => {
      const Icon = item.icon
      return (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          onClick={onNavigate}
          className={({ isActive }) =>
            `relative inline-flex items-center gap-2 rounded-[4px] px-3 py-2 min-h-[40px] text-xs sm:text-sm font-semibold whitespace-nowrap ${
              isActive ? 'text-cobalt' : 'text-parchment/90 hover:text-parchment'
            }`
          }
        >
          {({ isActive }) => (
            <>
              {isActive && (
                <motion.span
                  layoutId="workspace-nav-pill"
                  className="absolute inset-0 rounded-[4px] bg-parchment"
                  transition={reduce ? { duration: 0 } : { type: 'spring', duration: 0.35, bounce: 0 }}
                />
              )}
              <Icon className="relative z-10 h-4 w-4 shrink-0" />
              <span className="relative z-10">{item.label}</span>
            </>
          )}
        </NavLink>
      )
    })

  return (
    <div className="relative min-h-dvh text-ink flex flex-col overflow-x-clip bg-parchment">
      <DisclaimerBanner />
      <header className="no-print cobalt-scanlines text-parchment">
        <div className="mx-auto flex max-w-[1440px] items-center gap-3 px-4 sm:px-6 py-3">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation menu"
            className="lg:hidden inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[4px] bg-parchment text-cobalt"
          >
            <Menu className="h-5 w-5" />
          </button>

          <Link to="/" className="shrink-0">
            <MedistoryLogo size="sm" variant="dark" />
          </Link>

          <nav aria-label="Workspace navigation" className="hidden lg:flex flex-1 items-center gap-1 overflow-x-auto px-2">
            {navLinks()}
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <div className="hidden sm:block text-right min-w-0">
              <p className="text-xs font-semibold truncate max-w-[12rem]">{profile?.full_name || profile?.email}</p>
              <p className="text-[11px] text-parchment/75 capitalize">{profile?.role}</p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="btn-cream px-3 py-2 min-h-[40px] text-xs"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      {drawerOpen && (
        <div className="no-print fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-ink/40"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-50 w-72 max-w-[85vw] bg-parchment-elevated h-full pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] hairline">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close navigation menu"
              className="absolute right-4 top-[max(1rem,env(safe-area-inset-top))] inline-flex h-10 w-10 items-center justify-center rounded-[4px] text-ink hover:bg-parchment-recessed"
            >
              <X className="h-5 w-5" />
            </button>
            <div className="flex h-full flex-col p-5">
              <MedistoryLogo size="sm" />
              <nav aria-label="Workspace navigation" className="mt-6 flex flex-col gap-1">
                {navItems.map((item) => {
                  const Icon = item.icon
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      onClick={() => setDrawerOpen(false)}
                      className={({ isActive }) =>
                        `flex items-center gap-3 rounded-[4px] px-3 py-2.5 min-h-[44px] text-sm font-semibold ${
                          isActive ? 'bg-cobalt text-parchment' : 'text-ink hover:bg-parchment-recessed'
                        }`
                      }
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </NavLink>
                  )
                })}
              </nav>
              <p className="mt-auto text-xs text-muted-slate">AI-assisted, not a diagnosis</p>
            </div>
          </div>
        </div>
      )}

      <div className="flex-1 min-w-0">
        <div className="no-print px-4 sm:px-6 pt-5 pb-2 max-w-[1440px] mx-auto">
          <h1 className="font-display text-3xl sm:text-4xl tracking-tight text-ink">{title}</h1>
          {subtitle && <p className="text-sm text-muted-slate mt-1">{subtitle}</p>}
        </div>
        <main className="flex-1 px-4 sm:px-6 py-3 pb-[max(2.5rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto max-w-[1440px]">{children}</div>
        </main>
      </div>
    </div>
  )
}
