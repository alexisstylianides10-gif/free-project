import { Bell, CalendarDays, Clock, EyeOff, Lock, MapPin, Repeat as RepeatIcon, Users } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { EVENT_CATEGORIES } from '@shared/constants'
import { addDays, zoned, zonedToUtc } from '@shared/dates'
import type { CalendarEvent } from '@shared/types'
import { api } from '@/lib/api'
import { clock, dayRange, first, zone } from '@/lib/format'
import { useAction, useSession } from '@/lib/session'
import { Avatar, Button, Dialog, Field, FormFooter, Input, MemberPicker, Segmented, Select, Switch, Tag, Textarea, confirm } from './ui'

export const REMINDERS: [number, string][] = [[0, 'At the start'], [10, '10 minutes before'], [30, '30 minutes before'], [60, '1 hour before'], [180, '3 hours before'], [1440, '1 day before'], [2880, '2 days before'], [10080, '1 week before']]
export const REPEATS = { none: 'Does not repeat', daily: 'Every day', weekly: 'Every week', monthly: 'Every month', yearly: 'Every year' } as const
const UNITS = { daily: 'days', weekly: 'weeks', monthly: 'months', yearly: 'years', none: '' }

export function when(e: Pick<CalendarEvent, 'allDay' | 'startAt' | 'endAt' | 'startDate' | 'endDate'>) {
  if (e.allDay) return dayRange(e.startDate!, e.endDate!)
  const from = zoned(e.startAt!, zone).date
  const to = zoned(e.endAt!, zone).date
  return from === to ? `${dayRange(from, null)}, ${clock(e.startAt!)}–${clock(e.endAt!)}` : `${dayRange(from, null)}, ${clock(e.startAt!)} – ${dayRange(to, null)}, ${clock(e.endAt!)}`
}

export function EventForm({ event, date, time, onClose }: { event?: CalendarEvent; date: string; time?: string; onClose: () => void }) {
  const { people, member } = useSession()
  const [v, set] = useState(() => {
    const s = event?.series
    const start = s?.startAt ? zoned(s.startAt, zone) : { date: s?.startDate ?? date, time: time ?? '18:00' }
    const end = s?.endAt ? zoned(s.endAt, zone) : { date: s?.endDate ?? date, time: `${String(Math.min(23, Number(start.time.slice(0, 2)) + 1)).padStart(2, '0')}:${start.time.slice(0, 2) === '23' ? '59' : start.time.slice(3)}` }
    return {
      title: event?.title ?? '', allDay: event?.allDay ?? false, startDate: start.date, startTime: start.time, endDate: end.date, endTime: end.time,
      location: event?.location ?? '', description: event?.description ?? '', category: event?.category ?? 'family', visibility: event?.visibility ?? 'family' as CalendarEvent['visibility'],
      repeat: event?.repeat ?? 'none' as CalendarEvent['repeat'], repeatInterval: event?.repeatInterval ?? 1, repeatUntil: event?.repeatUntil ?? '',
      attendees: event?.attendees.map((a) => a.memberId) ?? [], reminders: event?.reminders ?? [60],
    }
  })
  const patch = (p: Partial<typeof v>) => set({ ...v, ...p })
  const save = useAction(() => {
    const { startTime, endTime, ...rest } = v
    // Times are entered in this device's zone. The event keeps that zone so repeats follow its clock changes.
    const body = {
      ...rest, timezone: zone, repeatUntil: v.repeat !== 'none' && v.repeatUntil ? v.repeatUntil : null,
      startAt: v.allDay ? null : zonedToUtc(v.startDate, startTime, zone), endAt: v.allDay ? null : zonedToUtc(v.endDate, endTime, zone),
      startDate: v.allDay ? v.startDate : null, endDate: v.allDay ? v.endDate : null,
    }
    return event ? api('PUT', `/events/${event.id}`, body) : api('POST', '/events', body)
  }, ['events'], { done: event ? 'Event saved' : 'Event created', onDone: onClose })
  const ready = v.title.trim() && v.startDate && v.endDate && (v.allDay || (v.startTime && v.endTime))
  const mine = !event || event.createdBy === member.id
  return (
    <Dialog wide title={event ? (event.repeat === 'none' ? 'Edit event' : 'Edit every occurrence') : 'New event'} onClose={onClose} onSubmit={() => save.mutate(undefined)}
      footer={<FormFooter busy={save.isPending} disabled={!ready} onClose={onClose} label={event ? 'Save' : 'Create event'} />}>
      <Field label="Title"><Input autoFocus maxLength={150} value={v.title} onChange={(e) => patch({ title: e.target.value })} /></Field>
      <Switch label="All day" checked={v.allDay} onChange={(allDay) => patch({ allDay })} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Starts"><div className="flex gap-2">
          <Input type="date" aria-label="Start date" value={v.startDate} onChange={(e) => patch({ startDate: e.target.value, endDate: e.target.value > v.endDate ? e.target.value : v.endDate })} />
          {!v.allDay && <Input type="time" aria-label="Start time" id={undefined} className="max-w-32" value={v.startTime} onChange={(e) => patch({ startTime: e.target.value })} />}
        </div></Field>
        <Field label="Ends"><div className="flex gap-2">
          <Input type="date" aria-label="End date" min={v.startDate} value={v.endDate} onChange={(e) => patch({ endDate: e.target.value })} />
          {!v.allDay && <Input type="time" aria-label="End time" id={undefined} className="max-w-32" value={v.endTime} onChange={(e) => patch({ endTime: e.target.value })} />}
        </div></Field>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Category"><Select value={v.category} onChange={(e) => patch({ category: e.target.value })}>{Object.entries(EVENT_CATEGORIES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Repeats"><Select value={v.repeat} onChange={(e) => patch({ repeat: e.target.value as typeof v.repeat })}>{Object.entries(REPEATS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        {v.repeat !== 'none' && <>
          <Field label={`Every how many ${UNITS[v.repeat]}?`}><Input type="number" min={1} max={30} value={v.repeatInterval} onChange={(e) => patch({ repeatInterval: Math.max(1, Math.min(30, Number(e.target.value) || 1)) })} /></Field>
          <Field label="Until" optional><Input type="date" min={v.startDate} value={v.repeatUntil} onChange={(e) => patch({ repeatUntil: e.target.value })} /></Field>
        </>}
      </div>
      <Field label="Location" optional><Input maxLength={200} value={v.location} onChange={(e) => patch({ location: e.target.value })} /></Field>
      <div className="space-y-2"><p className="text-sm font-medium">Who is taking part?</p><MemberPicker label="Participants" people={people} value={v.attendees} onChange={(attendees) => patch({ attendees })} /></div>
      {mine && (
        <div className="space-y-2">
          <p className="text-sm font-medium">Who can see it?</p>
          <Segmented label="Who can see it" value={v.visibility} onChange={(visibility) => patch({ visibility })} options={[{ value: 'family', label: 'Family' }, { value: 'busy', label: 'Only “Busy”' }, { value: 'private', label: 'Private' }]} />
          <p className="text-sm text-soft">{{ family: 'Everyone in the family sees the details.', busy: 'Others see that you are busy, but not why. Participants see everything.', private: 'Only you and the participants know it exists.' }[v.visibility]}</p>
        </div>
      )}
      <Field label="Remind me"><Select value={v.reminders[0] ?? ''} onChange={(e) => patch({ reminders: e.target.value === '' ? [] : [Number(e.target.value)] })}><option value="">No reminder</option>{REMINDERS.map(([m, l]) => <option key={m} value={m}>{l}</option>)}</Select></Field>
      <Field label="Notes" optional><Textarea maxLength={4000} value={v.description} onChange={(e) => patch({ description: e.target.value })} /></Field>
    </Dialog>
  )
}

const RESPONSES = { yes: 'Going', maybe: 'Maybe', no: 'Not going', pending: 'No answer yet' }
export function EventDetails({ event: e, onClose, onEdit }: { event: CalendarEvent; onClose: () => void; onEdit: () => void }) {
  const { person, member } = useSession()
  const mine = e.attendees.find((a) => a.memberId === member.id)
  const respond = useAction((response: string) => api('PUT', `/events/${e.id}/response`, { response }), ['events'])
  const remind = useAction((reminders: number[]) => api('PUT', `/events/${e.id}/reminders`, { reminders }), ['events'], { done: 'Reminder saved' })
  const remove = useAction((only: string | null) => api('DELETE', `/events/${e.id}${only ? `?only=${only}` : ''}`), ['events'], { done: 'Event deleted', onDone: onClose })
  const [removing, setRemoving] = useState(false)
  const real = e.source === 'event' && !e.masked
  const line = 'flex gap-3'
  if (removing) {
    return (
      <Dialog title="Delete repeating event" onClose={() => setRemoving(false)} footer={<Button variant="ghost" onClick={() => setRemoving(false)}>Cancel</Button>}>
        <p className="text-soft">“{e.title}” repeats. What should be deleted?</p>
        <div className="grid gap-2"><Button variant="secondary" busy={remove.isPending} onClick={() => remove.mutate(e.key)}>Only this one</Button><Button variant="danger" busy={remove.isPending} onClick={() => remove.mutate(null)}>Every occurrence</Button></div>
      </Dialog>
    )
  }
  return (
    <Dialog title={e.title} onClose={onClose} footer={e.canEdit && real ? <>
      <Button variant="danger" className="mr-auto" onClick={async () => {
        if (e.repeat !== 'none') setRemoving(true)
        else if (await confirm({ title: 'Delete this event?', text: `“${e.title}” will be removed for everyone.`, action: 'Delete', danger: true })) remove.mutate(null)
      }}>Delete</Button>
      <Button variant="secondary" onClick={onEdit}>Edit</Button>
    </> : undefined}>
      <div className="space-y-3 [&_svg]:mt-0.5 [&_svg]:shrink-0 [&_svg]:text-muted">
        <p className={line}><Clock size={18} />{when(e)}</p>
        {!e.allDay && e.timezone !== zone && real && <p className="pl-[30px] text-sm text-soft">Shown in your time. It is {zoned(e.startAt!, e.timezone).time} in {e.timezone.split('/').at(-1)!.replaceAll('_', ' ')}.</p>}
        {e.location && <p className={line}><MapPin size={18} />{e.location}</p>}
        {e.repeat !== 'none' && <p className={line}><RepeatIcon size={18} />{e.repeatInterval > 1 ? `Every ${e.repeatInterval} ${UNITS[e.repeat]}` : REPEATS[e.repeat]}{e.repeatUntil && ` until ${dayRange(e.repeatUntil, null)}`}</p>}
        {real && e.visibility !== 'family' && <p className={line}>{e.visibility === 'private' ? <Lock size={18} /> : <EyeOff size={18} />}{e.visibility === 'private' ? 'Only participants can see this' : 'Others only see “Busy”'}</p>}
        {e.masked && <p className="text-soft">{first(person(e.createdBy).name)} is busy at this time.</p>}
        {real && <p className={line}><CalendarDays size={18} />Added by {person(e.createdBy).name}</p>}
      </div>
      {e.description && <p className="whitespace-pre-line text-soft">{e.description}</p>}
      {e.attendees.length > 0 && (
        <div><h3 className="mb-2 flex items-center gap-2 text-sm font-medium"><Users size={16} className="text-muted" />Taking part</h3>
          <ul className="space-y-2">{e.attendees.map((a) => <li key={a.memberId} className="flex items-center gap-3"><Avatar member={person(a.memberId)} size={30} /><span className="flex-1">{person(a.memberId).name}</span>{e.source === 'event' && <Tag tone={a.response === 'yes' ? 'good' : 'neutral'}>{RESPONSES[a.response]}</Tag>}</li>)}</ul></div>
      )}
      {mine && real && <Segmented label="Your answer" value={mine.response} onChange={(r) => respond.mutate(r)} options={[{ value: 'yes', label: 'Going' }, { value: 'maybe', label: 'Maybe' }, { value: 'no', label: 'Not going' }]} />}
      {real && <Field label="Remind me"><span className="flex items-center gap-3"><Bell size={18} className="shrink-0 text-muted" /><Select value={e.reminders[0] ?? ''} onChange={(x) => remind.mutate(x.target.value === '' ? [] : [Number(x.target.value)])}><option value="">No reminder</option>{REMINDERS.map(([m, l]) => <option key={m} value={m}>{l}</option>)}</Select></span></Field>}
      {e.source === 'trip' && <Link to={`/travel/trips/${e.id.slice(5)}`}><Button variant="secondary">Open trip</Button></Link>}
      {e.source === 'visit' && <Link to="/travel/coming-home"><Button variant="secondary">See visits</Button></Link>}
    </Dialog>
  )
}
export const eventDays = (e: CalendarEvent) => {
  const from = e.allDay ? e.startDate! : zoned(e.startAt!, zone).date
  // An event ending exactly at midnight does not belong to the next day.
  const to = e.allDay ? e.endDate! : zoned(Math.max(e.startAt!, e.endAt! - 1), zone).date
  const days = [from]
  while (days.at(-1)! < to && days.length < 400) days.push(addDays(days.at(-1)!, 1))
  return days
}
