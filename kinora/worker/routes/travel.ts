import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { addDays, today } from '@shared/dates'
import type { Trip, TripDetail, Visit } from '@shared/types'
import { media, tripDocuments, tripItineraries, tripParticipants, trips, visits } from '../db/schema'
import { type AppEnv, type Ctx, body, checkMembers, f, firstName, forbidden, need, notFound } from '../lib/context'
import { everyone, tell } from '../lib/notify'
import { changed } from '../lib/realtime'
import { claimMedia, removeMedia } from './media'

type TripRow = typeof trips.$inferSelect
const canEdit = (c: Ctx, t: TripRow) => t.createdBy === c.var.me.id || c.var.permissions.has('trips.manage')
const summary = (c: Ctx, t: TripRow, participants: string[]): Trip => ({
  id: t.id, title: t.title, destination: t.destination, startDate: t.startDate, endDate: t.endDate, participants, createdBy: t.createdBy, canEdit: canEdit(c, t),
})

async function load(c: Ctx) {
  const { db, family } = c.var
  const [t] = await db.select().from(trips).where(and(eq(trips.id, c.req.param('id')!), eq(trips.familyId, family.id), isNull(trips.deletedAt)))
  if (!t) throw notFound()
  const people = (await db.select({ id: tripParticipants.memberId }).from(tripParticipants).where(eq(tripParticipants.tripId, t.id))).map((p) => p.id)
  return { trip: t, people, travelling: people.includes(c.var.me.id) }
}

const range = <T extends { startDate: string; endDate: string }>(v: T) => v.endDate >= v.startDate
const input = z.object({
  title: f.text(120), destination: f.text(120), startDate: f.date, endDate: f.date, participants: f.ids,
  transport: f.optional(1000), flight: f.optional(1000), accommodation: f.optional(1000), notes: f.optional(4000),
}).refine(range, { message: 'The return date cannot be before departure.' })
const step = z.object({ date: f.date, time: f.time.nullable(), title: f.text(150), notes: f.optional(1000) })

export const tripRoutes = new Hono<AppEnv>()
  .get('/', async (c) => {
    const { db, family } = c.var
    const [rows, people] = await db.batch([
      db.select().from(trips).where(and(eq(trips.familyId, family.id), isNull(trips.deletedAt))).orderBy(asc(trips.startDate)).limit(300),
      db.select({ tripId: tripParticipants.tripId, memberId: tripParticipants.memberId }).from(tripParticipants).innerJoin(trips, eq(trips.id, tripParticipants.tripId)).where(eq(trips.familyId, family.id)),
    ])
    return c.json(rows.map((t) => summary(c, t, people.filter((p) => p.tripId === t.id).map((p) => p.memberId))))
  })
  .post('/', async (c) => {
    need(c, 'trips.create')
    const { db, family, me } = c.var
    const { participants, ...v } = await body(c, input)
    await checkMembers(c, participants)
    const id = crypto.randomUUID()
    await db.batch([db.insert(trips).values({ ...v, id, familyId: family.id, createdBy: me.id }), ...participants.map((memberId) => db.insert(tripParticipants).values({ tripId: id, memberId }))])
    tell(c, participants, { type: 'travel', title: `${firstName(me.name)} added you to a trip`, body: `${v.title}, ${v.destination}`, link: `/travel/trips/${id}`, key: `trip:${id}` })
    changed(c, ['travel', 'events'])
    return c.json({ id })
  })
  .get('/:id', async (c) => {
    const { trip, people, travelling } = await load(c)
    const { db, me } = c.var
    const [itinerary, documents] = await db.batch([
      db.select().from(tripItineraries).where(eq(tripItineraries.tripId, trip.id)).orderBy(asc(tripItineraries.date), sql`${tripItineraries.time} is null desc`, asc(tripItineraries.time)),
      db.select({ id: tripDocuments.id, label: tripDocuments.label, mediaId: tripDocuments.mediaId, name: media.name, size: media.size, uploadedBy: tripDocuments.uploadedBy })
        .from(tripDocuments).innerJoin(media, eq(media.id, tripDocuments.mediaId)).where(eq(tripDocuments.tripId, trip.id)).orderBy(asc(tripDocuments.createdAt)),
    ])
    const own = documents.filter((d) => d.uploadedBy === me.id)
    return c.json<TripDetail>({
      ...summary(c, trip, people), transport: trip.transport, flight: trip.flight, accommodation: trip.accommodation, notes: trip.notes,
      itinerary: itinerary.map(({ id, date, time, title, notes }) => ({ id, date, time, title, notes })),
      documents: travelling ? documents : own.length ? own : null,
    })
  })
  .put('/:id', async (c) => {
    const { trip, people } = await load(c)
    if (!canEdit(c, trip)) throw forbidden()
    const { db, me } = c.var
    const { participants, ...v } = await body(c, input)
    await checkMembers(c, participants.filter((p) => !people.includes(p)))
    // Being on a trip opens its documents, so only the person who made the trip may put themselves or others on it.
    if (trip.createdBy !== me.id && participants.some((p) => !people.includes(p))) throw forbidden()
    await db.batch([
      db.update(trips).set(v).where(eq(trips.id, trip.id)),
      ...people.filter((p) => !participants.includes(p)).map((p) => db.delete(tripParticipants).where(and(eq(tripParticipants.tripId, trip.id), eq(tripParticipants.memberId, p)))),
      ...participants.map((memberId) => db.insert(tripParticipants).values({ tripId: trip.id, memberId }).onConflictDoNothing()),
    ])
    tell(c, participants, { type: 'travel', title: `${firstName(me.name)} updated a trip`, body: v.title, link: `/travel/trips/${trip.id}`, key: `trip:${trip.id}`, refresh: true })
    changed(c, ['travel', 'events'])
    return c.json({ ok: true })
  })
  .delete('/:id', async (c) => {
    const { trip } = await load(c)
    if (!canEdit(c, trip)) throw forbidden()
    const { db } = c.var
    const files = await db.select({ id: tripDocuments.mediaId }).from(tripDocuments).where(eq(tripDocuments.tripId, trip.id))
    await db.update(trips).set({ deletedAt: Date.now() }).where(eq(trips.id, trip.id))
    await removeMedia(c.env, db, files.map((x) => x.id))
    changed(c, ['travel', 'events'])
    return c.json({ ok: true })
  })
  .post('/:id/itinerary', async (c) => {
    const { trip, travelling } = await load(c)
    if (!travelling && !canEdit(c, trip)) throw forbidden()
    const id = crypto.randomUUID()
    await c.var.db.insert(tripItineraries).values({ ...(await body(c, step)), id, tripId: trip.id })
    changed(c, ['travel'])
    return c.json({ id })
  })
  .put('/:id/itinerary/:step', async (c) => {
    const { trip, travelling } = await load(c)
    if (!travelling && !canEdit(c, trip)) throw forbidden()
    await c.var.db.update(tripItineraries).set(await body(c, step)).where(and(eq(tripItineraries.id, c.req.param('step')), eq(tripItineraries.tripId, trip.id)))
    changed(c, ['travel'])
    return c.json({ ok: true })
  })
  .delete('/:id/itinerary/:step', async (c) => {
    const { trip, travelling } = await load(c)
    if (!travelling && !canEdit(c, trip)) throw forbidden()
    await c.var.db.delete(tripItineraries).where(and(eq(tripItineraries.id, c.req.param('step')), eq(tripItineraries.tripId, trip.id)))
    changed(c, ['travel'])
    return c.json({ ok: true })
  })
  .post('/:id/documents', async (c) => {
    const { trip, travelling } = await load(c)
    if (!travelling && trip.createdBy !== c.var.me.id) throw forbidden()
    const v = await body(c, z.object({ mediaId: f.id, label: f.text(100) }))
    const id = crypto.randomUUID()
    await claimMedia(c, [v.mediaId], 'document', id)
    await c.var.db.insert(tripDocuments).values({ ...v, id, tripId: trip.id, uploadedBy: c.var.me.id })
    changed(c, ['travel'])
    return c.json({ id })
  })
  .delete('/:id/documents/:document', async (c) => {
    const { trip } = await load(c)
    const [d] = await c.var.db.select().from(tripDocuments).where(and(eq(tripDocuments.id, c.req.param('document')), eq(tripDocuments.tripId, trip.id)))
    if (!d) throw notFound()
    if (d.uploadedBy !== c.var.me.id) throw forbidden()
    await removeMedia(c.env, c.var.db, [d.mediaId])
    changed(c, ['travel'])
    return c.json({ ok: true })
  })

export async function listVisits(c: Ctx, past = false): Promise<Visit[]> {
  const { db, family } = c.var
  const now = today(family.timezone)
  return db.select({ id: visits.id, memberId: visits.memberId, fromLocation: visits.fromLocation, arrivalDate: visits.arrivalDate, returnDate: visits.returnDate, travelInfo: visits.travelInfo, notes: visits.notes })
    .from(visits).where(and(eq(visits.familyId, family.id), isNull(visits.deletedAt), sql`coalesce(${visits.returnDate}, ${visits.arrivalDate}) >= ${past ? addDays(now, -365) : now}`))
    .orderBy(asc(visits.arrivalDate)).limit(200)
}

const visitInput = z.object({ fromLocation: f.optional(120), arrivalDate: f.date, returnDate: f.date.nullable(), travelInfo: f.optional(500), notes: f.optional(1000) })
  .refine((v) => !v.returnDate || v.returnDate >= v.arrivalDate, { message: 'The return date cannot be before arrival.' })

/** People manage only their own visits, whatever their role. */
async function ownVisit(c: Ctx) {
  const [v] = await c.var.db.select().from(visits).where(and(eq(visits.id, c.req.param('id')!), eq(visits.familyId, c.var.family.id), isNull(visits.deletedAt)))
  if (!v) throw notFound()
  if (v.memberId !== c.var.me.id) throw forbidden()
  return v
}

export const visitRoutes = new Hono<AppEnv>()
  .get('/', async (c) => c.json(await listVisits(c, true)))
  .post('/', async (c) => {
    const { db, family, me } = c.var
    const v = await body(c, visitInput)
    const id = crypto.randomUUID()
    await db.insert(visits).values({ ...v, id, familyId: family.id, memberId: me.id })
    tell(c, await everyone(c), { type: 'visit', title: `${firstName(me.name)} is coming home`, body: `Arriving ${v.arrivalDate}`, link: '/travel/coming-home', key: `visit:${id}` })
    changed(c, ['travel', 'events'])
    return c.json({ id })
  })
  .put('/:id', async (c) => {
    const old = await ownVisit(c)
    const v = await body(c, visitInput)
    await c.var.db.update(visits).set(v).where(eq(visits.id, old.id))
    if (v.arrivalDate !== old.arrivalDate || v.returnDate !== old.returnDate) {
      tell(c, await everyone(c), { type: 'visit', title: `${firstName(c.var.me.name)} changed their visit`, body: `Arriving ${v.arrivalDate}`, link: '/travel/coming-home', key: `visit:${old.id}`, refresh: true })
    }
    changed(c, ['travel', 'events'])
    return c.json({ ok: true })
  })
  .delete('/:id', async (c) => {
    const v = await ownVisit(c)
    await c.var.db.update(visits).set({ deletedAt: Date.now() }).where(eq(visits.id, v.id))
    changed(c, ['travel', 'events'])
    return c.json({ ok: true })
  })
