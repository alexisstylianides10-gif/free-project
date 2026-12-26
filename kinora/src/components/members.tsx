import { Check, Copy, Share2, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { INVITE_DAYS } from '@shared/constants'
import { ROLES, ROLE_LABELS, type Role } from '@shared/permissions'
import type { NewInvitation } from '@shared/types'
import { api } from '@/lib/api'
import { day, first } from '@/lib/format'
import { useAction, useSession } from '@/lib/session'
import { zoned } from '@shared/dates'
import { zone } from '@/lib/format'
import { Button, Dialog, Field, FormFooter, ImagePicker, Input, Select, Switch, toast } from './ui'

export const ROLE_HELP: Record<Role, string> = {
  admin: 'Runs the family: members, permissions and settings. Cannot see private messages or restricted items.',
  adult: 'Plans events, trips, tasks and shared expenses.',
  member: 'Sees shared information, adds events and memories, and completes assigned tasks.',
}

export function CodeDialog({ invitation, name, onClose }: { invitation: NewInvitation; name: string; onClose: () => void }) {
  const { family } = useSession()
  const [copied, setCopied] = useState(false)
  const text = `Join the ${family.name} family on Kinora. Your personal code is ${invitation.code}`
  return (
    <Dialog title={`Invitation for ${first(name)}`} onClose={onClose} footer={<Button onClick={onClose}>Done</Button>}>
      <p className="text-soft">{invitation.emailed ? 'We emailed this code. You can also share it yourself.' : `Send this code to ${first(name)}.`} It works once and expires on {day(zoned(invitation.expiresAt, zone).date, { day: 'numeric', month: 'long' })}.</p>
      <p className="rounded-2xl bg-sunken py-6 text-center text-xl font-semibold tracking-[0.1em] select-all sm:text-2xl">{invitation.code}</p>
      <div className="flex flex-wrap gap-2">
        <Button className="flex-1" variant="secondary" icon={copied ? Check : Copy} onClick={async () => {
          try {
            await navigator.clipboard.writeText(invitation.code)
            setCopied(true)
            setTimeout(() => setCopied(false), 2000)
          } catch {
            toast('Copying is blocked by this browser. Select the code instead.', 'error')
          }
        }}>{copied ? 'Copied' : 'Copy code'}</Button>
        <Button className="flex-1" icon={Share2} onClick={async () => {
          try {
            if (navigator.share) await navigator.share({ title: 'Kinora invitation', text, url: invitation.link })
            else {
              await navigator.clipboard.writeText(`${text}\n${invitation.link}`)
              toast('Invitation message copied')
            }
          } catch {
            // The person closed the share sheet.
          }
        }}>Share invitation</Button>
      </div>
      <p className="text-sm text-soft">For safety the code is not stored, so it is only shown now. If it gets lost, create a new one.</p>
    </Dialog>
  )
}

export function AddMemberDialog({ onClose, onAdded }: { onClose: () => void; onAdded: (invitation: NewInvitation, name: string) => void }) {
  const [v, set] = useState({ name: '', role: 'adult' as Role, email: '', imageId: null as string | null, send: true })
  const [uploading, setUploading] = useState(false)
  const add = useAction(() => api<NewInvitation>('POST', '/admin/members', { ...v, email: v.email.trim() || null, send: v.send && !!v.email.trim() }), ['me', 'admin'], { onDone: (r) => onAdded(r, v.name) })
  return (
    <Dialog title="Add a family member" onClose={onClose} onSubmit={() => add.mutate(undefined)} footer={<FormFooter busy={add.isPending} disabled={!v.name.trim() || uploading} onClose={onClose} label="Add and create code" />}>
      <ImagePicker kind="avatar" name={v.name || '?'} value={v.imageId} onChange={(imageId) => set({ ...v, imageId })} busy={uploading} setBusy={setUploading} />
      <Field label="Full name"><Input autoFocus maxLength={80} value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} /></Field>
      <Field label="Role" hint={ROLE_HELP[v.role]}><Select value={v.role} onChange={(e) => set({ ...v, role: e.target.value as Role })}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</Select></Field>
      <Field label="Email" optional><Input type="email" value={v.email} onChange={(e) => set({ ...v, email: e.target.value })} /></Field>
      {v.email.trim() && <Switch label="Email the invitation" checked={v.send} onChange={(send) => set({ ...v, send })} />}
      <p className="text-sm text-soft">They can be included in plans straight away. Their code works for {INVITE_DAYS} days.</p>
    </Dialog>
  )
}

/** Button plus the two dialogs it leads through. */
export function AddMember({ small, variant }: { small?: boolean; variant?: 'secondary' }) {
  const [open, setOpen] = useState(false)
  const [added, setAdded] = useState<{ invitation: NewInvitation; name: string } | null>(null)
  return (
    <>
      <Button icon={UserPlus} small={small} variant={variant} onClick={() => setOpen(true)}>Add member</Button>
      {open && <AddMemberDialog onClose={() => setOpen(false)} onAdded={(invitation, name) => { setOpen(false); setAdded({ invitation, name }) }} />}
      {added && <CodeDialog {...added} onClose={() => setAdded(null)} />}
    </>
  )
}
