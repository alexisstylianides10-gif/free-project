import { BedDouble, FileText, House, MapPin, NotebookPen, Paperclip, Pencil, Plane, Plus, Ticket, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import type { Trip, TripDetail, Visit } from '@shared/types'
import { Avatar, AvatarStack, Button, Dialog, Empty, Field, FormFooter, IconButton, Input, Load, MemberPicker, Page, Section, Tabs, Tag, Textarea, confirm } from '@/components/ui'
import { api, mediaUrl } from '@/lib/api'
import { day, dayName, dayRange, fileSize, first, localToday, untilDay } from '@/lib/format'
import { useAction, useData, useSession } from '@/lib/session'
import { upload } from '@/lib/upload'

const TABS = [{ to: '/travel', label: 'Trips', end: true }, { to: '/travel/coming-home', label: 'Coming Home' }]

export function TripForm({ trip, onClose }: { trip?: TripDetail; onClose: () => void }) {
  const { people, member } = useSession()
  const navigate = useNavigate()
  const [v, set] = useState({
    title: trip?.title ?? '', destination: trip?.destination ?? '', startDate: trip?.startDate ?? '', endDate: trip?.endDate ?? '',
    transport: trip?.transport ?? '', flight: trip?.flight ?? '', accommodation: trip?.accommodation ?? '', notes: trip?.notes ?? '', participants: trip?.participants ?? [member.id],
  })
  const on = (k: 'title' | 'destination' | 'endDate' | 'transport' | 'flight' | 'accommodation' | 'notes') => (e: { target: { value: string } }) => set({ ...v, [k]: e.target.value })
  const save = useAction(async () => (trip ? (await api('PUT', `/trips/${trip.id}`, v), trip.id) : (await api<{ id: string }>('POST', '/trips', v)).id), ['travel', 'events'], {
    done: trip ? 'Trip saved' : 'Trip created', onDone: (id) => { onClose(); if (!trip) navigate(`/travel/trips/${id}`) },
  })
  return (
    <Dialog wide title={trip ? 'Edit trip' : 'New trip'} onClose={onClose} onSubmit={() => save.mutate(undefined)} footer={<FormFooter busy={save.isPending} disabled={!v.title.trim() || !v.destination.trim() || !v.startDate || !v.endDate} onClose={onClose} label={trip ? 'Save' : 'Create trip'} />}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Name"><Input autoFocus maxLength={120} placeholder="Summer in Crete" value={v.title} onChange={on('title')} /></Field>
        <Field label="Destination"><Input maxLength={120} value={v.destination} onChange={on('destination')} /></Field>
        <Field label="From"><Input type="date" value={v.startDate} onChange={(e) => set({ ...v, startDate: e.target.value, endDate: v.endDate < e.target.value ? e.target.value : v.endDate })} /></Field>
        <Field label="To"><Input type="date" min={v.startDate} value={v.endDate} onChange={on('endDate')} /></Field>
      </div>
      <div className="space-y-2"><p className="text-sm font-medium">Who is going?</p><MemberPicker label="Who is going" people={people} value={v.participants} onChange={(participants) => set({ ...v, participants })} /></div>
      <Field label="Transport" optional><Input maxLength={500} placeholder="Ferry from Piraeus" value={v.transport} onChange={on('transport')} /></Field>
      <Field label="Flight" optional><Input maxLength={500} placeholder="Flight number and times" value={v.flight} onChange={on('flight')} /></Field>
      <Field label="Accommodation" optional><Input maxLength={500} value={v.accommodation} onChange={on('accommodation')} /></Field>
      <Field label="Notes" optional><Textarea maxLength={4000} value={v.notes} onChange={on('notes')} /></Field>
    </Dialog>
  )
}

function TripCard({ trip: t }: { trip: Trip }) {
  const { person } = useSession()
  const now = localToday()
  return (
    <li>
      <Link to={`/travel/trips/${t.id}`} className="card block h-full p-5 transition-colors hover:border-line-strong">
        <span className="flex items-start justify-between gap-3"><span className="text-lg font-semibold">{t.title}</span>{t.endDate >= now && <Tag tone="accent">{t.startDate <= now ? 'Now' : untilDay(t.startDate)}</Tag>}</span>
        <span className="mt-1 flex items-center gap-1.5 text-soft"><MapPin size={16} />{t.destination}</span>
        <span className="mt-5 flex items-center justify-between gap-3 text-sm"><span>{dayRange(t.startDate, t.endDate)}</span><AvatarStack members={t.participants.map(person)} /></span>
      </Link>
    </li>
  )
}

export function Trips() {
  const { can } = useSession()
  const query = useData<Trip[]>(['trips'], '/trips')
  const [creating, setCreating] = useState(false)
  return (
    <Page title="Travel" actions={can('trips.create') && <Button icon={Plus} onClick={() => setCreating(true)}>New trip</Button>}>
      <Tabs items={TABS} />
      <Load query={query}>{(trips) => {
        if (!trips.length) return <Empty icon={Plane} title="No trips yet">Keep dates, flights, accommodation and the daily plan in one place.</Empty>
        const now = localToday()
        const groups = [['Upcoming', trips.filter((t) => t.endDate >= now).sort((a, b) => a.startDate.localeCompare(b.startDate))], ['Past', trips.filter((t) => t.endDate < now).sort((a, b) => b.startDate.localeCompare(a.startDate))]] as const
        return <div className="space-y-8">{groups.filter(([, l]) => l.length).map(([label, l]) => <section key={label}><h2 className="mb-3 font-semibold">{label}</h2><ul className="grid grid-cols-1 gap-4 md:grid-cols-2">{l.map((t) => <TripCard key={t.id} trip={t} />)}</ul></section>)}</div>
      }}</Load>
      {creating && <TripForm onClose={() => setCreating(false)} />}
    </Page>
  )
}

type Step = TripDetail['itinerary'][number]
function StepForm({ trip, step, onClose }: { trip: TripDetail; step?: Step; onClose: () => void }) {
  const [v, set] = useState({ date: step?.date ?? trip.itinerary.at(-1)?.date ?? trip.startDate, time: step?.time ?? '', title: step?.title ?? '', notes: step?.notes ?? '' })
  const path = `/trips/${trip.id}/itinerary`
  const save = useAction(() => { const body = { ...v, time: v.time || null }; return step ? api('PUT', `${path}/${step.id}`, body) : api('POST', path, body) }, ['travel'], { onDone: onClose })
  const remove = useAction(() => api('DELETE', `${path}/${step!.id}`), ['travel'], { onDone: onClose })
  return (
    <Dialog title={step ? 'Edit plan' : 'Add to the plan'} onClose={onClose} onSubmit={() => save.mutate(undefined)} footer={<FormFooter busy={save.isPending} disabled={!v.title.trim() || !v.date} onClose={onClose} onDelete={step && (() => remove.mutate(undefined))} />}>
      <Field label="What"><Input autoFocus maxLength={150} value={v.title} onChange={(e) => set({ ...v, title: e.target.value })} /></Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Day"><Input type="date" min={trip.startDate} max={trip.endDate} value={v.date} onChange={(e) => set({ ...v, date: e.target.value })} /></Field>
        <Field label="Time" optional><Input type="time" value={v.time} onChange={(e) => set({ ...v, time: e.target.value })} /></Field>
      </div>
      <Field label="Notes" optional><Textarea maxLength={1000} value={v.notes} onChange={(e) => set({ ...v, notes: e.target.value })} /></Field>
    </Dialog>
  )
}
function DocumentForm({ trip, onClose }: { trip: TripDetail; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [label, setLabel] = useState('')
  const save = useAction(async () => api('POST', `/trips/${trip.id}/documents`, { mediaId: await upload('document', file!), label }), ['travel'], { done: 'Document added', onDone: onClose })
  return (
    <Dialog title="Add a document" onClose={onClose} onSubmit={() => save.mutate(undefined)} footer={<FormFooter busy={save.isPending} disabled={!file || !label.trim()} onClose={onClose} label="Upload" />}>
      <Button variant="secondary" icon={Paperclip} onClick={() => input.current?.click()} className="max-w-full"><span className="truncate">{file?.name ?? 'Choose a file'}</span></Button>
      <input ref={input} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="hidden" aria-label="Choose a file" onChange={(e) => { const x = e.target.files?.[0]; if (x) { setFile(x); if (!label) setLabel(x.name.replace(/\.[^.]+$/, '').slice(0, 100)) } }} />
      <Field label="Name"><Input maxLength={100} value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
      <p className="text-sm text-soft">PDF or picture, up to 15 MB. Only the people on this trip and the person who planned it can open it.</p>
    </Dialog>
  )
}

export function TripPage() {
  const { id } = useParams()
  const { person, member } = useSession()
  const navigate = useNavigate()
  const query = useData<TripDetail>(['trips', id], `/trips/${id}`)
  const [open, setOpen] = useState<'edit' | 'step' | 'document' | Step | null>(null)
  const remove = useAction(() => api('DELETE', `/trips/${id}`), ['travel', 'events'], { done: 'Trip deleted', onDone: () => navigate('/travel') })
  const removeDocument = useAction((doc: string) => api('DELETE', `/trips/${id}/documents/${doc}`), ['travel'])
  const back = { to: '/travel', label: 'Travel' }
  const t = query.data
  if (!t) return <Page title="Trip" back={back}><Load query={query}>{() => null}</Load></Page>
  const facts = [{ icon: Ticket, label: 'Transport', value: t.transport }, { icon: Plane, label: 'Flight', value: t.flight }, { icon: BedDouble, label: 'Accommodation', value: t.accommodation }, { icon: NotebookPen, label: 'Notes', value: t.notes }].filter((f) => f.value)
  const days = [...new Set(t.itinerary.map((s) => s.date))].sort()
  return (
    <Page title={t.title} back={back} intro={`${t.destination}, ${dayRange(t.startDate, t.endDate)}`} actions={t.canEdit && <>
      <Button variant="ghost" onClick={async () => { if (await confirm({ title: 'Delete this trip?', text: 'Its plan and documents go with it.', action: 'Delete', danger: true })) remove.mutate(undefined) }}>Delete</Button>
      <Button variant="secondary" icon={Pencil} onClick={() => setOpen('edit')}>Edit</Button>
    </>}>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Section title="Plan" action={t.canEdit && <Button small variant="ghost" icon={Plus} onClick={() => setOpen('step')}>Add</Button>}>
          {days.length === 0 ? <p className="text-soft">Nothing planned day by day yet.</p> : <ol className="space-y-6">{days.map((d) => (
            <li key={d}><h3 className="mb-1 text-sm font-semibold text-soft">{day(d, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
              <ul className="-mx-2">{t.itinerary.filter((s) => s.date === d).sort((a, b) => (a.time ?? '').localeCompare(b.time ?? '')).map((s) => (
                <li key={s.id}><button type="button" disabled={!t.canEdit} onClick={() => setOpen(s)} className="flex min-h-11 w-full gap-4 rounded-xl px-2 py-2 text-left enabled:hover:bg-sunken disabled:cursor-default"><span className="w-11 shrink-0 text-soft tabular-nums">{s.time ?? ''}</span><span className="min-w-0"><span className="block font-medium">{s.title}</span>{s.notes && <span className="block whitespace-pre-line text-soft">{s.notes}</span>}</span></button></li>
              ))}</ul></li>
          ))}</ol>}
        </Section>
        <div className="space-y-5">
          <Section title="Who is going"><ul className="space-y-3">{t.participants.map((p) => <li key={p} className="flex items-center gap-3"><Avatar member={person(p)} size={34} />{person(p).name}</li>)}</ul></Section>
          {facts.length > 0 && <Section title="Details"><dl className="space-y-4">{facts.map((f) => <div key={f.label} className="flex gap-3"><f.icon size={18} className="mt-0.5 shrink-0 text-muted" /><div className="min-w-0"><dt className="text-sm text-soft">{f.label}</dt><dd className="break-words whitespace-pre-line">{f.value}</dd></div></div>)}</dl></Section>}
          <Section title="Documents" action={t.documents && <Button small variant="ghost" icon={Plus} onClick={() => setOpen('document')}>Add</Button>}>
            {!t.documents ? <p className="text-soft">Only the people on this trip can open its documents.</p> : t.documents.length === 0 ? <p className="text-soft">Keep tickets and bookings here.</p> : (
              <ul className="-mx-2">{t.documents.map((d) => <li key={d.id} className="flex items-center rounded-xl hover:bg-sunken"><a href={mediaUrl(d.mediaId)} target="_blank" rel="noreferrer" className="flex min-h-12 min-w-0 flex-1 items-center gap-3 px-2"><FileText size={19} className="shrink-0 text-muted" /><span className="min-w-0"><span className="block truncate font-medium">{d.label}</span><span className="block text-sm text-soft">{fileSize(d.size)}</span></span></a>{(d.uploadedBy === member.id || t.canEdit) && <IconButton icon={Trash2} label={`Delete ${d.label}`} onClick={async () => { if (await confirm({ title: 'Delete this document?', text: d.label, action: 'Delete', danger: true })) removeDocument.mutate(d.id) }} />}</li>)}</ul>
            )}
          </Section>
        </div>
      </div>
      {open === 'edit' ? <TripForm trip={t} onClose={() => setOpen(null)} /> : open === 'document' ? <DocumentForm trip={t} onClose={() => setOpen(null)} /> : open && <StepForm trip={t} step={open === 'step' ? undefined : open} onClose={() => setOpen(null)} />}
    </Page>
  )
}

function VisitForm({ visit, onClose }: { visit?: Visit; onClose: () => void }) {
  const { member } = useSession()
  const [v, set] = useState({ fromLocation: visit?.fromLocation ?? (member.livesAway ? member.location ?? '' : ''), arrivalDate: visit?.arrivalDate ?? '', returnDate: visit?.returnDate ?? '', travelInfo: visit?.travelInfo ?? '', notes: visit?.notes ?? '' })
  const save = useAction(() => { const body = { ...v, returnDate: v.returnDate || null }; return visit ? api('PUT', `/visits/${visit.id}`, body) : api('POST', '/visits', body) }, ['travel', 'events'], { done: visit ? 'Visit saved' : 'Your family has been told', onDone: onClose })
  const remove = useAction(() => api('DELETE', `/visits/${visit!.id}`), ['travel', 'events'], { done: 'Visit deleted', onDone: onClose })
  return (
    <Dialog title={visit ? 'Edit your visit' : 'I’m coming home'} onClose={onClose} onSubmit={() => save.mutate(undefined)} footer={<FormFooter busy={save.isPending} disabled={!v.arrivalDate} onClose={onClose} label={visit ? 'Save' : 'Share visit'} onDelete={visit && (async () => { if (await confirm({ title: 'Delete this visit?', text: 'It will also disappear from the calendar.', action: 'Delete', danger: true })) remove.mutate(undefined) })} />}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Arriving"><Input autoFocus type="date" value={v.arrivalDate} onChange={(e) => set({ ...v, arrivalDate: e.target.value })} /></Field>
        <Field label="Leaving" optional><Input type="date" min={v.arrivalDate || undefined} value={v.returnDate} onChange={(e) => set({ ...v, returnDate: e.target.value })} /></Field>
      </div>
      <Field label="Coming from" optional><Input maxLength={120} value={v.fromLocation} onChange={(e) => set({ ...v, fromLocation: e.target.value })} /></Field>
      <Field label="Travel details" optional><Input maxLength={500} placeholder="Flight number, arrival time" value={v.travelInfo} onChange={(e) => set({ ...v, travelInfo: e.target.value })} /></Field>
      <Field label="Notes" optional><Textarea maxLength={1000} value={v.notes} onChange={(e) => set({ ...v, notes: e.target.value })} /></Field>
    </Dialog>
  )
}

export function ComingHome() {
  const { person, member, people } = useSession()
  const query = useData<Visit[]>(['visits'], '/visits')
  const [form, setForm] = useState<{ visit?: Visit } | null>(null)
  const away = people.filter((m) => m.livesAway)
  return (
    <Page title="Travel" actions={<Button icon={House} onClick={() => setForm({})}>I’m coming home</Button>}>
      <Tabs items={TABS} />
      <Load query={query}>{(visits) => {
        const now = localToday()
        const coming = visits.filter((v) => (v.returnDate ?? v.arrivalDate) >= now).sort((a, b) => a.arrivalDate.localeCompare(b.arrivalDate))
        const past = visits.filter((v) => (v.returnDate ?? v.arrivalDate) < now).sort((a, b) => b.arrivalDate.localeCompare(a.arrivalDate))
        const nothing = away.filter((m) => !coming.some((v) => v.memberId === m.id))
        return (
          <div className="space-y-8">
            {coming.length === 0 ? <Empty icon={House} title="Nobody is on their way yet">Living away? Share your next visit and everyone can look forward to it.</Empty> : (
              <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">{coming.map((v) => {
                const m = person(v.memberId)
                return (
                  <li key={v.id} className="card flex flex-col p-5">
                    <div className="flex items-center gap-4"><Avatar member={m} size={56} /><div className="min-w-0 flex-1"><h2 className="truncate text-lg font-semibold">{first(m.name)}</h2>{v.fromLocation && <p className="truncate text-soft">From {v.fromLocation}</p>}</div><p className="text-xl font-semibold text-accent-ink">{untilDay(v.arrivalDate)}</p></div>
                    <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-line pt-4"><div><dt className="text-sm text-soft">Arrives</dt><dd className="font-medium">{dayName(v.arrivalDate)}</dd></div><div><dt className="text-sm text-soft">Leaves</dt><dd className="font-medium">{v.returnDate ? dayName(v.returnDate) : 'Not decided'}</dd></div></dl>
                    {v.travelInfo && <p className="mt-4 flex gap-2"><Plane size={18} className="mt-0.5 shrink-0 text-muted" />{v.travelInfo}</p>}
                    {v.notes && <p className="mt-3 whitespace-pre-line text-soft">{v.notes}</p>}
                    {v.memberId === member.id && <div className="mt-auto pt-4"><Button small variant="secondary" icon={Pencil} onClick={() => setForm({ visit: v })}>Edit</Button></div>}
                  </li>
                )
              })}</ul>
            )}
            {nothing.length > 0 && <section><h2 className="mb-3 font-semibold">Living away, no visit planned</h2><ul className="flex flex-wrap gap-3">{nothing.map((m) => <li key={m.id} className="flex items-center gap-2.5 rounded-full border border-line bg-card py-1.5 pr-4 pl-1.5"><Avatar member={m} size={32} /><span className="font-medium">{first(m.name)}</span>{m.location && <span className="text-sm text-soft">{m.location}</span>}</li>)}</ul></section>}
            {past.length > 0 && <section><h2 className="mb-3 font-semibold">Past visits</h2><ul className="space-y-3">{past.slice(0, 20).map((v) => <li key={v.id} className="flex items-center gap-3"><Avatar member={person(v.memberId)} size={32} /><span className="font-medium">{first(person(v.memberId).name)}</span><span className="text-soft">{dayRange(v.arrivalDate, v.returnDate)}</span></li>)}</ul></section>}
          </div>
        )
      }}</Load>
      {form && <VisitForm {...form} onClose={() => setForm(null)} />}
    </Page>
  )
}
