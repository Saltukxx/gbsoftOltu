import { ReactNode, useState, useMemo, useEffect, useRef } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useAuthStore } from '@/stores/authStore'
import { ROUTE_ROLES, hasAnyRole } from '@/utils/roleAccess'
import { LogoSlot } from '@/components/ui/Coupon'
import {
  LayoutDashboard,
  CalendarRange,
  Truck,
  MessageSquare,
  ClipboardList,
  LogOut,
  Menu,
  X,
  Settings,
  Users,
  BarChart3,
  Package,
  Route,
  type LucideIcon,
} from 'lucide-react'

interface DashboardLayoutProps {
  children: ReactNode
}

interface NavItem {
  name: string
  short: string
  href: string
  icon: LucideIcon
  roles: readonly string[]
}

const ROLE_LABELS: Record<string, string> = {
  PRESIDENT: 'Belediye Başkanı',
  ADMIN: 'Yönetici',
  SUPERVISOR: 'Amir',
  OPERATOR: 'Operatör',
  MESSENGER: 'Kurye',
  DEPO_KULLANICISI: 'Depo Sorumlusu',
}

const ALL_NAV: NavItem[] = [
  { name: 'Genel Durum', short: 'Durum', href: '/dashboard', icon: LayoutDashboard, roles: ROUTE_ROLES.dashboard },
  { name: 'Görevler', short: 'Görevler', href: '/tasks', icon: ClipboardList, roles: ROUTE_ROLES.tasks },
  { name: 'Mesajlar', short: 'Mesajlar', href: '/messages', icon: MessageSquare, roles: ROUTE_ROLES.messages },
  { name: 'Vardiyalar', short: 'Vardiya', href: '/shifts', icon: CalendarRange, roles: ROUTE_ROLES.shifts },
  { name: 'Araçlar', short: 'Araçlar', href: '/vehicles', icon: Truck, roles: ROUTE_ROLES.vehicles },
  { name: 'Depo', short: 'Depo', href: '/warehouse', icon: Package, roles: ROUTE_ROLES.warehouse },
  { name: 'Rotalar', short: 'Rotalar', href: '/route-optimization', icon: Route, roles: ROUTE_ROLES.routeOptimization },
  { name: 'Analiz', short: 'Analiz', href: '/analysis', icon: BarChart3, roles: ROUTE_ROLES.analysis },
  { name: 'Kullanıcılar', short: 'Kullanıcı', href: '/users', icon: Users, roles: ROUTE_ROLES.users },
]

export default function DashboardLayout({ children }: DashboardLayoutProps) {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [keyboardOpen, setKeyboardOpen] = useState(false)
  const { user, logout } = useAuthStore()
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const drawerCloseRef = useRef<HTMLButtonElement>(null)
  const drawerPanelRef = useRef<HTMLDivElement>(null)

  const handleLogout = () => {
    logout()
    // Do not leak cached data of this user into the next session
    queryClient.clear()
    navigate('/login')
  }

  const navigation = useMemo(
    () => ALL_NAV.filter((item) => hasAnyRole(user?.role, item.roles as never)),
    [user?.role]
  )

  // Phone tab bar: the first four destinations of this role, the rest live in the menu
  const tabItems = navigation.slice(0, 4)
  const isActivePath = (href: string) => location.pathname === href || location.pathname.startsWith(href + '/')
  const current = navigation.find((n) => isActivePath(n.href))
  const onSettings = isActivePath('/settings')
  // "Menü" stands for every destination that is not a tab, so it lights up for them
  const menuHoldsCurrent = !tabItems.some((t) => isActivePath(t.href))

  // New page: close the drawer and start at the top
  useEffect(() => {
    setDrawerOpen(false)
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior })
  }, [location.pathname])

  // Drawer: Esc closes, page behind does not scroll, focus moves in and comes back
  useEffect(() => {
    if (!drawerOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawerOpen(false)
        return
      }
      if (e.key !== 'Tab' || !drawerPanelRef.current) return
      const focusables = drawerPanelRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')
      if (focusables.length === 0) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    const t = window.setTimeout(() => drawerCloseRef.current?.focus(), 30)
    const trigger = menuButtonRef.current
    return () => {
      window.clearTimeout(t)
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousOverflow
      if (trigger && document.activeElement && drawerPanelRef.current?.contains(document.activeElement)) {
        trigger.focus({ preventScroll: true })
      }
    }
  }, [drawerOpen])

  // While the on-screen keyboard is up (a text field has focus on a phone), the tab bar steps aside
  useEffect(() => {
    const isTextField = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false
      if (el.isContentEditable || el.tagName === 'TEXTAREA') return true
      if (el.tagName !== 'INPUT') return false
      const type = (el as HTMLInputElement).type
      return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image'].includes(type)
    }
    const narrow = () => window.matchMedia('(max-width: 1023.98px)').matches
    const onIn = (e: FocusEvent) => narrow() && isTextField(e.target) && setKeyboardOpen(true)
    const onOut = (e: FocusEvent) => {
      if (isTextField(e.target) && !isTextField(e.relatedTarget)) setKeyboardOpen(false)
    }
    document.addEventListener('focusin', onIn)
    document.addEventListener('focusout', onOut)
    return () => {
      document.removeEventListener('focusin', onIn)
      document.removeEventListener('focusout', onOut)
    }
  }, [])

  const userBlock = (
    <div className="border-t border-white/20 px-5 py-4">
      <p className="font-semibold text-white truncate">
        {user?.firstName} {user?.lastName}
      </p>
      <p className="text-sm text-navy-200 truncate">{ROLE_LABELS[user?.role ?? ''] ?? user?.role}</p>
      <div className="mt-3 flex gap-2">
        <NavLink
          to="/settings"
          className={({ isActive }) =>
            clsx(
              'inline-flex h-11 lg:h-9 items-center gap-1.5 px-3 lg:px-2.5 font-cond font-bold uppercase text-xs tracking-[0.06em] border transition-colors',
              isActive ? 'bg-white text-navy-900 border-white' : 'border-white/40 text-white hover:bg-white/10 active:bg-white/20'
            )
          }
        >
          <Settings className="h-4 w-4" aria-hidden="true" />
          Ayarlar
        </NavLink>
        <button
          type="button"
          onClick={handleLogout}
          className="inline-flex h-11 lg:h-9 items-center gap-1.5 px-3 lg:px-2.5 font-cond font-bold uppercase text-xs tracking-[0.06em] border border-white/40 text-white hover:bg-stamp-500 hover:border-stamp-500 active:bg-stamp-600 transition-colors"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          Çıkış
        </button>
      </div>
    </div>
  )

  const navList = (
    <ul className="py-3">
      {navigation.map((item) => (
        <li key={item.href}>
          <NavLink
            to={item.href}
            className={({ isActive }) =>
              clsx(
                'group relative flex items-center gap-3 h-12 lg:h-11 pl-5 pr-4 font-cond font-bold uppercase text-[15px] tracking-[0.05em] transition-colors',
                isActive
                  ? 'bg-stock-100 text-navy-900 mr-0'
                  : 'text-navy-100 hover:bg-white/10 hover:text-white active:bg-white/15 mr-3'
              )
            }
          >
            {({ isActive }) => (
              <>
                <item.icon
                  className={clsx('h-[18px] w-[18px] shrink-0', isActive ? 'text-stamp-500' : 'text-navy-300 group-hover:text-white')}
                  strokeWidth={2}
                  aria-hidden="true"
                />
                {item.name}
              </>
            )}
          </NavLink>
        </li>
      ))}
    </ul>
  )

  const brand = (
    <div className="flex items-center gap-3 px-5 pt-5 pb-4 border-b border-white/20">
      <LogoSlot inverted className="h-11 w-11 shrink-0" />
      <div className="min-w-0">
        <p className="font-cond font-extrabold uppercase text-white text-[19px] leading-[1.05] tracking-[0.02em]">
          Oltu
          <br />
          Belediyesi
        </p>
      </div>
    </div>
  )

  const tabClass = (active: boolean) =>
    clsx(
      'relative flex h-16 w-full flex-col items-center justify-center gap-1 font-cond font-bold uppercase text-[11px] tracking-[0.06em] transition-colors duration-150 active:bg-white/10',
      active ? 'text-white bg-navy-800' : 'text-navy-200'
    )
  const tabMark = (active: boolean) => (
    <span
      aria-hidden="true"
      className={clsx(
        'absolute inset-x-3 top-0 h-[3px] bg-stamp-500 origin-center transition-transform duration-200 ease-out',
        active ? 'scale-x-100' : 'scale-x-0'
      )}
    />
  )

  return (
    <div className="app-shell min-h-screen bg-stock-100 lg:grid lg:grid-cols-[240px_minmax(0,1fr)]">
      {/* Desktop rail */}
      <aside className="hidden lg:flex lg:flex-col bg-navy-900 sticky top-0 h-screen" aria-label="Ana menü">
        {brand}
        <nav className="flex-1 overflow-y-auto">{navList}</nav>
        {userBlock}
      </aside>

      {/* Phone / tablet top bar */}
      <header className="lg:hidden sticky top-0 z-30 bg-navy-900 text-white pt-[env(safe-area-inset-top)]">
        <div className="flex items-center gap-3 h-14 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]">
          <LogoSlot inverted className="h-8 w-8 shrink-0" />
          <p className="font-cond font-extrabold uppercase text-[17px] tracking-[0.03em] truncate">
            {current?.name ?? (onSettings ? 'Ayarlar' : 'Oltu Belediyesi')}
          </p>
          <button
            ref={menuButtonRef}
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="ml-auto inline-flex h-11 w-11 items-center justify-center text-white hover:bg-white/10 active:bg-white/20 transition-colors"
            aria-label="Menüyü aç"
            aria-expanded={drawerOpen}
            aria-controls="mobile-drawer"
          >
            <Menu className="h-6 w-6" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Phone drawer: always mounted so it can slide both ways */}
      <div
        id="mobile-drawer"
        className={clsx('lg:hidden fixed inset-0 z-50', drawerOpen ? 'visible' : 'invisible pointer-events-none delay-200')}
        role="dialog"
        aria-modal="true"
        aria-label="Menü"
        aria-hidden={!drawerOpen}
        {...(!drawerOpen ? { inert: '' as unknown as boolean } : {})}
      >
        <div
          className={clsx(
            'absolute inset-0 bg-navy-950/60 transition-opacity duration-200 ease-out',
            drawerOpen ? 'opacity-100' : 'opacity-0'
          )}
          onClick={() => setDrawerOpen(false)}
        />
        <div
          ref={drawerPanelRef}
          className={clsx(
            'absolute inset-y-0 right-0 w-[min(320px,86vw)] bg-navy-900 flex flex-col shadow-2xl',
            'pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pr-[env(safe-area-inset-right)]',
            'transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] will-change-transform',
            drawerOpen ? 'translate-x-0' : 'translate-x-full'
          )}
        >
          <div className="flex items-center justify-end h-14 px-2">
            <button
              ref={drawerCloseRef}
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="inline-flex h-11 w-11 items-center justify-center text-white hover:bg-white/10 active:bg-white/20 transition-colors"
              aria-label="Menüyü kapat"
            >
              <X className="h-6 w-6" aria-hidden="true" />
            </button>
          </div>
          {brand}
          <nav className="flex-1 overflow-y-auto overscroll-contain">{navList}</nav>
          {userBlock}
        </div>
      </div>

      <main className="min-w-0 pb-[calc(4rem+env(safe-area-inset-bottom)+1.5rem)] lg:pb-0">
        <div className="mx-auto max-w-[1600px] px-4 py-5 sm:px-6 lg:px-8 lg:py-7">{children}</div>
      </main>

      {/* Phone tab bar for field staff */}
      <nav
        className={clsx(
          'lg:hidden fixed bottom-0 inset-x-0 z-30 bg-navy-900 border-t border-navy-700 pb-[env(safe-area-inset-bottom)]',
          'transition-transform duration-200 ease-out',
          keyboardOpen ? 'translate-y-full' : 'translate-y-0'
        )}
        aria-label="Hızlı menü"
        aria-hidden={keyboardOpen || undefined}
      >
        <ul
          className="grid px-[env(safe-area-inset-left)]"
          style={{ gridTemplateColumns: `repeat(${tabItems.length + 1}, minmax(0, 1fr))` }}
        >
          {tabItems.map((item) => (
            <li key={item.href}>
              <NavLink to={item.href} className={({ isActive }) => tabClass(isActive)} tabIndex={keyboardOpen ? -1 : undefined}>
                {({ isActive }) => (
                  <>
                    {tabMark(isActive)}
                    <item.icon className={clsx('h-5 w-5 transition-colors', isActive && 'text-stamp-400')} aria-hidden="true" />
                    {item.short}
                  </>
                )}
              </NavLink>
            </li>
          ))}
          <li>
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className={tabClass(menuHoldsCurrent)}
              aria-expanded={drawerOpen}
              aria-controls="mobile-drawer"
              tabIndex={keyboardOpen ? -1 : undefined}
            >
              {tabMark(menuHoldsCurrent)}
              <Menu className={clsx('h-5 w-5 transition-colors', menuHoldsCurrent && 'text-stamp-400')} aria-hidden="true" />
              Menü
            </button>
          </li>
        </ul>
      </nav>
    </div>
  )
}
