import { ArrowRight, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router'
import { CURRENCIES } from '@shared/constants'
import { GRANTABLE, PERMISSIONS, ROLES, ROLE_LABELS, ROLE_PERMISSIONS, type Permission, type PermissionOverrides, type Role } from '@shared/permissions'
import type { AdminOverview, Invitation, NewInvitation } from '@shared/types'
import { Wordmark } from '@/components/logo'
import { AddMember, CodeDialog, ROLE_HELP } from '@/components/members'
import { Avatar, Button, Dialog, Field, FormFooter, ImagePicker, Input, Load, Page, Section, Select, Switch, Tabs, Tag, confirm } from '@/components/ui'
import { api } from '@/lib/api'
import { ago, day, first, zone } from '@/lib/format'
import { useAction, useData, useSession } from '@/lib/session'
import { zoned } from '@shared/dates'

const TABS = [{ to: '/admin', label: 'Members', end: true }, { to: '/admin/family', label: 'Family settings' }, { to: '/admin/log', label: 'Activity log' }]
type Row = AdminOverview['members'][number]
const date = (ms: number) => day(zoned(ms, zone).date, { day: 'numeric', month: 'short', year: 'numeric' })

function InviteTag({ invitation: i }: { invitation: Invitation | null }) {
  if (!i) return <Tag>No code</Tag>
  if (i.status === 'pending') return <Tag tone="accent">Invited</Tag>
  if (i.status === 'registered') return <Tag tone="warn">Confirming email</Tag>
  return <Tag tone="danger">{i.status === 'expired' ? 'Code expired' : 'Code revoked'}</Tag>
}

function ManageMember({ row: m, onClose, onCode }: { row: Row; onClose: () => void; onCode: (i: NewInvitation) => void }) {
  const { member } = useSession()
  const [role, setRole] = useState<Role>(m.role)
  const [overrides, setOverrides] = useState<PermissionOverrides>(m.overrides)
  const me = m.id === member.id
  const save = useAction(() => api('PATCH', `/admin/members/${m.id}`, { role, permissions: overrides }), ['me', 'admin'], { done: 'Permissions saved', onDone: onClose })
  const invite = useAction((send: boolean) => api<NewInvitation>('POST', `/admin/members/${m.id}/invite`, { send }), ['admin'], { onDone: onCode })
  const revoke = useAction(() => api('POST', `/admin/members/${m.id}/revoke`, {}), ['admin'], { done: 'Code revoked', onDone: onClose })
  const remove = useAction(() => api('DELETE', `/admin/members/${m.id}`), ['me', 'admin'], { done: `${first(m.name)} was removed`, onDone: onClose })
  const has = (p: Permission) => overrides[p] ?? ROLE_PERMISSIONS[role].includes(p)
  const toggle = (p: Permission, on: boolean) => {
    const { [p]: _, ...rest } = overrides
    setOverrides(on === ROLE_PERMISSIONS[role].includes(p) ? rest : { ...rest, [p]: on })
  }
  const groups = [...new Set(GRANTABLE.map((p) => PERMISSIONS[p].group))]
  const live = m.invitation && ['pending', 'registered'].includes(m.invitation.status)
  return (
    <Dialog wide title={m.name} onClose={onClose} onSubmit={() => save.mutate(undefined)} footer={<>
      {!me && <Button variant="danger" className="mr-auto" busy={remove.isPending} onClick={async () => { if (await confirm({ title: `Remove ${m.name}?`, text: m.state === 'active' ? 'They lose access straight away. What they shared stays with the family.' : 'Their invitation stops working.', action: 'Remove', danger: true })) remove.mutate(undefined) }}>Remove from family</Button>}
      <FormFooter busy={save.isPending} onClose={onClose} />
    </>}>
      {m.state === 'invited' && (
        <div className="rounded-2xl bg-sunken p-4">
          <div className="flex items-center justify-between"><p className="font-medium">Invitation</p><InviteTag invitation={m.invitation} /></div>
          <p className="mt-1 text-sm text-soft">{m.invitation?.status === 'pending' ? `The current code works until ${date(m.invitation.expiresAt)}. ` : ''}Codes are not stored, so sending again creates a new one and cancels the old one.</p>
          <div className="mt-3 flex flex-wrap gap-2"><Button small busy={invite.isPending} onClick={() => invite.mutate(false)}>New code</Button>{m.email && <Button small variant="secondary" disabled={invite.isPending} onClick={() => invite.mutate(true)}>Email a new code</Button>}{live && <Button small variant="ghost" busy={revoke.isPending} onClick={() => revoke.mutate(undefined)}>Revoke</Button>}</div>
        </div>
      )}
      <Field label="Role" hint={ROLE_HELP[role]}><Select value={role} onChange={(e) => { setRole(e.target.value as Role); setOverrides({}) }}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</Select></Field>
      {role === 'admin' ? <p className="text-soft">Administrators have every permission. Private messages, hidden profile details and restricted items stay private from them too.</p> : (
        <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">{groups.map((g) => <fieldset key={g}><legend className="mb-1 text-sm font-semibold">{g}</legend>{GRANTABLE.filter((p) => PERMISSIONS[p].group === g).map((p) => <Switch key={p} label={PERMISSIONS[p].label} checked={has(p)} onChange={(on) => toggle(p, on)} />)}</fieldset>)}</div>
      )}
    </Dialog>
  )
}

function MembersTab() {
  const { member } = useSession()
  const query = useData<AdminOverview>(['admin'], '/admin')
  const [open, setOpen] = useState<string | null>(null)
  const [code, setCode] = useState<{ invitation: NewInvitation; name: string } | null>(null)
  return (
    <Load query={query}>{(d) => {
      const all = d.members.filter((m) => m.state !== 'removed')
      const active = all.filter((m) => m.state === 'active')
      const pending = all.filter((m) => m.invitation && ['pending', 'registered'].includes(m.invitation.status))
      const recent = active.filter((m) => m.lastSeenAt && Date.now() - m.lastSeenAt < 7 * 86_400_000)
      const row = all.find((m) => m.id === open)
      return <>
        <dl className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">{([['Family members', all.length], ['Registered', active.length], ['Pending invitations', pending.length], ['Active this week', recent.length]] as const).map(([l, n]) => <div key={l} className="card p-4"><dt className="text-sm text-soft">{l}</dt><dd className="mt-1 text-2xl font-semibold">{n}</dd></div>)}</dl>
        <ul className="card divide-y divide-line">{all.map((m) => (
          <li key={m.id}><button type="button" onClick={() => setOpen(m.id)} className="flex w-full items-center gap-4 px-5 py-3.5 text-left first:rounded-t-2xl hover:bg-sunken">
            <Avatar member={m} size={42} />
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{m.name}{m.id === member.id && ' (you)'}</span><span className="block truncate text-sm text-soft">{ROLE_LABELS[m.role]}{m.state === 'active' && m.joinedAt ? `, joined ${date(m.joinedAt)}` : ''}</span></span>
            {m.state === 'invited' ? <InviteTag invitation={m.invitation} /> : <span className="hidden text-sm text-soft sm:block">{m.lastSeenAt ? `Seen ${ago(m.lastSeenAt)}` : ''}</span>}
          </button></li>
        ))}</ul>
        {row && <ManageMember row={row} onClose={() => setOpen(null)} onCode={(invitation) => { setOpen(null); setCode({ invitation, name: row.name }) }} />}
        {code && <CodeDialog {...code} onClose={() => setCode(null)} />}
      </>
    }}</Load>
  )
}

const zones = Intl.supportedValuesOf('timeZone')
function FamilyForm({ onSaved, label = 'Save' }: { onSaved?: () => void; label?: string }) {
  const { family } = useSession()
  const [v, set] = useState({ name: family.name, timezone: family.timezone, currency: family.currency, imageId: family.imageId })
  const [uploading, setUploading] = useState(false)
  const save = useAction(() => api('PATCH', '/admin/family', v), ['me'], { done: onSaved ? undefined : 'Family settings saved', onDone: onSaved })
  return (
    <form className="space-y-5" noValidate onSubmit={(e) => { e.preventDefault(); save.mutate(undefined) }}>
      <ImagePicker kind="family" name={v.name} value={v.imageId} onChange={(imageId) => set({ ...v, imageId })} busy={uploading} setBusy={setUploading} />
      <Field label="Family name"><Input maxLength={60} value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} /></Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Home time zone" hint="Used for birthdays and daily reminders."><Select value={v.timezone} onChange={(e) => set({ ...v, timezone: e.target.value })}>{(zones.includes(v.timezone) ? zones : [v.timezone, ...zones]).map((z) => <option key={z} value={z}>{z.replaceAll('_', ' ')}</option>)}</Select></Field>
        <Field label="Currency" hint="Existing amounts are not converted."><Select value={v.currency} onChange={(e) => set({ ...v, currency: e.target.value })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
      </div>
      <Button type="submit" busy={save.isPending} disabled={!v.name.trim() || uploading}>{label}</Button>
    </form>
  )
}

const ACTIONS: Record<string, string> = {
  'family.created': 'created the family', 'family.updated': 'changed the family settings', 'member.added': 'added', 'member.role': 'changed a role', 'member.permissions': 'changed permissions for',
  'member.removed': 'removed', 'member.left': 'left the family', 'invitation.created': 'created an invitation for', 'invitation.emailed': 'emailed an invitation to', 'invitation.revoked': 'revoked the invitation of',
  'invitation.registered': 'registered with the invitation for', 'invitation.accepted': 'accepted the invitation for',
}
function Log() {
  const { person } = useSession()
  const query = useData<AdminOverview>(['admin'], '/admin')
  return <Section title="Last 100 changes"><p className="mb-4 text-soft">Records changes to members, roles, invitations and settings. It never includes private content.</p><Load query={query}>{(d) => <ol className="space-y-3.5">{d.audit.map((a) => <li key={a.id} className="flex gap-3"><ShieldCheck size={18} className="mt-0.5 shrink-0 text-muted" /><span>{a.actorId && <span className="font-medium">{person(a.actorId).name} </span>}{ACTIONS[a.action] ?? a.action}{a.detail && ` ${a.detail}`}<span className="block text-sm text-soft">{ago(a.createdAt)}</span></span></li>)}</ol>}</Load></Section>
}

export function Admin() {
  const { tab } = useParams()
  const { can } = useSession()
  if (!can('family.admin')) return <Page title="Administration"><p className="text-soft">Only administrators can open this page.</p></Page>
  return <Page title="Administration" actions={!tab && <AddMember />}><Tabs items={TABS} />{tab === 'family' ? <Section title="Family settings"><FamilyForm /></Section> : tab === 'log' ? <Log /> : <MembersTab />}</Page>
}

/** Shown once to the person who created the family. */
export function Welcome() {
  const { family, member, people } = useSession()
  const [step, setStep] = useState(0)
  const finish = useAction(() => api('POST', '/admin/onboarded', {}), ['me'])
  const others = people.filter((m) => m.id !== member.id)
  return (
    <main className="mx-auto min-h-dvh max-w-xl px-5 pt-8 pb-16">
      <Wordmark size={34} />
      <p className="mt-12 text-sm text-soft">Step {step + 1} of 2</p>
      {step === 0 ? <>
        <h1 className="mt-1 mb-7 text-[28px] leading-tight font-semibold tracking-tight">Welcome to Kinora, {first(member.name)}. Make it yours.</h1>
        <div className="card p-6"><FamilyForm label="Continue" onSaved={() => setStep(1)} /></div>
      </> : <>
        <h1 className="mt-1 text-[28px] leading-tight font-semibold tracking-tight">Who is in the {family.name} family?</h1>
        <p className="mt-2 mb-7 text-soft">Add everyone now or later. Each person gets their own code to create an account.</p>
        <div className="card p-6">
          {others.length > 0 && <ul className="mb-5 space-y-3">{others.map((m) => <li key={m.id} className="flex items-center gap-3"><Avatar member={m} size={40} /><span className="flex-1 font-medium">{m.name}</span><span className="text-sm text-soft">{ROLE_LABELS[m.role]}</span></li>)}</ul>}
          <AddMember variant="secondary" />
        </div>
        <Button className="mt-6 w-full" busy={finish.isPending} onClick={() => finish.mutate(undefined)}>{others.length ? 'Open Kinora' : 'Skip for now'}<ArrowRight size={18} /></Button>
      </>}
    </main>
  )
}
