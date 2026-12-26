import { and, eq, isNull, ne, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { EVENT_CATEGORIES } from '@shared/constants'
import { type Occurrence, addDays, birthdayIn, diffDays, isTimezone, occurrences, zonedToUtc } from '@shared/dates'
import type { CalendarEvent } from '@shared/types'
import { eventAttendees, eventReminders, events, familyMembers, tripParticipants, trips, visits } from '../db/schema'
import { type AppEnv, ApiError, type Ctx, body, checkMembers, f, firstName, forbidden, need, notFound, within } from '../lib/context'
import { tell } from '../lib/notify'
import { changed } from '../lib/realtime'

type EventRow = typeof events.$inferSelect

const isInvited = (c: Ctx) => sql`exists (select 1 from ${eventAttendees} where ${eventAttendees.eventId} = ${events.id} and ${eventAttendees.memberId} = ${c.var.me.id})`
const canEdit = (c: Ctx, e: EventRow) => e.createdBy === c.var.me.id || (e.visibility === 'family' && c.var.permissions.has('events.manage'))

const virtual = (source: CalendarEvent['source'], id: string, title: string, startDate: string, endDate: string, memberId: string, category: string): CalendarEvent => ({
  id: `${source}:${id}`, key: startDate, title, description: null, location: null, category, visibility: 'family', masked: false, allDay: true,
  startAt: null, endAt: null, startDate, endDate, timezone: 'UTC', repeat: 'none', repeatInterval: 1, repeatUntil: null,
  series: { startAt: null, endAt: null, startDate, endDate }, createdBy: memberId, attendees: [], reminders: [], canEdit: false, source,
})

export async function listEvents(c: Ctx, from: string, to: string, zone: string): Promise<CalendarEvent[]> {
  const { db, family, me } = c.var
  const toMs = zonedToUtc(addDays(to, 2), '00:00', zone)
  const [rows, people, visitRows, tripRows, travellers] = await db.batch([
    db.select({ event: events, invited: sql<number>`${isInvited(c)}` }).from(events).where(and(
      eq(events.familyId, family.id), isNull(events.deletedAt),
      // Another person's private event is never even loaded.
      sql`(${events.visibility} <> 'private' or ${events.createdBy} = ${me.id} or ${isInvited(c)})`,
      sql`(${events.repeat} <> 'none' or coalesce(${events.endDate}, '9999') >= ${from})`,
      sql`(coalesce(${events.startDate}, '') <= ${to} and coalesce(${events.startAt}, 0) <= ${toMs})`,
      sql`(${events.repeat} <> 'none' or ${events.endAt} is null or ${events.endAt} >= ${zonedToUtc(addDays(from, -1), '00:00', zone)})`,
    )),
    db.select().from(familyMembers).where(and(eq(familyMembers.familyId, family.id), eq(familyMembers.state, 'active'))),
    db.select().from(visits).where(and(eq(visits.familyId, family.id), isNull(visits.deletedAt), sql`${visits.arrivalDate} <= ${to}`, sql`coalesce(${visits.returnDate}, ${visits.arrivalDate}) >= ${from}`)),
    db.select().from(trips).where(and(eq(trips.familyId, family.id), isNull(trips.deletedAt), sql`${trips.startDate} <= ${to}`, sql`${trips.endDate} >= ${from}`)),
    db.select({ tripId: tripParticipants.tripId, memberId: tripParticipants.memberId }).from(tripParticipants).innerJoin(trips, eq(trips.id, tripParticipants.tripId)).where(eq(trips.familyId, family.id)),
  ])
  const ids = rows.map((r) => r.event.id)
  const [attendees, reminders] = ids.length ? await db.batch([
    db.select().from(eventAttendees).where(within(eventAttendees.eventId, ids)),
    db.select().from(eventReminders).where(and(within(eventReminders.eventId, ids), eq(eventReminders.memberId, me.id))),
  ]) : [[], []]

  const out: CalendarEvent[] = []
  for (const { event: e, invited } of rows) {
    const masked = e.visibility === 'busy' && e.createdBy !== me.id && !invited
    const shared = masked ? { title: 'Busy', description: null, location: null, category: 'other', attendees: [], reminders: [] } : {
      title: e.title, description: e.description, location: e.location, category: e.category,
      attendees: attendees.filter((a) => a.eventId === e.id).map((a) => ({ memberId: a.memberId, response: a.response })),
      reminders: reminders.filter((r) => r.eventId === e.id).map((r) => r.minutesBefore),
    }
    for (const o of occurrences(e, from, to, zone)) {
      out.push({
        id: e.id, ...o, ...shared, visibility: e.visibility, masked, allDay: e.allDay, timezone: e.timezone,
        repeat: masked ? 'none' : e.repeat, repeatInterval: e.repeatInterval, repeatUntil: masked ? null : e.repeatUntil,
        series: masked ? o : { startAt: e.startAt, endAt: e.endAt, startDate: e.startDate, endDate: e.endDate },
        createdBy: e.createdBy, canEdit: canEdit(c, e), source: 'event',
      })
    }
  }
  const nameOf = (id: string) => firstName(people.find((p) => p.id === id)?.name ?? 'Someone')
  for (const p of people) {
    if (!p.birthday || (p.id !== me.id && p.hidden.includes('birthday'))) continue
    for (let year = Number(from.slice(0, 4)); year <= Number(to.slice(0, 4)); year++) {
      const date = birthdayIn(p.birthday, year)
      if (date >= from && date <= to && date >= p.birthday) out.push(virtual('birthday', `${p.id}:${year}`, `${firstName(p.name)}’s birthday`, date, date, p.id, 'celebration'))
    }
  }
  for (const v of visitRows) out.push(virtual('visit', v.id, `${nameOf(v.memberId)} is home`, v.arrivalDate, v.returnDate ?? v.arrivalDate, v.memberId, 'family'))
  for (const t of tripRows) {
    const trip = virtual('trip', t.id, t.title, t.startDate, t.endDate, t.createdBy, 'holiday')
    trip.attendees = travellers.filter((x) => x.tripId === t.id).map((x) => ({ memberId: x.memberId, response: 'yes' as const }))
    out.push(trip)
  }
  const sortKey = (o: Occurrence) => (o.startAt ?? zonedToUtc(o.startDate!, '00:00', zone))
  return out.sort((a, b) => sortKey(a) - sortKey(b) || Number(b.allDay) - Number(a.allDay))
}

const input = z.object({
  title: f.text(150), description: f.optional(4000), location: f.optional(200),
  category: z.enum(Object.keys(EVENT_CATEGORIES) as [string, ...string[]]),
  visibility: z.enum(['family', 'busy', 'private']), allDay: z.boolean(),
  startAt: z.number().int().positive().nullable(), endAt: z.number().int().positive().nullable(),
  startDate: f.date.nullable(), endDate: f.date.nullable(), timezone: f.timezone,
  repeat: f.repeat, repeatInterval: z.number().int().min(1).max(30), repeatUntil: f.date.nullable(),
  attendees: f.ids, reminders: z.array(z.number().int().min(0).max(43_200)).max(5),
}).superRefine((v, ctx) => {
  const fail = (message: string) => ctx.addIssue({ code: 'custom', message })
  if (v.allDay ? !v.startDate || !v.endDate : !v.startAt || !v.endAt) fail('Choose when the event starts and ends.')
  else if (v.allDay ? v.endDate! < v.startDate! : v.endAt! < v.startAt!) fail('The event cannot end before it starts.')
  else if (v.allDay ? diffDays(v.startDate!, v.endDate!) > 366 : v.endAt! - v.startAt! > 31 * 86_400_000) fail('This event is too long.')
}).transform(({ attendees, reminders, ...v }) => ({
  event: { ...v, startAt: v.allDay ? null : v.startAt, endAt: v.allDay ? null : v.endAt, startDate: v.allDay ? v.startDate : null, endDate: v.allDay ? v.endDate : null, repeatUntil: v.repeat === 'none' ? null : v.repeatUntil },
  attendees, reminders: [...new Set(reminders)],
}))

async function load(c: Ctx) {
  const [e] = await c.var.db.select({ row: events, invited: sql<number>`${isInvited(c)}` }).from(events)
    .where(and(eq(events.id, c.req.param('id')!), eq(events.familyId, c.var.family.id), isNull(events.deletedAt)))
  if (!e) throw notFound()
  const seen = e.row.visibility === 'family' || e.row.createdBy === c.var.me.id || !!e.invited
  if (!seen) throw notFound()
  return e
}

export const calendarRoutes = new Hono<AppEnv>()
  .get('/', async (c) => {
    const { from, to, zone } = c.req.query()
    const range = z.object({ from: f.date, to: f.date }).safeParse({ from, to })
    if (!range.success || range.data.to < range.data.from || diffDays(range.data.from, range.data.to) > 100) throw new ApiError(400, 'Choose a valid date range.')
    return c.json(await listEvents(c, range.data.from, range.data.to, zone && isTimezone(zone) ? zone : c.var.family.timezone))
  })
  .post('/', async (c) => {
    need(c, 'events.create')
    const { db, family, me } = c.var
    const { event, attendees, reminders } = await body(c, input)
    await checkMembers(c, attendees)
    const id = crypto.randomUUID()
    await db.batch([
      db.insert(events).values({ ...event, id, familyId: family.id, createdBy: me.id }),
      ...attendees.map((memberId) => db.insert(eventAttendees).values({ eventId: id, memberId, response: memberId === me.id ? 'yes' : 'pending' })),
      ...reminders.map((minutesBefore) => db.insert(eventReminders).values({ eventId: id, memberId: me.id, minutesBefore })),
    ])
    tell(c, attendees, { type: 'event', title: `${firstName(me.name)} invited you to ${event.title}`, link: `/calendar?event=${id}`, key: `event:${id}` })
    changed(c, ['events'])
    return c.json({ id })
  })
  .put('/:id', async (c) => {
    const { db, me } = c.var
    const { row } = await load(c)
    if (!canEdit(c, row)) throw forbidden()
    const { event, attendees, reminders } = await body(c, input)
    // Someone helping to manage shared events cannot turn one private and take it over.
    if (row.createdBy !== me.id && event.visibility !== row.visibility) throw new ApiError(403, 'Only the person who created this event can change who sees it.')
    await checkMembers(c, attendees)
    const before = await db.select().from(eventAttendees).where(eq(eventAttendees.eventId, row.id))
    const moved = row.startAt !== event.startAt || row.startDate !== event.startDate || row.allDay !== event.allDay || row.repeat !== event.repeat || row.repeatInterval !== event.repeatInterval
    await db.batch([
      db.update(events).set({ ...event, skipped: moved ? [] : row.skipped }).where(eq(events.id, row.id)),
      ...before.filter((a) => !attendees.includes(a.memberId)).map((a) => db.delete(eventAttendees).where(and(eq(eventAttendees.eventId, row.id), eq(eventAttendees.memberId, a.memberId)))),
      ...attendees.map((memberId) => db.insert(eventAttendees).values({ eventId: row.id, memberId, response: memberId === me.id ? 'yes' : 'pending' }).onConflictDoNothing()),
      db.delete(eventReminders).where(and(eq(eventReminders.eventId, row.id), eq(eventReminders.memberId, me.id))),
      ...reminders.map((minutesBefore) => db.insert(eventReminders).values({ eventId: row.id, memberId: me.id, minutesBefore })),
    ])
    tell(c, attendees, { type: 'event', title: `${firstName(me.name)} updated ${event.title}`, link: `/calendar?event=${row.id}`, key: `event:${row.id}`, refresh: true })
    changed(c, ['events'])
    return c.json({ ok: true })
  })
  .delete('/:id', async (c) => {
    const { row } = await load(c)
    if (!canEdit(c, row)) throw forbidden()
    const only = c.req.query('only')
    if (only && row.repeat !== 'none') {
      if (!f.date.safeParse(only).success) throw new ApiError(400, 'Choose a valid date.')
      await c.var.db.update(events).set({ skipped: [...new Set([...row.skipped, only])].slice(-500) }).where(eq(events.id, row.id))
    } else {
      await c.var.db.update(events).set({ deletedAt: Date.now() }).where(eq(events.id, row.id))
    }
    changed(c, ['events'])
    return c.json({ ok: true })
  })
  .put('/:id/response', async (c) => {
    const { row, invited } = await load(c)
    const { response } = await body(c, z.object({ response: z.enum(['yes', 'maybe', 'no']) }))
    if (!invited) throw forbidden()
    await c.var.db.update(eventAttendees).set({ response }).where(and(eq(eventAttendees.eventId, row.id), eq(eventAttendees.memberId, c.var.me.id), ne(eventAttendees.response, response)))
    changed(c, ['events'])
    return c.json({ ok: true })
  })
  // Reminders are personal, so anyone who can see the event can set their own.
  .put('/:id/reminders', async (c) => {
    const { row } = await load(c)
    const { reminders } = await body(c, z.object({ reminders: z.array(z.number().int().min(0).max(43_200)).max(5) }))
    const { db, me } = c.var
    await db.batch([
      db.delete(eventReminders).where(and(eq(eventReminders.eventId, row.id), eq(eventReminders.memberId, me.id))),
      ...[...new Set(reminders)].map((minutesBefore) => db.insert(eventReminders).values({ eventId: row.id, memberId: me.id, minutesBefore })),
    ])
    changed(c, ['events'], [me.id])
    return c.json({ ok: true })
  })
