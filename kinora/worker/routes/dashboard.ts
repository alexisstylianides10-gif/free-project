import { and, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { addDays, isTimezone, today } from '@shared/dates'
import type { Dashboard } from '@shared/types'
import { memories, posts, tasks, visits } from '../db/schema'
import type { AppEnv } from '../lib/context'
import { listEvents } from './calendar'
import { listPosts } from './communication'
import { listTasks } from './tasks'
import { listVisits } from './travel'

export const dashboardRoutes = new Hono<AppEnv>().get('/', async (c) => {
  const { db, family, me } = c.var
  const asked = c.req.query('zone')
  const zone = asked && isTimezone(asked) ? asked : family.timezone
  const now = today(zone)
  const since = Date.now() - 30 * 86_400_000
  const [events, upcoming, open, pinned, recent] = await Promise.all([
    listEvents(c, now, addDays(now, 30), zone),
    listVisits(c),
    listTasks(c, true),
    listPosts(c, { pinnedOnly: true }),
    db.batch([
      db.select().from(posts).where(and(eq(posts.familyId, family.id), isNull(posts.deletedAt), sql`${posts.createdAt} > ${since}`)).orderBy(desc(posts.createdAt)).limit(8),
      db.select().from(tasks).where(and(eq(tasks.familyId, family.id), isNull(tasks.deletedAt), isNotNull(tasks.completedAt), sql`${tasks.completedAt} > ${since}`)).orderBy(desc(tasks.completedAt)).limit(8),
      // Photos added together on one day read as one line.
      db.select({ memberId: memories.uploadedBy, at: sql<number>`max(${memories.createdAt})`, count: sql<number>`count(*)` }).from(memories)
        .where(and(eq(memories.familyId, family.id), eq(memories.visibility, 'family'), sql`${memories.createdAt} > ${since}`)).groupBy(memories.uploadedBy, sql`${memories.createdAt} / 86400000`).orderBy(sql`2 desc`).limit(8),
      db.select().from(visits).where(and(eq(visits.familyId, family.id), isNull(visits.deletedAt), sql`${visits.createdAt} > ${since}`)).orderBy(desc(visits.createdAt)).limit(8),
    ]),
  ])
  const [newPosts, done, photos, planned] = recent
  const activity: Dashboard['activity'] = [
    ...newPosts.map((p) => ({ id: p.id, kind: 'post' as const, memberId: p.authorId, text: `posted ${p.title ? `“${p.title}”` : 'an announcement'}`, at: p.createdAt, link: '/family/announcements' })),
    ...done.map((t) => ({ id: t.id, kind: 'task' as const, memberId: t.completedBy ?? t.createdBy, text: `finished “${t.title}”`, at: t.completedAt!, link: '/tasks' })),
    ...photos.map((p) => ({ id: `${p.memberId}:${p.at}`, kind: 'memory' as const, memberId: p.memberId, text: p.count === 1 ? 'added a memory' : `added ${p.count} memories`, at: p.at, link: '/memories' })),
    ...planned.map((v) => ({ id: v.id, kind: 'visit' as const, memberId: v.memberId, text: 'planned a visit home', at: v.createdAt, link: '/travel/coming-home' })),
  ].sort((a, b) => b.at - a.at).slice(0, 8)
  const mine = open.filter((t) => t.assigneeId === me.id)
  return c.json<Dashboard>({
    events: events.filter((e) => e.source !== 'visit').slice(0, 8), visits: upcoming.slice(0, 5),
    tasks: [...mine, ...open.filter((t) => !t.assigneeId)].slice(0, 6), activity, pinned: pinned[0] ?? null,
  })
})
