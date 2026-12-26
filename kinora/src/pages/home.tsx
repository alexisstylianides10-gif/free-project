import { CalendarPlus, CheckSquare, House, ImagePlus, Megaphone, Pencil, Pin, Plane, Wallet } from 'lucide-react'
import { Suspense, lazy, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { zoned } from '@shared/dates'
import type { CalendarEvent, Dashboard } from '@shared/types'
import { EventDetails, EventForm } from '@/components/event-dialog'
import { TaskDetails, TaskForm, TaskRow } from '@/components/task-dialog'
import { Avatar, AvatarStack, Button, Dialog, Field, FormFooter, Input, Load, Picture, Section, Tag, cx } from '@/components/ui'
import { api } from '@/lib/api'
import { ago, clock, day, dayName, dayRange, first, localToday, untilDay, zone } from '@/lib/format'
import { useAction, useData, useSession } from '@/lib/session'

// Loaded when opened, so the first screen stays light.
const ExpenseForm = lazy(async () => ({ default: (await import('./finances')).ExpenseForm }))
const PostForm = lazy(async () => ({ default: (await import('./family')).PostForm }))
const UploadDialog = lazy(async () => ({ default: (await import('./memories')).UploadDialog }))
const TripForm = lazy(async () => ({ default: (await import('./travel')).TripForm }))

type Open = 'event' | 'task' | 'expense' | 'post' | 'trip' | 'memory' | 'status' | null

export function EventLine({ event: e, onOpen }: { event: CalendarEvent; onOpen: () => void }) {
  const { person } = useSession()
  const date = e.allDay ? (e.startDate! < localToday() ? localToday() : e.startDate!) : zoned(e.startAt!, zone).date
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex min-h-14 w-full items-center gap-4 rounded-xl px-2 py-1.5 text-left hover:bg-sunken">
        <span className="w-10 shrink-0 text-center leading-tight"><span className="block text-xs text-soft">{day(date, { month: 'short' })}</span><span className="block text-lg font-semibold">{Number(date.slice(8))}</span></span>
        <span aria-hidden className="h-9 w-1 shrink-0 rounded-full" style={{ background: `var(--c-${e.category})` }} />
        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{e.title}</span><span className="block truncate text-sm text-soft">{dayName(date)}{e.allDay ? (e.startDate !== e.endDate ? `, until ${day(e.endDate!)}` : '') : `, ${clock(e.startAt!)}`}{e.location && `, ${e.location}`}</span></span>
        <AvatarStack members={e.attendees.map((a) => person(a.memberId))} max={3} />
      </button>
    </li>
  )
}

function StatusDialog({ onClose }: { onClose: () => void }) {
  const { member } = useSession()
  const [status, setStatus] = useState(member.status ?? '')
  const save = useAction(() => api('PUT', '/status', { status }), ['me'], { onDone: onClose })
  return (
    <Dialog title="Your status" onClose={onClose} onSubmit={() => save.mutate(undefined)} footer={<FormFooter busy={save.isPending} onClose={onClose} />}>
      <Field label="What are you up to?" hint="Your family sees this next to your name. Leave it empty to clear it."><Input autoFocus maxLength={80} placeholder="Exams until Friday" value={status} onChange={(e) => setStatus(e.target.value)} /></Field>
    </Dialog>
  )
}

export function Home() {
  const { member, people, person, can, family } = useSession()
  const query = useData<Dashboard>(['dashboard'], `/dashboard?zone=${encodeURIComponent(zone)}`)
  const [open, setOpen] = useState<Open>(null)
  const [event, setEvent] = useState<{ event: CalendarEvent; edit: boolean } | null>(null)
  const [taskId, setTaskId] = useState<{ id: string; edit: boolean } | null>(null)
  useEffect(() => { document.title = 'Home · Kinora' }, [])
  // Keep an open event in step with changes.
  const shown = event && (query.data?.events.find((e) => e.id === event.event.id && e.key === event.event.key) ?? event.event)
  const hour = new Date().getHours()
  const greeting = hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const quick = [
    can('events.create') && { key: 'event', label: 'Event', icon: CalendarPlus },
    can('tasks.create') && { key: 'task', label: 'Task', icon: CheckSquare },
    can('finances.create') && can('finances.view') && { key: 'expense', label: 'Expense', icon: Wallet },
    can('posts.create') && { key: 'post', label: 'Announcement', icon: Megaphone },
    can('trips.create') && { key: 'trip', label: 'Trip', icon: Plane },
    can('memories.upload') && { key: 'memory', label: 'Memory', icon: ImagePlus },
  ].filter((x) => !!x)
  const close = () => setOpen(null)
  const all = 'text-sm font-medium text-accent-ink hover:underline'
  return (
    <div className="mx-auto w-full max-w-[1240px] px-4 pt-6 pb-10 md:px-8 md:pt-9">
      <header className="mb-6">
        <p className="text-soft">{day(localToday(), { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <h1 className="mt-0.5 text-[28px] font-semibold tracking-tight md:text-[34px]">{greeting}, {first(member.name)}</h1>
      </header>
      {quick.length > 0 && (
        <div role="group" aria-label="Add something new" className="-mx-4 mb-6 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
          {quick.map((q) => <Button key={q.key} variant="secondary" icon={q.icon} onClick={() => setOpen(q.key as Open)}>{q.label}</Button>)}
        </div>
      )}
      <Load query={query}>{(d) => {
        const task = d.tasks.find((t) => t.id === taskId?.id)
        return (
          <>
            <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
              <div className="space-y-5">
                {d.pinned && (
                  <Link to="/family/announcements" className="card flex gap-3 p-5 hover:border-line-strong">
                    <Pin size={18} className="mt-0.5 shrink-0 text-accent" />
                    <span className="min-w-0"><span className="block font-semibold">{d.pinned.title ?? `From ${first(person(d.pinned.authorId).name)}`}</span><span className="line-clamp-2 text-soft">{d.pinned.body}</span></span>
                  </Link>
                )}
                <Section title="Coming home" action={<Link className={all} to="/travel/coming-home">{d.visits.length ? 'All visits' : 'Plan a visit'}</Link>}>
                  {d.visits.length === 0 ? <p className="flex items-center gap-3 text-soft"><House size={20} className="text-muted" />No visits planned yet.</p> : (
                    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {d.visits.slice(0, 4).map((v) => (
                        <li key={v.id} className="flex items-center gap-3 rounded-xl bg-accent-wash p-3.5">
                          <Avatar member={person(v.memberId)} size={44} />
                          <div className="min-w-0 flex-1"><p className="truncate font-semibold">{first(person(v.memberId).name)}</p><p className="truncate text-sm text-soft">{dayRange(v.arrivalDate, v.returnDate)}{v.fromLocation && `, from ${v.fromLocation}`}</p></div>
                          <span className="text-sm font-semibold whitespace-nowrap text-accent-ink">{untilDay(v.arrivalDate)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Section>
                <Section title="Next 30 days" action={<Link className={all} to="/calendar">Calendar</Link>}>
                  {d.events.length === 0 ? <p className="text-soft">Nothing planned.</p> : <ul className="-mx-2">{d.events.map((e) => <EventLine key={e.id + e.key} event={e} onOpen={() => setEvent({ event: e, edit: false })} />)}</ul>}
                </Section>
                <Section title="Your tasks" action={<Link className={all} to="/tasks">All tasks</Link>}>
                  {d.tasks.length === 0 ? <p className="text-soft">Nothing left to do.</p> : <ul className="-mx-3">{d.tasks.map((t) => <TaskRow key={t.id} task={t} onOpen={() => setTaskId({ id: t.id, edit: false })} />)}</ul>}
                </Section>
              </div>
              <div className="space-y-5">
                <Section title={`${family.name} family`} action={<Picture imageId={family.imageId} name={family.name} size={32} square />}>
                  <ul className="-mx-2">
                    {people.map((m) => (
                      <li key={m.id} className="flex items-center gap-1">
                        <Link to={`/family/${m.id}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl p-2 hover:bg-sunken">
                          <Avatar member={m} size={38} />
                          <span className="min-w-0 flex-1"><span className="block truncate font-medium">{m.id === member.id ? `${m.name} (you)` : m.name}</span>{(m.status || m.location) && <span className="block truncate text-sm text-soft">{m.status ?? m.location}</span>}</span>
                          {m.state === 'invited' && <Tag>Invited</Tag>}
                        </Link>
                        {m.id === member.id && <button type="button" aria-label="Change your status" title="Change your status" className="grid size-10 place-items-center rounded-xl text-soft hover:bg-sunken" onClick={() => setOpen('status')}><Pencil size={16} /></button>}
                      </li>
                    ))}
                  </ul>
                </Section>
                <Section title="Recent activity">
                  {d.activity.length === 0 ? <p className="text-soft">News from your family will show up here.</p> : (
                    <ul className="space-y-3.5">{d.activity.map((a) => <li key={a.kind + a.id}><Link to={a.link} className="flex gap-3 hover:underline hover:decoration-line-strong"><Avatar member={person(a.memberId)} size={30} /><span className="min-w-0 text-sm"><span className="font-medium">{first(person(a.memberId).name)}</span> <span className={cx('break-words')}>{a.text}</span><span className="block text-soft">{ago(a.at)}</span></span></Link></li>)}</ul>
                  )}
                </Section>
              </div>
            </div>
            {task && (taskId!.edit ? <TaskForm task={task} onClose={() => setTaskId(null)} /> : <TaskDetails task={task} onClose={() => setTaskId(null)} onEdit={() => setTaskId({ id: task.id, edit: true })} />)}
          </>
        )
      }}</Load>
      {event && shown && (event.edit ? <EventForm event={shown} date={localToday()} onClose={() => setEvent(null)} /> : <EventDetails event={shown} onClose={() => setEvent(null)} onEdit={() => setEvent({ ...event, edit: true })} />)}
      {open === 'event' && <EventForm date={localToday()} onClose={close} />}
      {open === 'task' && <TaskForm onClose={close} />}
      <Suspense>
      {open === 'expense' && <ExpenseForm onClose={close} />}
      {open === 'post' && <PostForm onClose={close} />}
      {open === 'trip' && <TripForm onClose={close} />}
      {open === 'memory' && <UploadDialog onClose={close} />}
      </Suspense>
      {open === 'status' && <StatusDialog onClose={close} />}
    </div>
  )
}
