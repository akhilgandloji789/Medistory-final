import { useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { LogOut, Menu, X } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { usePortalReveals } from '../../hooks/usePortalReveals'
import { MedistoryLogo } from '../ui/MedistoryLogo'
import { VoiceTriggerButton } from '../ui/VoiceTriggerButton'
import { ThemeToggleButton } from '../ui/ThemeToggleButton'
import { AmbientLavenderWaves } from '../ui/DaylightAccents'

export function AppShell({ title, subtitle, navItems = [], children }) {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const mainContentRef = useRef(null)

  usePortalReveals(mainContentRef, location.pathname)

  const handleLogout = async () => {
    await signOut()
    navigate('/login')
  }

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-5">
      <div>
        <Link to="/" data-cursor="Home" className="inline-flex items-center px-2 py-1.5">
          <MedistoryLogo size="sm" />
        </Link>

        <nav aria-label="Workspace navigation" className="mt-7 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                data-cursor="Open"
                onClick={() => setDrawerOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-full px-4 py-2.5 min-h-[42px] text-sm font-medium transition-[background-color,color,transform,box-shadow] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
                    isActive
                      ? 'bg-[#1525A8] text-[#F6F2DF] shadow-pill'
                      : 'text-[#11163A] hover:bg-[#EFEAD5] hover:text-[#1525A8]'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            )
          })}
        </nav>
      </div>

      <div className="pt-4 space-y-2.5 border-t border-[#DCD5B9]">
        <div className="rounded-[16px] border border-[#DCD5B9] bg-[#EFEAD5] px-4 py-3">
          <p className="text-xs font-semibold text-[#1525A8] truncate">
            {profile?.full_name || profile?.email}
          </p>
          <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-widest text-[#535775]">
            {profile?.role} workspace
          </p>
        </div>
        <button
          type="button"
          data-cursor="Sign out"
          onClick={handleLogout}
          className="btn-ios-secondary w-full text-xs"
        >
          <LogOut className="h-4 w-4" />
          Sign out
        </button>
        <p className="text-center text-[10px] text-muted-slate pt-1">
          Evidence-first · not a diagnosis
        </p>
      </div>
    </div>
  )

  return (
    <div className="relative min-h-screen text-ink flex flex-col overflow-x-clip">
      <AmbientLavenderWaves />
      <div className="relative z-10 flex flex-1 lg:p-5 lg:gap-5 max-w-[1440px] w-full mx-auto">
        {/* Desktop Editorial Sidebar — pinned while main content scrolls */}
        <aside className="app-shell-sidebar no-print hidden lg:block w-[16.5rem] shrink-0 self-start rounded-[22px] border border-[#DCD5B9] bg-[#FFFDF5]/95 shadow-[0_8px_24px_-12px_rgba(17,22,58,0.10)] h-[calc(100vh-2.5rem)] sticky top-5 overflow-y-auto overscroll-contain">
          {sidebarContent}
        </aside>

        {/* Mobile / Tablet Drawer */}
        {drawerOpen && (
          <div className="no-print fixed inset-0 z-40 flex lg:hidden">
            <div
              className="fixed inset-0 bg-[#11163A]/35 backdrop-blur-sm"
              onClick={() => setDrawerOpen(false)}
              aria-hidden="true"
            />
            <div className="app-shell-sidebar relative z-50 w-72 max-w-[85vw] overflow-y-auto overscroll-contain border-r border-[#DCD5B9] bg-[#FFFDF5] h-full pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-soft">
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close navigation menu"
                className="absolute right-4 top-[max(1rem,env(safe-area-inset-top))] inline-flex h-10 w-10 items-center justify-center rounded-full text-muted-slate hover:bg-[#EFEAD5] hover:text-[#1525A8]"
              >
                <X className="h-5 w-5" />
              </button>
              {sidebarContent}
            </div>
          </div>
        )}

        {/* Main Content */}
        <div className="flex-1 min-w-0 flex flex-col">
          <header className="no-print px-4 sm:px-6 pt-[max(1.1rem,env(safe-area-inset-top))] pb-3">
            <div className="flex items-center gap-3 min-w-0 border-b border-[#DCD5B9] pb-3.5">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#DCD5B9] bg-[#FFFDF5] text-[#1525A8] hover:bg-[#EFEAD5]"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="flex-1 min-w-0">
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#1525A8] truncate">
                  {title}
                </h1>
                {subtitle && <p className="text-xs sm:text-sm text-[#535775] truncate mt-0.5">{subtitle}</p>}
              </div>
              <div className="ml-auto flex items-center gap-2 shrink-0">
                <VoiceTriggerButton />
                <ThemeToggleButton />
              </div>
            </div>
          </header>

          <main className="flex-1 px-4 sm:px-6 py-3 pb-[max(2.5rem,env(safe-area-inset-bottom))]">
            <div key={location.pathname} ref={mainContentRef} className="mx-auto max-w-6xl route-panel-enter">
              {children}
            </div>
          </main>
        </div>
      </div>
    </div>
  )
}
