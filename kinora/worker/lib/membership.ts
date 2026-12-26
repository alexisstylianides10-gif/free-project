import { and, eq, gt, isNull, ne, sql } from 'drizzle-orm'
import { INVITE_DAYS } from '@shared/constants'
import type { Role } from '@shared/permissions'
import type { NewInvitation } from '@shared/types'
import { auditLogs, conversationMembers, conversations, families, familyInvitations as inv, familyMembers, invitationAuditLogs, pushSubscriptions, userPreferences, users } from '../db/schema'
import { ApiError, type Ctx, type Db, log } from './context'
import { sendEmail } from './email'
import { notify } from './notify'
import { hub, publish } from './realtime'
import { hashCode, newInviteCode, normaliseCode } from './security'
import { appUrl } from './auth'

const isUnique = (e: unknown): boolean => /UNIQUE constraint failed/i.test(String(e)) || (e instanceof Error && e.cause != null && isUnique(e.cause))

export async function createFamily(db: Db, user: { id: string; name: string; email: string }, input: { familyName: string; timezone: string; currency: string }) {
  const familyId = crypto.randomUUID()
  const memberId = crypto.randomUUID()
  const conversationId = crypto.randomUUID()
  try {
    // A batch is one transaction in D1.
    await db.batch([
      db.insert(families).values({ id: familyId, name: input.familyName, timezone: input.timezone, currency: input.currency }),
      db.insert(familyMembers).values({ id: memberId, familyId, userId: user.id, name: user.name, email: user.email, role: 'admin', state: 'active', hidden: ['phone', 'email'], joinedAt: Date.now() }),
      db.insert(userPreferences).values({ memberId }),
      db.insert(conversations).values({ id: conversationId, familyId, kind: 'family', pairKey: 'family' }),
      db.insert(conversationMembers).values({ conversationId, memberId }),
      db.insert(auditLogs).values({ familyId, actorId: memberId, action: 'family.created' }),
    ])
  } catch (e) {
    if (isUnique(e)) throw new ApiError(409, 'This account already belongs to a family.')
    throw e
  }
  return familyId
}

/** Finds a usable invitation. Every failure looks the same so codes cannot be probed. */
export async function findInvitation(env: Env, db: Db, code: string) {
  const core = normaliseCode(code)
  const [row] = core
    ? await db.select({ invitation: inv, member: familyMembers, family: families }).from(inv)
        .innerJoin(familyMembers, eq(familyMembers.id, inv.memberId))
        .innerJoin(families, eq(families.id, inv.familyId))
        .where(and(eq(inv.codeHash, await hashCode(env, core)), isNull(inv.usedAt), isNull(inv.revokedAt), gt(inv.expiresAt, Date.now()), eq(familyMembers.state, 'invited')))
    : []
  if (!row) throw new ApiError(404, 'This code is not valid. It may have expired or already been used. Ask your family administrator for a new one.')
  return row
}

/** Uses up the invitation and activates the member in one transaction. Returns false if it was no longer usable. */
export async function acceptInvitation(env: Env, db: Db, invitationId: string, user: { id: string; email: string }) {
  const now = Date.now()
  const [row] = await db.select().from(inv).where(eq(inv.id, invitationId))
  if (!row) return false
  const mine = sql`exists (select 1 from ${inv} where ${inv.id} = ${row.id} and ${inv.usedBy} = ${user.id} and ${inv.usedAt} = ${now})`
  let activated: { id: string }[]
  try {
    const result = await db.batch([
      db.update(inv).set({ usedAt: now, usedBy: user.id, pendingUserId: null })
        .where(and(eq(inv.id, row.id), isNull(inv.usedAt), isNull(inv.revokedAt), gt(inv.expiresAt, now),
          sql`exists (select 1 from ${familyMembers} where ${familyMembers.id} = ${row.memberId} and ${familyMembers.state} = 'invited')`)),
      db.update(familyMembers).set({ userId: user.id, email: user.email, role: row.role, state: 'active', joinedAt: now })
        .where(and(eq(familyMembers.id, row.memberId), eq(familyMembers.state, 'invited'), mine))
        .returning({ id: familyMembers.id }),
    ])
    activated = result[1]
  } catch (e) {
    if (isUnique(e)) throw new ApiError(409, 'This account already belongs to a family.')
    throw e
  }
  if (!activated.length) return false

  const [chat] = await db.select({ id: conversations.id }).from(conversations).where(and(eq(conversations.familyId, row.familyId), eq(conversations.pairKey, 'family')))
  await db.batch([
    db.insert(userPreferences).values({ memberId: row.memberId }).onConflictDoNothing(),
    // Earlier messages are readable but do not arrive as unread.
    ...(chat ? [db.insert(conversationMembers).values({ conversationId: chat.id, memberId: row.memberId, lastReadAt: now }).onConflictDoNothing()] : []),
    db.insert(invitationAuditLogs).values({ familyId: row.familyId, invitationId: row.id, action: 'accepted', actorMemberId: row.memberId }),
  ])
  const people = await db.select({ id: familyMembers.id, name: familyMembers.name }).from(familyMembers).where(and(eq(familyMembers.familyId, row.familyId), eq(familyMembers.state, 'active')))
  const name = people.find((p) => p.id === row.memberId)?.name ?? 'Someone'
  await notify(env, db, row.familyId, people.filter((p) => p.id !== row.memberId).map((p) => p.id), {
    type: 'announcement', title: `${name} joined the family`, link: '/family', key: `joined:${row.id}`,
  })
  await publish(row.familyId, ['me', 'admin'])
  return true
}

/** Runs after email verification: completes the invitation this account registered with, if any. */
export async function acceptPending(env: Env, db: Db, user: { id: string; email: string }) {
  const [row] = await db.select({ id: inv.id }).from(inv).where(and(eq(inv.pendingUserId, user.id), isNull(inv.usedAt), isNull(inv.revokedAt)))
  if (!row) return
  try {
    await acceptInvitation(env, db, row.id, user)
  } catch (e) {
    // The account is still verified. The app then asks for a new code.
    log('error', 'pending invitation not accepted', { error: String(e) })
  }
}

/** Issues a fresh code for a person and cancels any earlier one. */
export async function invite(c: Ctx, member: { id: string; name: string; email: string | null; role: Role }, send: boolean): Promise<NewInvitation> {
  const { db, family, me } = c.var
  const now = Date.now()
  const code = newInviteCode()
  const id = crypto.randomUUID()
  const expiresAt = now + INVITE_DAYS * 86_400_000
  const codeHash = await hashCode(c.env, normaliseCode(code)!)
  await db.batch([
    db.update(inv).set({ revokedAt: now, pendingUserId: null }).where(and(eq(inv.memberId, member.id), isNull(inv.usedAt), isNull(inv.revokedAt))),
    db.update(familyMembers).set({ state: 'invited' }).where(and(eq(familyMembers.id, member.id), ne(familyMembers.state, 'active'))),
    db.insert(inv).values({ id, familyId: family.id, memberId: member.id, role: member.role, codeHash, createdBy: me.id, expiresAt }),
    db.insert(invitationAuditLogs).values({ familyId: family.id, invitationId: id, action: 'created', actorMemberId: me.id }),
  ])
  // The code sits after '#', which browsers never send to servers or put in logs.
  const link = `${appUrl(c.env, c.req.url)}/join#code=${code}`
  const emailed = send && !!member.email && await sendEmail(c.env, {
    to: member.email, subject: `Join the ${family.name} family on Kinora`, heading: `${me.name} invited you`,
    text: `You have a place in the ${family.name} family on Kinora.\n\nYour personal code: ${code}\n\nIt works once and expires in ${INVITE_DAYS} days.`,
    action: { label: 'Join your family', url: link },
    footer: 'This code is only for you. If you do not know the sender, ignore this email.',
  })
  if (emailed) await db.insert(invitationAuditLogs).values({ familyId: family.id, invitationId: id, action: 'emailed', actorMemberId: me.id })
  return { memberId: member.id, code, link, expiresAt, emailed }
}

/** Ends access immediately. What the person shared stays, still under their name. */
export async function endMembership(c: Ctx, memberId: string) {
  const { db, family } = c.var
  const now = Date.now()
  const m = familyMembers
  const [gone] = await db.update(m).set({ state: 'removed', userId: null, permissions: {} })
    .where(and(eq(m.id, memberId), eq(m.familyId, family.id), ne(m.state, 'removed'), keepsAdmin(family.id, memberId)))
    .returning({ id: m.id })
  if (!gone) throw new ApiError(409, 'A family needs at least one administrator. Make someone else an administrator first.')
  await db.batch([
    db.update(inv).set({ revokedAt: now, pendingUserId: null }).where(and(eq(inv.memberId, memberId), isNull(inv.usedAt), isNull(inv.revokedAt))),
    db.delete(pushSubscriptions).where(eq(pushSubscriptions.memberId, memberId)),
    db.delete(conversationMembers).where(eq(conversationMembers.memberId, memberId)),
  ])
  c.executionCtx.waitUntil(hub(family.id).disconnect(memberId))
}

/** SQL guard: true unless this person is the family's only active administrator. */
export const keepsAdmin = (familyId: string, memberId: string) => sql`(
  (select count(*) from family_members a where a.id = ${memberId} and a.role = 'admin' and a.state = 'active') = 0
  or exists (select 1 from family_members b where b.family_id = ${familyId} and b.id <> ${memberId} and b.role = 'admin' and b.state = 'active')
)`

export async function findUser(db: Db, id: string) {
  const [row] = await db.select().from(users).where(eq(users.id, id))
  return row
}
