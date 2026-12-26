import { Download, Laptop } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { PASSWORD_MIN } from '@shared/constants'
import type { NotificationPrefs, NotificationType, SharedField } from '@shared/types'
import { Button, Field, ImagePicker, Input, Load, Page, Section, Segmented, Select, Switch, Tabs, Textarea, confirm, toast } from '@/components/ui'
import { api } from '@/lib/api'
import { type PushState, type Theme, applyTheme, disablePush, enablePush, pushState, savedTheme, useInstall } from '@/lib/device'
import { ago } from '@/lib/format'
import { queryClient, useAction, useData, useSession } from '@/lib/session'
import { signOut } from './auth'

const TABS = [{ to: '/settings', label: 'Profile', end: true }, { to: '/settings/preferences', label: 'Preferences' }, { to: '/settings/notifications', label: 'Notifications' }, { to: '/settings/security', label: 'Security' }]
const SHARED: Record<SharedField, string> = { birthday: 'Birthday', occupation: 'University or occupation', location: 'Location', phone: 'Phone', email: 'Email', status: 'Status' }

function Profile() {
  const { member: m, hidden: saved } = useSession()
  const [v, set] = useState({ name: m.name, birthday: m.birthday ?? '', occupation: m.occupation ?? '', location: m.location ?? '', phone: m.phone ?? '', about: m.about ?? '', livesAway: m.livesAway, imageId: m.imageId })
  const [hidden, setHidden] = useState(saved)
  const [uploading, setUploading] = useState(false)
  const on = (k: 'name' | 'birthday' | 'occupation' | 'location' | 'phone' | 'about') => (e: { target: { value: string } }) => set({ ...v, [k]: e.target.value })
  const save = useAction(() => api('PATCH', '/profile', { ...v, birthday: v.birthday || null, hidden }), ['me'], { done: 'Profile saved' })
  return (
    <form className="space-y-5" noValidate onSubmit={(e) => { e.preventDefault(); save.mutate(undefined) }}>
      <Section title="About you">
        <div className="space-y-5">
          <ImagePicker kind="avatar" name={v.name} value={v.imageId} onChange={(imageId) => set({ ...v, imageId })} busy={uploading} setBusy={setUploading} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Full name"><Input required maxLength={80} autoComplete="name" value={v.name} onChange={on('name')} /></Field>
            <Field label="Birthday" optional><Input type="date" autoComplete="bday" value={v.birthday} onChange={on('birthday')} /></Field>
            <Field label="University or occupation" optional><Input maxLength={120} value={v.occupation} onChange={on('occupation')} /></Field>
            <Field label="Location" optional><Input maxLength={120} value={v.location} onChange={on('location')} /></Field>
            <Field label="Phone" optional><Input type="tel" autoComplete="tel" maxLength={40} value={v.phone} onChange={on('phone')} /></Field>
          </div>
          <Switch label="I live away from home" hint="Shown on the Coming Home page." checked={v.livesAway} onChange={(livesAway) => set({ ...v, livesAway })} />
          <Field label="About" optional><Textarea maxLength={500} value={v.about} onChange={on('about')} /></Field>
        </div>
      </Section>
      <Section title="What your family can see">
        <p className="mb-2 text-soft">Anything switched off is visible only to you. Administrators cannot see it either.</p>
        <div className="divide-y divide-line">{(Object.keys(SHARED) as SharedField[]).map((k) => <Switch key={k} label={SHARED[k]} checked={!hidden.includes(k)} onChange={(show) => setHidden(show ? hidden.filter((x) => x !== k) : [...hidden, k])} />)}</div>
      </Section>
      <Button type="submit" busy={save.isPending} disabled={!v.name.trim() || uploading}>Save profile</Button>
    </form>
  )
}

function Preferences() {
  const { prefs } = useSession()
  const [theme, setTheme] = useState<Theme>(savedTheme)
  const save = useAction((weekStart: number) => api('PUT', '/preferences', { ...prefs, weekStart }), ['me'], { done: 'Saved' })
  const install = useInstall()
  return (
    <div className="space-y-5">
      <Section title="Appearance"><div className="max-w-sm"><Segmented label="Appearance" value={theme} onChange={(t) => { setTheme(t); applyTheme(t) }} options={[{ value: 'system', label: 'Automatic' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} /></div><p className="mt-2 text-sm text-soft">Applies to this device.</p></Section>
      <Section title="Calendar"><div className="max-w-sm"><Field label="Week starts on"><Select value={prefs.weekStart} disabled={save.isPending} onChange={(e) => save.mutate(Number(e.target.value))}><option value={1}>Monday</option><option value={0}>Sunday</option><option value={6}>Saturday</option></Select></Field></div></Section>
      <Section title="Install Kinora">
        {install.installed ? <p className="text-soft">Kinora is installed on this device.</p> : install.prompt ? <><p className="mb-4 text-soft">Open Kinora from your home screen or desktop, in its own window.</p><Button icon={Download} variant="secondary" onClick={install.prompt}>Install</Button></>
          : install.ios ? <p className="text-soft">In Safari, tap Share, then “Add to Home Screen”.</p> : <p className="text-soft">If your browser supports it, look for “Install” or “Add to Home screen” in its menu.</p>}
      </Section>
    </div>
  )
}

const TYPES: Record<NotificationType, string> = { message: 'New messages', event: 'Events and reminders', task: 'Tasks', announcement: 'Announcements and memories', birthday: 'Birthdays', travel: 'Trips', visit: 'Someone coming home', finance: 'Shared expenses' }
function Notifications() {
  const { prefs, pushKey } = useSession()
  const [state, setState] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { void pushState().then(setState) }, [])
  const save = useAction((notifications: NotificationPrefs) => api('PUT', '/preferences', { ...prefs, notifications }), ['me'])
  const shown = save.isPending ? save.variables : prefs.notifications
  return (
    <div className="space-y-5">
      <Section title="On this device">
        {!pushKey ? <p className="text-soft">Push notifications are not set up on this Kinora server. You still get everything inside the app.</p>
          : state === 'unsupported' ? <p className="text-soft">This browser does not support push notifications. You still get everything inside the app.</p>
          : state === 'needs-install' ? <p className="text-soft">On iPhone and iPad, first add Kinora to your Home Screen from Safari’s Share menu. Then open it from there and return to this page.</p>
          : state === 'blocked' ? <p className="text-soft">Notifications from Kinora are blocked. Allow them in your browser or device settings, then return here.</p>
          : <Switch label="Push notifications" hint="Get notified when Kinora is closed." checked={state === 'on'} disabled={busy || state === null} onChange={async (on) => {
            setBusy(true)
            try {
              if (on) setState(await enablePush(pushKey))
              else { await disablePush(); setState('off') }
            } catch (e) {
              toast((e as Error).message || 'Notifications could not be switched on.', 'error')
            }
            setBusy(false)
          }} />}
      </Section>
      <Section title="What to tell you about">
        <table className="w-full"><thead><tr className="text-sm text-soft"><th scope="col" className="pb-1 text-left font-normal">Topic</th><th scope="col" className="w-20 pb-1 font-normal">In the app</th><th scope="col" className="w-20 pb-1 font-normal">Push</th></tr></thead>
          <tbody>{(Object.keys(TYPES) as NotificationType[]).map((t) => <tr key={t} className="border-t border-line"><th scope="row" className="text-left font-normal">{TYPES[t]}</th>{(['app', 'push'] as const).map((k) => <td key={k}><span className="flex justify-center"><Switch hideLabel label={`${TYPES[t]}: ${k === 'app' ? 'in the app' : 'push'}`} disabled={save.isPending || (k === 'push' && !shown[t].app)} checked={shown[t][k] && (k === 'app' || shown[t].app)} onChange={(on) => save.mutate({ ...prefs.notifications, [t]: { ...prefs.notifications[t], [k]: on } })} /></span></td>)}</tr>)}</tbody></table>
      </Section>
    </div>
  )
}

type Device = { id: string; userAgent?: string | null; updatedAt: string; token: string }
const device = (ua?: string | null) => {
  if (!ua) return 'Unknown device'
  const os = /iPhone|iPad/.test(ua) ? 'iPhone or iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Unknown device'
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : ''
  return browser ? `${browser} on ${os}` : os
}
function Security() {
  const { family, email } = useSession()
  const [v, set] = useState({ current: '', next: '', again: '' })
  const sessions = useData<Device[]>(['devices'], '/auth/list-sessions')
  const wrong = v.next && v.next.length < PASSWORD_MIN ? `Use at least ${PASSWORD_MIN} characters.` : null
  const mismatch = v.again && v.again !== v.next ? 'The two passwords do not match.' : null
  const change = useAction(() => api('POST', '/auth/change-password', { currentPassword: v.current, newPassword: v.next, revokeOtherSessions: true }), [], { done: 'Password changed. Other devices were signed out.', onDone: () => { set({ current: '', next: '', again: '' }); void queryClient.invalidateQueries({ queryKey: ['devices'] }) } })
  const revoke = useAction(() => api('POST', '/auth/revoke-other-sessions', {}), [], { done: 'Other devices were signed out', onDone: () => void queryClient.invalidateQueries({ queryKey: ['devices'] }) })
  const leave = useAction(() => api('POST', '/leave'), [], { onDone: () => void queryClient.resetQueries() })
  return (
    <div className="space-y-5">
      <Section title="Change password">
        <form className="max-w-sm space-y-4" onSubmit={(e) => { e.preventDefault(); change.mutate(undefined) }}>
          <input type="email" autoComplete="username" value={email} readOnly hidden />
          <Field label="Current password"><Input type="password" autoComplete="current-password" value={v.current} onChange={(e) => set({ ...v, current: e.target.value })} /></Field>
          <Field label="New password" error={wrong} hint={`At least ${PASSWORD_MIN} characters.`}><Input type="password" autoComplete="new-password" value={v.next} onChange={(e) => set({ ...v, next: e.target.value })} /></Field>
          <Field label="Repeat new password" error={mismatch}><Input type="password" autoComplete="new-password" value={v.again} onChange={(e) => set({ ...v, again: e.target.value })} /></Field>
          <Button type="submit" variant="secondary" busy={change.isPending} disabled={!v.current || !v.next || !v.again || !!wrong || !!mismatch}>Change password</Button>
        </form>
      </Section>
      <Section title="Signed-in devices" action={(sessions.data?.length ?? 0) > 1 && <Button small variant="secondary" busy={revoke.isPending} onClick={() => revoke.mutate(undefined)}>Sign out others</Button>}>
        <Load query={sessions}>{(all) => <ul className="space-y-3">{all.map((s) => <li key={s.id} className="flex items-center gap-3"><Laptop size={20} className="text-muted" /><span className="flex-1">{device(s.userAgent)}</span><span className="text-sm text-soft">{ago(Date.parse(s.updatedAt))}</span></li>)}</ul>}</Load>
      </Section>
      <Section title="Account">
        <p className="mb-4 text-soft">Signed in as {email}.</p>
        <div className="flex flex-wrap gap-2"><Button variant="secondary" onClick={() => signOut().catch((e) => toast(e.message, 'error'))}>Sign out</Button>
          <Button variant="danger" busy={leave.isPending} onClick={async () => { if (await confirm({ title: `Leave the ${family.name} family?`, text: 'You lose access to everything in it straight away. What you shared stays with the family. You need a new invitation to return.', action: 'Leave family', danger: true })) leave.mutate(undefined) }}>Leave family</Button></div>
      </Section>
    </div>
  )
}

export function SettingsPage() {
  const { tab } = useParams()
  return <Page title="Settings"><Tabs items={TABS} /><div className="max-w-2xl">{tab === 'preferences' ? <Preferences /> : tab === 'notifications' ? <Notifications /> : tab === 'security' ? <Security /> : <Profile />}</div></Page>
}
