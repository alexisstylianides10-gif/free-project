import './styles.css'
import { QueryClientProvider } from '@tanstack/react-query'
import { Component, type ReactNode, StrictMode, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router'
import { Layout } from './components/layout'
import { Mark } from './components/logo'
import { Button, Overlays, Page } from './components/ui'
import { ApiError } from './lib/api'
import { applyTheme, savedTheme } from './lib/device'
import { SessionProvider, queryClient, useMe } from './lib/session'
import { CreateFamily, ForgotPassword, JoinFamily, Landing, NoFamily, ResetPassword, SignIn, Splash, Verified } from './pages/auth'
import { Home } from './pages/home'

const page = <K extends string>(load: () => Promise<Record<K, React.ComponentType>>, name: K) => lazy(async () => ({ default: (await load())[name] }))
const Calendar = page(() => import('./pages/calendar'), 'Calendar')
const Members = page(() => import('./pages/family'), 'Members')
const Announcements = page(() => import('./pages/family'), 'Announcements')
const MemberProfile = page(() => import('./pages/family'), 'MemberProfile')
const Messages = page(() => import('./pages/messages'), 'Messages')
const Tasks = page(() => import('./pages/tasks'), 'Tasks')
const Shopping = page(() => import('./pages/tasks'), 'Shopping')
const Trips = page(() => import('./pages/travel'), 'Trips')
const TripPage = page(() => import('./pages/travel'), 'TripPage')
const ComingHome = page(() => import('./pages/travel'), 'ComingHome')
const Finances = page(() => import('./pages/finances'), 'Finances')
const Memories = page(() => import('./pages/memories'), 'Memories')
const Albums = page(() => import('./pages/memories'), 'Albums')
const SettingsPage = page(() => import('./pages/settings'), 'SettingsPage')
const Admin = page(() => import('./pages/admin'), 'Admin')
const Welcome = page(() => import('./pages/admin'), 'Welcome')

function Offline({ retry }: { retry: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-4 px-6 text-center">
      <Mark size={56} />
      <h1 className="text-xl font-semibold">{navigator.onLine ? 'Kinora cannot be reached' : 'You are offline'}</h1>
      <p className="text-soft">Your family’s information is not kept on this device, so it needs a connection.</p>
      <Button onClick={retry}>Try again</Button>
    </main>
  )
}
const NotFound = () => <Page title="Page not found"><p className="mb-5 text-soft">This page does not exist, or it has been removed.</p><Link to="/"><Button variant="secondary">Go to Home</Button></Link></Page>

/** After signing in, return to the page that asked for it. */
const Resume = () => <Navigate to={(useLocation().state as { from?: string } | null)?.from ?? '/'} replace />

function App() {
  const me = useMe()
  const location = useLocation()
  const signedOut = me.error instanceof ApiError && me.error.status === 401
  if (!me.data || signedOut) {
    if (me.isPending) return <Splash />
    if (!signedOut) return <Offline retry={() => me.refetch()} />
    return (
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/create" element={<CreateFamily />} />
        <Route path="/join" element={<JoinFamily />} />
        <Route path="/sign-in" element={<SignIn />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/verified" element={<Verified />} />
        <Route path="*" element={<Navigate to="/sign-in" replace state={{ from: location.pathname + location.search }} />} />
      </Routes>
    )
  }
  const { session, user } = me.data
  if (location.pathname === '/reset-password') return <ResetPassword />
  if (!session) return <NoFamily name={user.name} />
  if (location.pathname === '/verified') return <Verified />
  if (session.member.role === 'admin' && !session.family.onboarded) return <SessionProvider value={{ ...session, email: user.email }}><Welcome /></SessionProvider>
  return (
    <SessionProvider value={{ ...session, email: user.email }}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<Home />} />
          <Route path="/calendar" element={<Calendar />} />
          <Route path="/family" element={<Members />} />
          <Route path="/family/announcements" element={<Announcements />} />
          <Route path="/family/:id" element={<MemberProfile />} />
          <Route path="/messages/:id?" element={<Messages />} />
          <Route path="/tasks" element={<Tasks />} />
          <Route path="/tasks/shopping" element={<Shopping />} />
          <Route path="/travel" element={<Trips />} />
          <Route path="/travel/trips/:id" element={<TripPage />} />
          <Route path="/travel/coming-home" element={<ComingHome />} />
          <Route path="/finances" element={<Finances />} />
          <Route path="/memories" element={<Memories />} />
          <Route path="/memories/albums" element={<Albums />} />
          <Route path="/settings/:tab?" element={<SettingsPage />} />
          <Route path="/admin/:tab?" element={<Admin />} />
          {['/create', '/join', '/sign-in', '/forgot-password'].map((p) => <Route key={p} path={p} element={<Resume />} />)}
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </SessionProvider>
  )
}

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  override render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-4 px-6 text-center">
        <Mark size={56} />
        <h1 className="text-xl font-semibold">Something went wrong on this page</h1>
        <p className="text-soft">Reloading usually fixes it, especially after an update.</p>
        <Button onClick={() => location.reload()}>Reload</Button>
      </main>
    )
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Boundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter><App /></BrowserRouter>
        <Overlays />
      </QueryClientProvider>
    </Boundary>
  </StrictMode>,
)

if ('serviceWorker' in navigator && import.meta.env.PROD) void navigator.serviceWorker.register('/sw.js').catch(() => undefined)
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme(savedTheme()))
