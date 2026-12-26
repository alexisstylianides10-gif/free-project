import { and, eq, inArray, isNull, lt, sql } from 'drizzle-orm'
import { addDays, birthdayIn, occurrences, zoned, zonedToUtc } from '@shared/dates'
import { eventReminders, events, families, familyMembers, media, messages, notifications, posts, rateLimits, sessions, tasks, tripParticipants, trips, users, verifications, visits } from '../db/schema'
import { type Db, createDb, firstName, log } from './context'
import { notify } from './notify'
import { removeMedia } from '../routes/media'

const DAY = 86_400_000

/** Sends each reminder whose moment has come. The dedupe key makes a repeated run harmless. */
export async function sendReminders(env: Env, db: Db, now: number) {
  const rows = await db.select({ reminder: eventReminders, event: events, zone: families.timezone }).from(eventReminders)
    .innerJoin(events, eq(events.id, eventReminders.eventId)).innerJoin(families, eq(families.id, events.familyId))
    .where(and(isNull(events.deletedAt),
      sql`(${events.repeat} <> 'none' or coalesce(${events.startAt}, unixepoch(${events.startDate}) * 1000) > ${now - 2 * DAY})`,
      sql`coalesce(${events.startAt}, unixepoch(${events.startDate}) * 1000) - ${eventReminders.minutesBefore} * 60000 < ${now + 2 * DAY}`))
  for (const { reminder: r, event: e, zone } of rows) {
    const lead = r.minutesBefore * 60_000
    const around = zoned(now + lead, e.timezone).date
    for (const o of occurrences(e, addDays(around, -1), addDays(around, 1), e.timezone)) {
      // All-day events remind relative to 9:00 in the family's zone.
      const start = o.startAt ?? zonedToUtc(o.startDate!, '09:00', zone)
      const due = start - lead
      // Up to an hour late still counts, in case a run was missed.
      if (due > now || due < now - 3_600_000) continue
      await notify(env, db, e.familyId, [r.memberId], {
        type: 'event', title: e.title, body: r.minutesBefore === 0 ? 'Starting now' : `Starts in ${lengthOf(r.minutesBefore)}`,
        link: `/calendar?event=${e.id}&date=${o.key}`, key: `reminder:${e.id}:${o.key}:${r.minutesBefore}`,
      })
    }
  }
}
function lengthOf(minutes: number) {
  const [n, unit] = minutes % 1440 === 0 ? [minutes / 1440, 'day'] : minutes % 60 === 0 ? [minutes / 60, 'hour'] : [minutes, 'minute']
  return `${n} ${unit}${n === 1 ? '' : 's'}`
}

/** At nine in the morning, family time: birthdays, arrivals, departures and tasks due today. */
export async function sendDailyNotices(env: Env, db: Db, now: number) {
  for (const family of await db.select().from(families)) {
    const { date, time } = zoned(now, family.timezone)
    if (!time.startsWith('09')) continue
    const tomorrow = addDays(date, 1)
    const [people, arrivals, departures, due] = await db.batch([
      db.select().from(familyMembers).where(and(eq(familyMembers.familyId, family.id), eq(familyMembers.state, 'active'))),
      db.select().from(visits).where(and(eq(visits.familyId, family.id), isNull(visits.deletedAt), eq(visits.arrivalDate, tomorrow))),
      db.select({ trip: trips, memberId: tripParticipants.memberId }).from(trips).innerJoin(tripParticipants, eq(tripParticipants.tripId, trips.id)).where(and(eq(trips.familyId, family.id), isNull(trips.deletedAt), eq(trips.startDate, tomorrow))),
      db.select().from(tasks).where(and(eq(tasks.familyId, family.id), isNull(tasks.deletedAt), isNull(tasks.completedAt), eq(tasks.dueDate, date))),
    ])
    const all = people.map((p) => p.id)
    for (const p of people) {
      if (p.birthday && !p.hidden.includes('birthday') && birthdayIn(p.birthday, Number(date.slice(0, 4))) === date) {
        await notify(env, db, family.id, all.filter((id) => id !== p.id), { type: 'birthday', title: `It’s ${firstName(p.name)}’s birthday today`, link: '/calendar', key: `birthday:${p.id}:${date}` })
      }
    }
    for (const v of arrivals) {
      const name = people.find((p) => p.id === v.memberId)?.name
      if (name) await notify(env, db, family.id, all.filter((id) => id !== v.memberId), { type: 'visit', title: `${firstName(name)} comes home tomorrow`, link: '/travel/coming-home', key: `arrival:${v.id}:${v.arrivalDate}` })
    }
    for (const { trip, memberId } of departures) await notify(env, db, family.id, [memberId], { type: 'travel', title: `${trip.title} starts tomorrow`, body: trip.destination, link: `/travel/trips/${trip.id}`, key: `departure:${trip.id}:${trip.startDate}` })
    for (const t of due) if (t.assigneeId) await notify(env, db, family.id, [t.assigneeId], { type: 'task', title: 'Due today', body: t.title, link: `/tasks?task=${t.id}`, key: `due:${t.id}:${date}` })
  }
}

export async function cleanUp(env: Env, db: Db, now: number) {
  // Uploads that were never attached to anything.
  const stray = await db.select({ id: media.id }).from(media).where(and(isNull(media.parentId), lt(media.createdAt, now - DAY))).limit(200)
  await removeMedia(env, db, stray.map((m) => m.id))
  // Registrations that never confirmed their email, along with families that never started.
  const abandoned = await db.select({ id: users.id }).from(users).where(and(eq(users.emailVerified, false), lt(users.createdAt, new Date(now - 7 * DAY)))).limit(50)
  const ids = abandoned.map((u) => u.id)
  if (ids.length) {
    const theirs = db.select({ id: familyMembers.familyId }).from(familyMembers).where(inArray(familyMembers.userId, ids))
    await db.batch([db.delete(families).where(and(isNull(families.onboardedAt), inArray(families.id, theirs))), db.delete(users).where(inArray(users.id, ids))])
  }
  const old = now - 30 * DAY
  await db.batch([
    db.delete(rateLimits).where(lt(rateLimits.resetAt, now)),
    db.delete(sessions).where(lt(sessions.expiresAt, new Date(now))),
    db.delete(verifications).where(lt(verifications.expiresAt, new Date(now))),
    db.delete(notifications).where(lt(notifications.createdAt, now - 90 * DAY)),
    db.delete(events).where(lt(events.deletedAt, old)),
    db.delete(tasks).where(lt(tasks.deletedAt, old)),
    db.delete(posts).where(lt(posts.deletedAt, old)),
    db.delete(trips).where(lt(trips.deletedAt, old)),
    db.delete(visits).where(lt(visits.deletedAt, old)),
    db.delete(messages).where(lt(messages.deletedAt, old)),
  ])
}

export async function runScheduled(env: Env, now: number) {
  const db = createDb(env)
  const jobs = [sendReminders, sendDailyNotices, ...(new Date(now).getUTCMinutes() < 5 ? [cleanUp] : [])]
  for (const job of jobs) {
    try {
      await job(env, db, now)
    } catch (e) {
      log('error', 'scheduled job failed', { job: job.name, error: String(e) })
    }
  }
}
