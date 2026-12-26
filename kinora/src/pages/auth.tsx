import { ArrowRight, KeyRound, LogIn, MailCheck, Users } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { CURRENCIES, PASSWORD_MIN } from '@shared/constants'
import { ROLE_LABELS, type Role } from '@shared/permissions'
import { Mark, Wordmark } from '@/components/logo'
import { Button, Field, Input, Picture, Select, toast } from '@/components/ui'
import { api, type ApiError } from '@/lib/api'
import { first, zone } from '@/lib/format'
import { disablePush } from '@/lib/device'
import { queryClient, useMe } from '@/lib/session'

/** The logo's idea at full size: every path leads back to one home. */
function Paths() {
  const paths = ['M120 300C250 300 330 110 480 96', 'M120 300C260 300 360 226 520 222', 'M120 300C260 300 350 392 505 402', 'M120 300C230 300 300 505 440 528']
  const ends: [number, number, string][] = [[480, 96, '#7FA2E6'], [520, 222, '#fff'], [505, 402, '#7FA2E6'], [440, 528, '#fff']]
  return (
    <svg viewBox="0 0 600 600" className="h-full w-full" aria-hidden="true">
      <g fill="none" stroke="#fff" strokeOpacity=".32" strokeWidth="2.5" strokeLinecap="round">
        {paths.map((d) => <path key={d} d={d} pathLength={1} className="draw" />)}
        <path d="M120 170v260" pathLength={1} className="draw" strokeOpacity="1" strokeWidth="14" />
      </g>
      <g className="appear">{ends.map(([x, y, fill]) => <circle key={y} cx={x} cy={y} r="13" fill={fill} />)}</g>
    </svg>
  )
}

function Frame({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  useEffect(() => { document.title = `${title} · Kinora` }, [title])
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(440px,1fr)_minmax(0,1.1fr)]">
      <main className="flex flex-col px-5 pt-6 pb-10 sm:px-10">
        <Link to="/" className="self-start rounded-lg" aria-label="Kinora home"><Wordmark size={34} /></Link>
        <div className="mx-auto my-auto w-full max-w-[400px] py-10">
          <h1 className="text-[28px] leading-tight font-semibold tracking-tight">{title}</h1>
          {intro && <p className="mt-2 text-soft">{intro}</p>}
          <div className="mt-7">{children}</div>
        </div>
      </main>
      <aside className="relative m-3 hidden overflow-hidden rounded-3xl bg-[#17243A] lg:block" aria-hidden="true">
        <div className="absolute inset-[8%]"><Paths /></div>
      </aside>
    </div>
  )
}
const Problem = ({ text }: { text: string | null }) => (text ? <p role="alert" className="rounded-xl bg-danger-wash px-4 py-3 text-sm text-danger">{text}</p> : null)
const quiet = 'font-medium text-accent-ink underline-offset-4 hover:underline'

export function Landing() {
  const actions = [
    { to: '/create', icon: Users, title: 'Create a family', text: 'Start a private space and invite everyone.' },
    { to: '/join', icon: KeyRound, title: 'Join a family', text: 'You have an invitation code.' },
    { to: '/sign-in', icon: LogIn, title: 'Sign in', text: 'You already have an account.' },
  ]
  return (
    <Frame title="Closer, wherever life takes you." intro="One private space for your family’s plans, messages, trips and memories.">
      <ul className="space-y-3">
        {actions.map((a, i) => (
          <li key={a.to}>
            <Link to={a.to} className={i === 0 ? 'group flex items-center gap-4 rounded-2xl bg-primary p-4 text-on-primary transition-colors hover:bg-primary-hover' : 'group card flex items-center gap-4 p-4 transition-colors hover:border-line-strong'}>
              <a.icon size={22} strokeWidth={1.75} className="shrink-0" />
              <span className="flex-1"><span className="block font-semibold">{a.title}</span><span className={i === 0 ? 'text-sm opacity-75' : 'text-sm text-soft'}>{a.text}</span></span>
              <ArrowRight size={18} className="opacity-50 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </li>
        ))}
      </ul>
    </Frame>
  )
}

function CheckEmail({ email }: { email: string }) {
  const [sent, setSent] = useState(false)
  return (
    <Frame title="Check your email" intro={<>We sent a link to <strong className="font-medium text-ink">{email}</strong>. Open it to confirm your address and finish.</>}>
      <MailCheck size={40} strokeWidth={1.4} className="mb-6 text-accent" />
      <p className="mb-4 text-sm text-soft">Nothing after a few minutes? Look in your spam folder, or send it again.</p>
      <Button variant="secondary" disabled={sent} onClick={async () => {
        try {
          await api('POST', '/auth/send-verification-email', { email, callbackURL: '/verified' })
          setSent(true)
          toast('Sent again')
        } catch (e) {
          toast((e as Error).message, 'error')
        }
      }}>{sent ? 'Sent' : 'Send again'}</Button>
      {import.meta.env.DEV && <p className="mt-6 text-sm text-soft">Development: read it in the <a className={quiet} href="/api/dev/outbox">outbox</a>.</p>}
    </Frame>
  )
}

function useSubmit(run: () => Promise<void>) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return {
    busy, error, setError,
    submit: async (e?: React.FormEvent) => {
      e?.preventDefault()
      setBusy(true)
      setError(null)
      try {
        await run()
      } catch (err) {
        setError((err as Error).message)
      } finally {
        setBusy(false)
      }
    },
  }
}
const checkPassword = (a: string, b: string) => {
  if (a.length < PASSWORD_MIN) throw new Error(`Use at least ${PASSWORD_MIN} characters for your password.`)
  if (a !== b) throw new Error('The two passwords do not match.')
}
const guessCurrency = () => (zone === 'Europe/London' ? 'GBP' : zone.startsWith('America/') ? 'USD' : 'EUR')

export function CreateFamily() {
  const [v, set] = useState({ familyName: '', name: '', email: '', password: '', again: '', currency: guessCurrency() })
  const [sent, setSent] = useState(false)
  const form = useSubmit(async () => {
    checkPassword(v.password, v.again)
    const { again: _, ...input } = v
    await api('POST', '/register/family', { ...input, timezone: zone })
    setSent(true)
  })
  const on = (k: keyof typeof v) => (e: { target: { value: string } }) => set({ ...v, [k]: e.target.value })
  if (sent) return <CheckEmail email={v.email} />
  return (
    <Frame title="Create your family" intro="You will be the administrator. Next, you can add everyone else.">
      <form onSubmit={form.submit} className="space-y-4">
        <Field label="Family name" hint="For example, your surname."><Input required maxLength={60} autoFocus value={v.familyName} onChange={on('familyName')} /></Field>
        <Field label="Your full name"><Input required maxLength={80} autoComplete="name" value={v.name} onChange={on('name')} /></Field>
        <Field label="Email"><Input required type="email" autoComplete="email" value={v.email} onChange={on('email')} /></Field>
        <Field label="Password" hint={`At least ${PASSWORD_MIN} characters.`}><Input required type="password" autoComplete="new-password" value={v.password} onChange={on('password')} /></Field>
        <Field label="Repeat password"><Input required type="password" autoComplete="new-password" value={v.again} onChange={on('again')} /></Field>
        <Field label="Currency for shared expenses"><Select value={v.currency} onChange={on('currency')}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Problem text={form.error} />
        <Button type="submit" busy={form.busy} className="w-full">Create family</Button>
      </form>
      <p className="mt-6 text-sm text-soft">Have an invitation code? <Link className={quiet} to="/join">Join a family</Link></p>
    </Frame>
  )
}

type Invite = { familyName: string; familyImage: string | null; memberName: string; role: Role }
function CodeStep({ onFound, busyLabel = 'Continue' }: { onFound: (code: string, invite: Invite) => void; busyLabel?: string }) {
  const location = useLocation()
  // Shared links carry the code after '#', so it never reaches server logs.
  const [code, setCode] = useState(() => decodeURIComponent(/code=([^&]+)/.exec(location.hash)?.[1] ?? ''))
  const form = useSubmit(async () => onFound(code, await api<Invite>('POST', '/invitations/check', { code })))
  useEffect(() => {
    if (code) {
      history.replaceState(history.state, '', location.pathname)
      void form.submit()
    }
    // Only for the code in the link.
    // eslint-disable-next-line
  }, [])
  return (
    <form onSubmit={form.submit} className="space-y-4">
      <Field label="Invitation code" hint="It looks like KIN-AB23-CD45-EF." error={form.error}>
        <Input required autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={30} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} className="font-medium tracking-[0.12em]" />
      </Field>
      <Button type="submit" busy={form.busy} className="w-full">{busyLabel}</Button>
    </form>
  )
}
function InviteCard({ invite }: { invite: Invite }) {
  return (
    <div className="card mb-6 flex items-center gap-4 p-4">
      {invite.familyImage ? <img src={invite.familyImage} alt="" className="size-14 rounded-2xl object-cover" /> : <Picture imageId={null} name={invite.familyName} size={56} square />}
      <div><p className="font-semibold">{invite.familyName} family</p><p className="text-sm text-soft">Joining as {invite.memberName}, {ROLE_LABELS[invite.role].toLowerCase()}</p></div>
    </div>
  )
}

export function JoinFamily() {
  const [found, setFound] = useState<{ code: string; invite: Invite } | null>(null)
  const [v, set] = useState({ email: '', password: '', again: '' })
  const [sent, setSent] = useState(false)
  const form = useSubmit(async () => {
    checkPassword(v.password, v.again)
    await api('POST', '/register/join', { code: found!.code, email: v.email, password: v.password })
    setSent(true)
  })
  if (sent) return <CheckEmail email={v.email} />
  if (!found) {
    return (
      <Frame title="Join your family" intro="Enter the personal code your family administrator gave you.">
        <CodeStep onFound={(code, invite) => setFound({ code, invite })} />
        <p className="mt-6 text-sm text-soft">Already registered? <Link className={quiet} to="/sign-in">Sign in</Link> and enter the code there.</p>
      </Frame>
    )
  }
  return (
    <Frame title={`Hello, ${first(found.invite.memberName)}`} intro="Create your own account to finish joining.">
      <InviteCard invite={found.invite} />
      <form onSubmit={form.submit} className="space-y-4">
        <Field label="Email"><Input required autoFocus type="email" autoComplete="email" value={v.email} onChange={(e) => set({ ...v, email: e.target.value })} /></Field>
        <Field label="Password" hint={`At least ${PASSWORD_MIN} characters.`}><Input required type="password" autoComplete="new-password" value={v.password} onChange={(e) => set({ ...v, password: e.target.value })} /></Field>
        <Field label="Repeat password"><Input required type="password" autoComplete="new-password" value={v.again} onChange={(e) => set({ ...v, again: e.target.value })} /></Field>
        <Problem text={form.error} />
        <Button type="submit" busy={form.busy} className="w-full">Create account</Button>
      </form>
      <button type="button" className={`mt-6 text-sm ${quiet}`} onClick={() => setFound(null)}>Use a different code</button>
    </Frame>
  )
}

export function SignIn() {
  const [v, set] = useState({ email: '', password: '' })
  const [unverified, setUnverified] = useState(false)
  const form = useSubmit(async () => {
    try {
      await api('POST', '/auth/sign-in/email', v)
    } catch (e) {
      if ((e as ApiError).code === 'EMAIL_NOT_VERIFIED') return setUnverified(true)
      throw (e as ApiError).status === 401 ? new Error('That email and password do not match.') : e
    }
    // The app then leaves this page by itself and returns to where the person was going.
    await queryClient.resetQueries({ queryKey: ['me'] })
  })
  if (unverified) return <CheckEmail email={v.email} />
  return (
    <Frame title="Welcome back">
      <form onSubmit={form.submit} className="space-y-4">
        <Field label="Email"><Input required autoFocus type="email" autoComplete="username" value={v.email} onChange={(e) => set({ ...v, email: e.target.value })} /></Field>
        <Field label="Password"><Input required type="password" autoComplete="current-password" value={v.password} onChange={(e) => set({ ...v, password: e.target.value })} /></Field>
        <Problem text={form.error} />
        <Button type="submit" busy={form.busy} className="w-full">Sign in</Button>
      </form>
      <p className="mt-6 flex justify-between text-sm"><Link className={quiet} to="/forgot-password">Forgot your password?</Link><Link className={quiet} to="/">Other options</Link></p>
    </Frame>
  )
}

export function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const form = useSubmit(async () => {
    await api('POST', '/auth/request-password-reset', { email })
    setSent(true)
  })
  return (
    <Frame title="Reset your password" intro={sent ? `If ${email} has an account, a link is on its way. It works for one hour.` : 'We will email you a link to choose a new one.'}>
      {!sent && (
        <form onSubmit={form.submit} className="space-y-4">
          <Field label="Email"><Input required autoFocus type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Problem text={form.error} />
          <Button type="submit" busy={form.busy} className="w-full">Send link</Button>
        </form>
      )}
      <p className="mt-6 text-sm"><Link className={quiet} to="/sign-in">Back to sign in</Link></p>
    </Frame>
  )
}

export function ResetPassword() {
  const navigate = useNavigate()
  const [token] = useState(() => decodeURIComponent(/token=([^&]+)/.exec(location.hash)?.[1] ?? ''))
  const [v, set] = useState({ password: '', again: '' })
  const form = useSubmit(async () => {
    checkPassword(v.password, v.again)
    await api('POST', '/auth/reset-password', { token, newPassword: v.password })
    toast('Password changed. Sign in with the new one.')
    navigate('/sign-in', { replace: true })
  })
  useEffect(() => history.replaceState(history.state, '', location.pathname), [])
  return (
    <Frame title="Choose a new password" intro="This signs you out on every other device.">
      <form onSubmit={form.submit} className="space-y-4">
        <Field label="New password" hint={`At least ${PASSWORD_MIN} characters.`}><Input required autoFocus type="password" autoComplete="new-password" value={v.password} onChange={(e) => set({ ...v, password: e.target.value })} /></Field>
        <Field label="Repeat password"><Input required type="password" autoComplete="new-password" value={v.again} onChange={(e) => set({ ...v, again: e.target.value })} /></Field>
        <Problem text={form.error} />
        <Button type="submit" busy={form.busy} className="w-full">Save password</Button>
      </form>
    </Frame>
  )
}

/** Where the link in the confirmation email lands. */
export function Verified() {
  const me = useMe()
  const navigate = useNavigate()
  const failed = new URLSearchParams(useLocation().search).has('error')
  if (failed) {
    return <Frame title="This link no longer works" intro="It may have expired or been used already. Sign in and we will send you a new one."><Link to="/sign-in"><Button>Sign in</Button></Link></Frame>
  }
  if (me.isPending) return <Splash />
  if (!me.data) return <Navigate to="/sign-in" replace />
  const s = me.data.session
  if (!s || (s.member.role === 'admin' && !s.family.onboarded)) return <Navigate to="/" replace />
  return (
    <Frame title={`Welcome to Kinora, ${first(s.member.name)}.`} intro={`You’re now part of the ${s.family.name} family.`}>
      <div className="mb-7 flex items-center gap-4"><Picture imageId={s.family.imageId} name={s.family.name} size={72} square /><p className="text-soft">{s.members.filter((m) => m.state === 'active').length} people are here.</p></div>
      <Button className="w-full" onClick={() => navigate('/', { replace: true })}>Go to your family</Button>
    </Frame>
  )
}

export async function signOut() {
  await disablePush().catch(() => undefined)
  await api('POST', '/auth/sign-out', {})
  queryClient.clear()
  location.assign('/')
}

export function NoFamily({ name }: { name: string }) {
  const [mode, setMode] = useState<'join' | 'create'>('join')
  const [found, setFound] = useState<{ code: string; invite: Invite } | null>(null)
  const [familyName, setFamilyName] = useState('')
  const done = () => queryClient.invalidateQueries({ queryKey: ['me'] })
  const join = useSubmit(async () => { await api('POST', '/invitations/accept', { code: found!.code }); await done() })
  const create = useSubmit(async () => { await api('POST', '/families', { familyName, timezone: zone, currency: guessCurrency() }); await done() })
  return (
    <Frame title={`Hello, ${first(name)}`} intro="Your account is ready, but it is not part of a family yet.">
      {mode === 'create' ? (
        <form onSubmit={create.submit} className="space-y-4">
          <Field label="Family name"><Input required autoFocus maxLength={60} value={familyName} onChange={(e) => setFamilyName(e.target.value)} /></Field>
          <Problem text={create.error} />
          <Button type="submit" busy={create.busy} className="w-full">Create family</Button>
        </form>
      ) : found ? (
        <>
          <InviteCard invite={found.invite} />
          <Problem text={join.error} />
          <Button className="mt-3 w-full" busy={join.busy} onClick={() => join.submit()}>Join the {found.invite.familyName} family</Button>
        </>
      ) : <CodeStep onFound={(code, invite) => setFound({ code, invite })} />}
      <p className="mt-6 flex justify-between text-sm">
        <button type="button" className={quiet} onClick={() => { setMode(mode === 'join' ? 'create' : 'join'); setFound(null) }}>{mode === 'join' ? 'Create a new family instead' : 'I have an invitation code'}</button>
        <button type="button" className={quiet} onClick={() => signOut().catch((e) => toast(e.message, 'error'))}>Sign out</button>
      </p>
    </Frame>
  )
}

export const Splash = () => <div role="status" className="grid min-h-dvh place-items-center"><div className="animate-pulse"><Mark size={56} /></div><span className="sr-only">Loading Kinora</span></div>
