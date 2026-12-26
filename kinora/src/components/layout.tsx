import { Bell, CalendarDays, CheckSquare, CloudOff, Home, Images, LogOut, Menu, MessageCircle, Plane, Settings, ShieldCheck, Users, Wallet } from 'lucide-react'
import { Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import type { AppNotification } from '@shared/types'
import { signOut } from '@/pages/auth'
import { api } from '@/lib/api'
import { ago } from '@/lib/format'
import { useAction, useData, useLive, useLiveUpdates, useSession } from '@/lib/session'
import { Wordmark } from './logo'
import { Avatar, Button, Dialog, Empty, IconButton, Load, Picture, Spinner, cx, toast } from './ui'

function useSections() {
  const { can, unread } = useSession()
  return [
    { to: '/', label: 'Home', icon: Home },
    { to: '/calendar', label: 'Calendar', icon: CalendarDays },
    { to: '/family', label: 'Family', icon: Users },
    { to: '/messages', label: 'Messages', icon: MessageCircle, badge: unread.messages },
    { to: '/tasks', label: 'Tasks', icon: CheckSquare },
    { to: '/travel', label: 'Travel', icon: Plane },
    ...(can('finances.view') ? [{ to: '/finances', label: 'Finances', icon: Wallet }] : []),
    { to: '/memories', label: 'Memories', icon: Images },
    ...(can('family.admin') ? [{ to: '/admin', label: 'Administration', icon: ShieldCheck }] : []),
    { to: '/settings', label: 'Settings', icon: Settings },
  ] as { to: string; label: string; icon: typeof Home; badge?: number }[]
}
const Badge = ({ n, className }: { n: number; className?: string }) => (n > 0 ? <span className={cx('grid h-5 min-w-5 place-items-center rounded-full bg-accent-ink px-1.5 text-xs font-semibold text-card', className)}>{n > 99 ? '99+' : n}</span> : null)

function Notifications({ onClose }: { onClose: () => void }) {
  const query = useData<AppNotification[]>(['notifications'], '/notifications')
  const read = useAction((ids: string[] | null) => api('PUT', '/notifications/read', { ids }), ['notifications'])
  const unread = query.data?.some((n) => !n.readAt)
  return (
    <Dialog title="Notifications" onClose={onClose} footer={unread ? <Button small variant="ghost" onClick={() => read.mutate(null)}>Mark all as read</Button> : undefined}>
      <Load query={query}>{(items) => items.length === 0
        ? <Empty icon={Bell} title="You’re up to date">News from your family will appear here.</Empty>
        : (
          <ul className="-mx-3 -my-2">
            {items.map((n) => (
              <li key={n.id}>
                <Link to={n.link} onClick={() => { if (!n.readAt) read.mutate([n.id]); onClose() }} className="flex gap-3 rounded-xl px-3 py-3 hover:bg-sunken">
                  <span className={cx('mt-2 size-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-accent')} aria-label={n.readAt ? undefined : 'Unread'} role={n.readAt ? undefined : 'img'} />
                  <span className="min-w-0 flex-1"><span className="block font-medium">{n.title}</span>{n.body && <span className="line-clamp-2 text-soft">{n.body}</span>}<span className="block text-sm text-soft">{ago(n.createdAt)}</span></span>
                </Link>
              </li>
            ))}
          </ul>
        )}</Load>
    </Dialog>
  )
}

export function Layout() {
  useLiveUpdates()
  const sections = useSections()
  const { family, member, unread } = useSession()
  const live = useLive()
  const { pathname } = useLocation()
  const [panel, setPanel] = useState<'notifications' | 'more' | null>(null)
  useEffect(() => { window.scrollTo(0, 0); setPanel(null) }, [pathname])
  const main = ['/', '/calendar', '/messages', '/tasks']
  const bottom = sections.filter((s) => main.includes(s.to))
  const more = sections.filter((s) => !main.includes(s.to))
  const inThread = /^\/messages\/./.test(pathname)
  const leave = () => signOut().catch((e) => toast(e.message, 'error'))
  const bell = (
    <span className="relative inline-flex">
      <IconButton icon={Bell} label={unread.notifications ? `Notifications, ${unread.notifications} unread` : 'Notifications'} onClick={() => setPanel('notifications')} />
      {unread.notifications > 0 && <span className="pointer-events-none absolute top-2.5 right-2.5 size-2 rounded-full bg-accent ring-2 ring-bg md:top-2 md:right-2" />}
    </span>
  )
  return (
    <div className="min-h-dvh md:pl-[76px] lg:pl-60">
      <a href="#main" className="sr-only z-50 rounded-lg bg-primary px-4 py-2 text-on-primary focus:not-sr-only focus:fixed focus:top-3 focus:left-3">Skip to content</a>

      <aside className="fixed inset-y-0 left-0 z-20 hidden w-[76px] flex-col border-r border-line bg-card md:flex lg:w-60">
        <div className="flex h-[72px] items-center justify-center lg:justify-between lg:pr-3 lg:pl-5">
          <Link to="/" aria-label="Kinora home" className="rounded-lg"><span className="hidden lg:block"><Wordmark size={30} /></span><span className="lg:hidden [&_span_span]:hidden"><Wordmark size={34} /></span></Link>
          <span className="hidden lg:block">{bell}</span>
        </div>
        <nav aria-label="Main" className="flex-1 space-y-0.5 overflow-y-auto px-3">
          {sections.map((s) => (
            <NavLink key={s.to} to={s.to} end={s.to === '/'} title={s.label} className={({ isActive }) => cx('relative flex min-h-11 items-center justify-center gap-3 rounded-xl px-3 font-medium transition-colors lg:justify-start', isActive ? 'bg-accent-wash text-accent-ink' : 'text-soft hover:bg-sunken hover:text-ink')}>
              <s.icon size={20} strokeWidth={1.85} /><span className="sr-only lg:not-sr-only lg:flex-1">{s.label}</span>
              {!!s.badge && <Badge n={s.badge} className="absolute top-1 right-1 lg:static" />}
            </NavLink>
          ))}
        </nav>
        <div className="flex flex-col items-center gap-1 border-t border-line p-3 lg:flex-row">
          <span className="lg:hidden">{bell}</span>
          <Link to="/settings" className="flex min-w-0 flex-1 items-center gap-3 rounded-xl p-1.5 hover:bg-sunken" title="Your profile">
            <Avatar member={member} size={36} />
            <span className="hidden min-w-0 lg:block"><span className="block truncate text-sm font-medium">{member.name}</span><span className="block truncate text-[13px] text-soft">{family.name} family</span></span>
          </Link>
          <IconButton icon={LogOut} label="Sign out" onClick={leave} />
        </div>
      </aside>

      {!inThread && (
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-line bg-card px-4 pt-[env(safe-area-inset-top)] md:hidden" style={{ boxSizing: 'content-box' }}>
          <Link to="/" aria-label="Kinora home"><Wordmark size={28} /></Link>
          <div className="flex items-center gap-1">{bell}<Link to="/settings" aria-label="Your profile" className="grid size-11 place-items-center"><Avatar member={member} size={30} /></Link></div>
        </header>
      )}
      {live === 'offline' && (
        <div role="status" className="flex items-center justify-center gap-2 bg-warn-wash px-4 py-2 text-sm font-medium text-warn">
          <CloudOff size={16} />{navigator.onLine ? 'Reconnecting. What you see may be out of date.' : 'You are offline. Changes cannot be saved until you reconnect.'}
        </div>
      )}
      <main id="main" tabIndex={-1} className={cx('outline-none', !inThread && 'pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0')}>
        <Suspense fallback={<Spinner />}><Outlet /></Suspense>
      </main>

      {!inThread && (
        <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-line bg-card pb-[env(safe-area-inset-bottom)] md:hidden">
          {bottom.map((s) => (
            <NavLink key={s.to} to={s.to} end={s.to === '/'} className={({ isActive }) => cx('relative flex min-h-[58px] flex-col items-center justify-center gap-1 text-xs font-medium', isActive ? 'text-accent-ink' : 'text-soft')}>
              <s.icon size={22} strokeWidth={1.85} />{s.label}{!!s.badge && <Badge n={s.badge} className="absolute top-1 left-1/2 ml-1.5" />}
            </NavLink>
          ))}
          <button type="button" onClick={() => setPanel('more')} className={cx('flex min-h-[58px] flex-col items-center justify-center gap-1 text-xs font-medium', more.some((s) => pathname.startsWith(s.to)) ? 'text-accent-ink' : 'text-soft')}><Menu size={22} strokeWidth={1.85} />More</button>
        </nav>
      )}
      {panel === 'notifications' && <Notifications onClose={() => setPanel(null)} />}
      {panel === 'more' && (
        <Dialog title={`${family.name} family`} onClose={() => setPanel(null)}>
          <div className="flex items-center gap-3"><Picture imageId={family.imageId} name={family.name} size={44} square /><span className="text-soft">Signed in as {member.name}</span></div>
          <ul className="-mx-2">
            {more.map((s) => <li key={s.to}><Link to={s.to} className="flex min-h-12 items-center gap-4 rounded-xl px-2 font-medium hover:bg-sunken"><s.icon size={21} strokeWidth={1.85} className="text-soft" />{s.label}</Link></li>)}
            <li><button type="button" onClick={leave} className="flex min-h-12 w-full items-center gap-4 rounded-xl px-2 font-medium hover:bg-sunken"><LogOut size={21} strokeWidth={1.85} className="text-soft" />Sign out</button></li>
          </ul>
        </Dialog>
      )}
    </div>
  )
}
