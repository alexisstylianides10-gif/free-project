import { CalendarDays, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { EVENT_CATEGORIES } from '@shared/constants'
import { addDays, addMonths, diffDays, isDate, startOfWeek, zoned, zonedToUtc } from '@shared/dates'
import type { CalendarEvent } from '@shared/types'
import { EventDetails, EventForm, eventDays } from '@/components/event-dialog'
import { Button, Empty, IconButton, Load, Page, Segmented, cx, toast } from '@/components/ui'
import { clock, day, dayName, dayRange, localToday, zone } from '@/lib/format'
import { useWide } from '@/lib/device'
import { useData, useSession } from '@/lib/session'
import { EventLine } from './home'

type View = 'month' | 'week' | 'day'
const tint = (e: CalendarEvent) => ({ ['--tint' as string]: `var(--c-${e.category})` })
const HOUR = 52

function Chip({ event: e, onOpen, date }: { event: CalendarEvent; onOpen: (e: CalendarEvent) => void; date: string }) {
  const startsHere = e.allDay || zoned(e.startAt!, zone).date === date
  return (
    <button type="button" onClick={(x) => { x.stopPropagation(); onOpen(e) }} className={cx('tint block w-full truncate rounded-md px-1.5 py-0.5 text-left text-[13px] font-medium', e.masked && 'opacity-70')} style={tint(e)}>
      {!e.allDay && startsHere && <span className="mr-1 font-normal">{clock(e.startAt!)}</span>}{e.title}
    </button>
  )
}

function Month({ date, start, events, onOpen, onPick, onNew, wide }: { date: string; start: string; events: CalendarEvent[]; onOpen: (e: CalendarEvent) => void; onPick: (d: string) => void; onNew: (d: string) => void; wide: boolean }) {
  const { can } = useSession()
  const now = localToday()
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i))
  const byDay = new Map<string, CalendarEvent[]>()
  for (const e of events) for (const d of eventDays(e)) byDay.set(d, [...(byDay.get(d) ?? []), e])
  const chosen = byDay.get(date) ?? []
  return (
    <>
      <div className="card overflow-hidden">
        <div className="grid grid-cols-7 border-b border-line">{days.slice(0, 7).map((d) => <div key={d} className="py-2.5 text-center text-sm font-medium text-soft">{day(d, { weekday: wide ? 'short' : 'narrow' })}</div>)}</div>
        <div className="grid grid-cols-7">
          {days.map((d, i) => {
            const list = byDay.get(d) ?? []
            const outside = d.slice(0, 7) !== date.slice(0, 7)
            const number = <span className={cx('grid size-7 place-items-center rounded-full text-sm', d === now ? 'bg-accent-ink font-semibold text-card' : outside ? 'text-muted' : 'font-medium')}>{Number(d.slice(8))}</span>
            const label = `${day(d, { weekday: 'long', day: 'numeric', month: 'long' })}, ${list.length} ${list.length === 1 ? 'event' : 'events'}`
            const edge = cx(i % 7 !== 6 && 'border-r', i < 35 && 'border-b', 'border-line')
            if (!wide) {
              return (
                <button key={d} type="button" aria-label={label} aria-pressed={d === date} onClick={() => onPick(d)} className={cx('flex min-h-14 flex-col items-center gap-1 pt-1.5', edge, d === date && 'bg-accent-wash')}>
                  {number}<span className="flex gap-0.5">{list.slice(0, 3).map((e) => <span key={e.id + e.key} className="size-1.5 rounded-full" style={{ background: `var(--c-${e.category})` }} />)}</span>
                </button>
              )
            }
            return (
              <div key={d} className={cx('min-h-[112px] space-y-1 p-1.5', edge, outside && 'bg-sunken/50', can('events.create') && 'cursor-pointer')} onClick={() => can('events.create') && onNew(d)}>
                <button type="button" aria-label={`Open ${label}`} onClick={(e) => { e.stopPropagation(); onPick(d) }} className="block rounded-full hover:bg-sunken">{number}</button>
                {list.slice(0, 3).map((e) => <Chip key={e.id + e.key} event={e} date={d} onOpen={onOpen} />)}
                {list.length > 3 && <button type="button" onClick={(e) => { e.stopPropagation(); onPick(d) }} className="px-1.5 text-[13px] font-medium text-soft hover:text-ink">{list.length - 3} more</button>}
              </div>
            )
          })}
        </div>
      </div>
      {!wide && <section className="mt-5"><h2 className="mb-1 font-semibold">{dayName(date)}</h2>{chosen.length ? <ul className="-mx-2">{chosen.map((e) => <EventLine key={e.id + e.key} event={e} onOpen={() => onOpen(e)} />)}</ul> : <p className="text-soft">Nothing planned.</p>}</section>}
    </>
  )
}

/** Puts overlapping events side by side. */
function columns(events: CalendarEvent[]) {
  const out: { event: CalendarEvent; col: number; of: number }[] = []
  let group: typeof out = []
  let end = 0
  const flush = () => { const of = Math.max(0, ...group.map((g) => g.col)) + 1; for (const g of group) g.of = of; out.push(...group); group = [] }
  for (const event of [...events].sort((a, b) => a.startAt! - b.startAt! || b.endAt! - a.endAt!)) {
    if (event.startAt! >= end) flush()
    const taken = new Set(group.filter((g) => Math.max(g.event.endAt!, g.event.startAt! + 1_500_000) > event.startAt!).map((g) => g.col))
    let col = 0
    while (taken.has(col)) col++
    group.push({ event, col, of: 1 })
    end = Math.max(end, event.endAt!, event.startAt! + 1_500_000)
  }
  flush()
  return out
}

function TimeGrid({ days, events, onOpen, onNew, onPick }: { days: string[]; events: CalendarEvent[]; onOpen: (e: CalendarEvent) => void; onNew: (d: string, time: string) => void; onPick: (d: string) => void }) {
  const { can } = useSession()
  const scroller = useRef<HTMLDivElement>(null)
  const now = localToday()
  const [minute, setMinute] = useState(() => new Date().getHours() * 60 + new Date().getMinutes())
  useEffect(() => {
    scroller.current?.scrollTo({ top: HOUR * 7.5 })
    const t = setInterval(() => setMinute(new Date().getHours() * 60 + new Date().getMinutes()), 60_000)
    return () => clearInterval(t)
  }, [])
  const grid = { gridTemplateColumns: `52px repeat(${days.length}, minmax(0, 1fr))` }
  const long = (e: CalendarEvent) => e.allDay || e.endAt! - e.startAt! >= 86_400_000
  const allDay = events.filter(long)
  return (
    <div className="card overflow-hidden">
      {days.length > 1 && <div className="grid border-b border-line" style={grid}><span />{days.map((d) => (
        <button key={d} type="button" onClick={() => onPick(d)} className="flex flex-col items-center py-2 hover:bg-sunken"><span className="text-sm text-soft">{day(d, { weekday: 'short' })}</span><span className={cx('grid size-8 place-items-center rounded-full font-semibold', d === now && 'bg-accent-ink text-card')}>{Number(d.slice(8))}</span></button>
      ))}</div>}
      {allDay.length > 0 && <div className="grid border-b border-line" style={grid}><span className="py-2 pr-2 text-right text-xs text-soft">All day</span>{days.map((d) => <div key={d} className="min-w-0 space-y-1 border-l border-line p-1">{allDay.filter((e) => eventDays(e).includes(d)).map((e) => <Chip key={e.id + e.key} event={e} date={d} onOpen={onOpen} />)}</div>)}</div>}
      <div ref={scroller} className="h-[min(66dvh,720px)] overflow-y-auto" tabIndex={0} role="region" aria-label="Hours of the day">
        <div className="relative grid" style={{ ...grid, height: HOUR * 24 }}>
          <div className="relative">{Array.from({ length: 23 }, (_, i) => <span key={i} className="absolute right-2 -translate-y-1/2 text-xs text-soft tabular-nums" style={{ top: HOUR * (i + 1) }}>{String(i + 1).padStart(2, '0')}:00</span>)}</div>
          {days.map((d) => {
            const from = zonedToUtc(d, '00:00', zone)
            const to = zonedToUtc(addDays(d, 1), '00:00', zone)
            // Positions follow the clock, so they stay right on days when it changes.
            const at = (ms: number) => { const z = zoned(ms, zone); return z.date < d ? 0 : z.date > d ? 1440 : Number(z.time.slice(0, 2)) * 60 + Number(z.time.slice(3)) }
            return (
              <div key={d} className="relative border-l border-line" onClick={(e) => {
                if (!can('events.create') || e.target !== e.currentTarget) return
                const half = Math.floor((e.nativeEvent.offsetY / HOUR) * 2)
                onNew(d, `${String(Math.floor(half / 2)).padStart(2, '0')}:${half % 2 ? '30' : '00'}`)
              }}>
                {Array.from({ length: 23 }, (_, i) => <span key={i} aria-hidden className="pointer-events-none absolute inset-x-0 border-t border-line" style={{ top: HOUR * (i + 1) }} />)}
                {columns(events.filter((e) => !long(e) && e.startAt! < to && Math.max(e.endAt!, e.startAt! + 1) > from)).map(({ event: e, col, of }) => {
                  const top = at(e.startAt!)
                  const height = Math.max(26, ((at(e.endAt!) - top) / 60) * HOUR - 2)
                  return (
                    <button key={e.id + e.key} type="button" onClick={() => onOpen(e)} className={cx('tint absolute overflow-hidden rounded-lg border-l-[3px] px-1.5 py-1 text-left text-[13px] leading-tight', e.masked && 'opacity-75')}
                      style={{ ...tint(e), borderColor: 'var(--tint)', top: (top / 60) * HOUR + 1, height, left: `calc(${(col / of) * 100}% + 2px)`, width: `calc(${100 / of}% - 4px)` }}>
                      <span className="block truncate font-semibold">{e.title}</span>{height > 40 && <span className="block truncate">{clock(e.startAt!)}{e.location && days.length === 1 && `, ${e.location}`}</span>}
                    </button>
                  )
                })}
                {d === now && <span aria-hidden className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-danger" style={{ top: (minute / 60) * HOUR }}><span className="absolute -top-[5px] -left-1 size-2 rounded-full bg-danger" /></span>}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export function Calendar() {
  const { can, prefs } = useSession()
  const [params, setParams] = useSearchParams()
  const wide = useWide()
  const view = (['month', 'week', 'day'].includes(params.get('view') ?? '') ? params.get('view') : 'month') as View
  const date = isDate(params.get('date') ?? '') ? params.get('date')! : localToday()
  const go = (next: { view?: View; date?: string }) => setParams({ view: next.view ?? view, date: next.date ?? date }, { replace: true })
  const start = view === 'month' ? startOfWeek(`${date.slice(0, 7)}-01`, prefs.weekStart) : view === 'week' ? startOfWeek(date, prefs.weekStart) : date
  const length = { month: 42, week: 7, day: 1 }[view]
  const days = Array.from({ length }, (_, i) => addDays(start, i))
  const query = useData<CalendarEvent[]>(['events', start, length], `/events?from=${start}&to=${days.at(-1)}&zone=${encodeURIComponent(zone)}`)
  const [creating, setCreating] = useState<{ date: string; time?: string } | null>(null)
  const [selected, setSelected] = useState<{ event: CalendarEvent; edit: boolean } | null>(null)
  const move = (n: number) => go({ date: view === 'month' ? addMonths(`${date.slice(0, 7)}-01`, n) : addDays(date, n * length) })

  // Links in notifications point at an event. It may lie outside the days on screen.
  const linked = params.get('event')
  const wanted = useData<CalendarEvent[]>(['events', 'link', linked, date], `/events?from=${params.has('date') ? date : addDays(date, -1)}&to=${addDays(date, 98)}&zone=${encodeURIComponent(zone)}`, !!linked)
  useEffect(() => {
    if (!linked || !wanted.data) return
    const found = wanted.data.find((e) => e.id === linked)
    if (found) setSelected({ event: found, edit: false })
    else toast('That event is no longer in your calendar.')
    setParams({ view, date: found ? eventDays(found)[0]! : date }, { replace: true })
  }, [linked, wanted.data, date, view, setParams])

  // Keep an open event in step with changes other people make.
  const current = selected && (query.data?.find((e) => e.id === selected.event.id && e.key === selected.event.key) ?? selected.event)
  const title = view === 'month' ? day(date, { month: 'long', year: 'numeric' }) : view === 'week' ? dayRange(start, days.at(-1)!) : day(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const newDate = diffDays(start, localToday()) >= 0 && diffDays(start, localToday()) < length && view !== 'day' && date.slice(0, 7) === localToday().slice(0, 7) && wide ? localToday() : date
  return (
    <Page wide title="Calendar" actions={can('events.create') && <Button icon={Plus} onClick={() => setCreating({ date: newDate })}>New event</Button>}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex items-center"><IconButton icon={ChevronLeft} label="Earlier" onClick={() => move(-1)} /><IconButton icon={ChevronRight} label="Later" onClick={() => move(1)} /></div>
        <h2 aria-live="polite" className="mr-auto text-lg font-semibold">{title}</h2>
        <Button small variant="secondary" onClick={() => go({ date: localToday() })}>Today</Button>
        <div className="w-full sm:w-60"><Segmented label="View" value={view} onChange={(v) => go({ view: v })} options={[{ value: 'month', label: 'Month' }, { value: 'week', label: 'Week' }, { value: 'day', label: 'Day' }]} /></div>
      </div>
      <Load query={query}>{(events) => {
        const open = (event: CalendarEvent) => setSelected({ event, edit: false })
        const create = (d: string, time?: string) => setCreating({ date: d, time })
        if (view === 'month') return <Month {...{ date, start, events, wide }} onOpen={open} onNew={create} onPick={(d) => go(wide ? { date: d, view: 'day' } : { date: d })} />
        if (view === 'day' || wide) return <TimeGrid key={view} days={days} events={events} onOpen={open} onNew={create} onPick={(d) => go({ date: d, view: 'day' })} />
        return events.length === 0 ? <Empty icon={CalendarDays} title="Nothing planned this week" /> : (
          <div className="space-y-5">{days.map((d) => ({ d, list: events.filter((e) => eventDays(e).includes(d)) })).filter((x) => x.list.length).map(({ d, list }) => (
            <section key={d}><h3 className="font-semibold">{day(d, { weekday: 'long', day: 'numeric', month: 'long' })}</h3><ul className="-mx-2">{list.map((e) => <EventLine key={e.id + e.key} event={e} onOpen={() => open(e)} />)}</ul></section>
          ))}</div>
        )
      }}</Load>
      <ul aria-label="Categories" className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm text-soft">{Object.entries(EVENT_CATEGORIES).map(([k, l]) => <li key={k} className="flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-full" style={{ background: `var(--c-${k})` }} />{l}</li>)}</ul>
      {creating && <EventForm {...creating} onClose={() => setCreating(null)} />}
      {current && (selected!.edit ? <EventForm event={current} date={date} onClose={() => setSelected(null)} /> : <EventDetails event={current} onClose={() => setSelected(null)} onEdit={() => setSelected({ event: current, edit: true })} />)}
    </Page>
  )
}
