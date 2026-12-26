import { eq } from 'drizzle-orm'
import type { NotificationPrefs, NotificationType } from '@shared/types'
import { familyMembers, notifications, userPreferences } from '../db/schema'
import { type Ctx, type Db, within } from './context'
import { pushTo } from './push'
import { publish } from './realtime'

const TYPES: NotificationType[] = ['message', 'event', 'task', 'announcement', 'birthday', 'travel', 'visit', 'finance']
export function fullPrefs(saved: Partial<NotificationPrefs> | undefined): NotificationPrefs {
  return Object.fromEntries(TYPES.map((t) => [t, saved?.[t] ?? { app: true, push: true }])) as NotificationPrefs
}

export interface Notice {
  type: NotificationType
  title: string
  body?: string | null
  link: string
  /** The same key never notifies one person twice. */
  key: string
  /** Bring an existing notification back as new, used for conversations. */
  refresh?: boolean
}

export async function notify(env: Env, db: Db, familyId: string, memberIds: string[], n: Notice) {
  const people = await db.select({ id: familyMembers.id, state: familyMembers.state, prefs: userPreferences.notifications })
    .from(familyMembers).leftJoin(userPreferences, eq(userPreferences.memberId, familyMembers.id))
    .where(within(familyMembers.id, [...new Set(memberIds)]))
  const active = people.filter((p) => p.state === 'active').map((p) => ({ id: p.id, pref: fullPrefs(p.prefs ?? undefined)[n.type] }))
  const recipients = active.filter((p) => p.pref.app || p.pref.push)
  if (!recipients.length) return
  const now = Date.now()
  const values = recipients.map((p) => ({
    memberId: p.id, type: n.type, title: n.title.slice(0, 200), body: n.body?.slice(0, 300) ?? null, link: n.link, dedupeKey: n.key, createdAt: now,
    // Push-only notices still need a row for the service worker to read, but do not count as unread.
    readAt: p.pref.app ? null : now,
  }))
  const written: string[] = []
  // Eight columns plus the generated id per row, kept under D1's 100-parameter limit.
  for (let i = 0; i < values.length; i += 10) {
    const insert = db.insert(notifications).values(values.slice(i, i + 10))
    const rows = await (n.refresh
      ? insert.onConflictDoUpdate({
          target: [notifications.memberId, notifications.dedupeKey],
          set: { title: n.title.slice(0, 200), body: n.body?.slice(0, 300) ?? null, readAt: null, createdAt: now },
        })
      : insert.onConflictDoNothing()
    ).returning({ memberId: notifications.memberId })
    written.push(...rows.map((r) => r.memberId))
  }
  if (!written.length) return
  await publish(familyId, ['notifications'], written)
  await pushTo(env, db, recipients.filter((p) => p.pref.push && written.includes(p.id)).map((p) => p.id))
}

/** Notifies people other than whoever did it, after the response is sent. */
export function tell(c: Ctx, memberIds: string[], notice: Notice) {
  const others = memberIds.filter((id) => id !== c.var.me.id)
  if (others.length) c.executionCtx.waitUntil(notify(c.env, c.var.db, c.var.family.id, others, notice))
}

export async function everyone(c: Ctx) {
  const rows = await c.var.db.select({ id: familyMembers.id, state: familyMembers.state }).from(familyMembers).where(eq(familyMembers.familyId, c.var.family.id))
  return rows.filter((r) => r.state === 'active').map((r) => r.id)
}
