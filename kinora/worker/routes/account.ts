import { and, eq, isNull, ne, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { CURRENCIES, PASSWORD_MAX, PASSWORD_MIN } from '@shared/constants'
import { ALL_PERMISSIONS } from '@shared/permissions'
import type { Me, Member, SharedField } from '@shared/types'
import { conversationMembers, familyInvitations as inv, familyMembers, invitationAuditLogs, messages, notifications, pushSubscriptions, userPreferences } from '../db/schema'
import { createAuth } from '../lib/auth'
import { type AppEnv, ApiError, type Ctx, type MemberRow, audit, body, f } from '../lib/context'
import { emailConfigured } from '../lib/email'
import { acceptInvitation, createFamily, endMembership, findInvitation, findUser } from '../lib/membership'
import { fullPrefs } from '../lib/notify'
import { isPushEndpoint, pushConfigured } from '../lib/push'
import { changed } from '../lib/realtime'
import { clientIp, limit } from '../lib/security'
import { claimMedia, removeMedia } from './media'
import { assistantReady } from '../assistant'

const SHARED_FIELDS: SharedField[] = ['birthday', 'occupation', 'location', 'phone', 'email', 'status']

/** Applies each person's own sharing choices. Administrators see no more than anyone else. */
export function publicMember(m: MemberRow, viewerId: string): Member {
  const show = <T>(field: SharedField, value: T) => (m.id === viewerId || (m.state === 'active' && !m.hidden.includes(field)) ? value : null)
  return {
    id: m.id, name: m.name, role: m.role, state: m.state, imageId: m.imageId, livesAway: m.livesAway,
    about: m.state === 'active' ? m.about : null,
    birthday: show('birthday', m.birthday), occupation: show('occupation', m.occupation), location: show('location', m.location),
    phone: show('phone', m.phone), email: show('email', m.email), status: show('status', m.status),
  }
}

export async function describeMe(c: Ctx): Promise<Me> {
  const { db, user } = c.var
  const account = { name: user.name, email: user.email, emailVerified: user.emailVerified }
  if (!c.var.me) return { user: account, session: null }
  const { me, family } = c.var
  const [members, prefs, unreadNotices, unreadMessages] = await db.batch([
    db.select().from(familyMembers).where(eq(familyMembers.familyId, family.id)).orderBy(familyMembers.createdAt),
    db.select().from(userPreferences).where(eq(userPreferences.memberId, me.id)),
    db.select({ n: sql<number>`count(*)` }).from(notifications).where(and(eq(notifications.memberId, me.id), isNull(notifications.readAt))),
    db.select({ n: sql<number>`count(*)` }).from(messages)
      .innerJoin(conversationMembers, and(eq(conversationMembers.conversationId, messages.conversationId), eq(conversationMembers.memberId, me.id)))
      .where(and(ne(messages.senderId, me.id), isNull(messages.deletedAt), sql`${messages.createdAt} > ${conversationMembers.lastReadAt}`)),
  ])
  return {
    user: account,
    session: {
      member: publicMember(me, me.id), hidden: me.hidden,
      family: { id: family.id, name: family.name, imageId: family.imageId, timezone: family.timezone, currency: family.currency, onboarded: !!family.onboardedAt },
      permissions: ALL_PERMISSIONS.filter((p) => c.var.permissions.has(p)),
      members: members.map((m) => publicMember(m, me.id)),
      prefs: { notifications: fullPrefs(prefs[0]?.notifications), weekStart: prefs[0]?.weekStart ?? 1 },
      unread: { messages: unreadMessages[0]?.n ?? 0, notifications: unreadNotices[0]?.n ?? 0 },
      pushKey: pushConfigured(c.env) ? c.env.VAPID_PUBLIC_KEY : null,
      assistant: assistantReady(c.env),
    },
  }
}

const password = z.string().min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`).max(PASSWORD_MAX)
const familyFields = { familyName: f.text(60), timezone: f.timezone, currency: z.enum(CURRENCIES) }

async function register(c: Ctx, input: { name: string; email: string; password: string }) {
  if (!emailConfigured(c.env)) throw new ApiError(503, 'Registration is not available yet because email delivery has not been set up.')
  await limit(c.var.db, `register:${clientIp(c)}`, 10, 3600)
  await limit(c.var.db, `register-email:${input.email}`, 4, 3600)
  const auth = createAuth(c.env, c.var.db, c.req.url, (p) => c.executionCtx.waitUntil(p))
  const { user } = await auth.api.signUpEmail({ body: { ...input, callbackURL: '/verified' } })
  // For an address that is already registered the library returns a made-up user, so nobody can tell. Only a real one is found here.
  return findUser(c.var.db, user.id)
}

/** Reachable without an account. */
export const publicRoutes = new Hono<AppEnv>()
  .post('/register/family', async (c) => {
    const input = await body(c, z.object({ ...familyFields, name: f.text(80), email: f.email, password }))
    const user = await register(c, input)
    if (user) await createFamily(c.var.db, user, input)
    return c.json({ ok: true })
  })
  .post('/invitations/check', async (c) => {
    const { code } = await body(c, z.object({ code: z.string().max(40) }))
    await limit(c.var.db, `invite:${clientIp(c)}`, 12, 900)
    const { member, family, invitation } = await findInvitation(c.env, c.var.db, code)
    return c.json({ familyName: family.name, familyImage: family.imageId ? `/api/media/invite/${family.imageId}` : null, memberName: member.name, role: invitation.role })
  })
  .post('/register/join', async (c) => {
    const input = await body(c, z.object({ code: z.string().max(40), email: f.email, password }))
    await limit(c.var.db, `invite:${clientIp(c)}`, 12, 900)
    const { invitation, member } = await findInvitation(c.env, c.var.db, input.code)
    const user = await register(c, { name: member.name, email: input.email, password: input.password })
    if (user) {
      await c.var.db.batch([
        c.var.db.update(inv).set({ pendingUserId: user.id }).where(and(eq(inv.id, invitation.id), isNull(inv.usedAt), isNull(inv.revokedAt))),
        c.var.db.insert(invitationAuditLogs).values({ familyId: invitation.familyId, invitationId: invitation.id, action: 'registered', actorMemberId: member.id }),
      ])
    }
    return c.json({ ok: true })
  })

/** Signed in and verified, but not necessarily in a family. */
export const accountRoutes = new Hono<AppEnv>()
  .get('/me', async (c) => c.json(await describeMe(c)))
  .post('/families', async (c) => {
    if (c.var.me) throw new ApiError(409, 'This account already belongs to a family.')
    await createFamily(c.var.db, c.var.user, await body(c, z.object(familyFields)))
    return c.json({ ok: true })
  })
  .post('/invitations/accept', async (c) => {
    if (c.var.me) throw new ApiError(409, 'This account already belongs to a family.')
    const { code } = await body(c, z.object({ code: z.string().max(40) }))
    await limit(c.var.db, `invite:${clientIp(c)}`, 12, 900)
    const { invitation } = await findInvitation(c.env, c.var.db, code)
    if (!(await acceptInvitation(c.env, c.var.db, invitation.id, c.var.user))) throw new ApiError(409, 'This code has just been used. Ask for a new one.')
    return c.json({ ok: true })
  })

/** The signed-in member's own profile and preferences. */
export const profileRoutes = new Hono<AppEnv>()
  .patch('/profile', async (c) => {
    const input = await body(c, z.object({
      name: f.text(80), birthday: f.date.nullable(), occupation: f.optional(120), location: f.optional(120), phone: f.optional(40),
      about: f.optional(500), livesAway: z.boolean(), hidden: z.array(z.enum(SHARED_FIELDS as [SharedField, ...SharedField[]])).max(6),
      imageId: f.id.nullable(),
    }))
    const { me, db } = c.var
    if (input.birthday && input.birthday > new Date().toISOString().slice(0, 10)) throw new ApiError(400, 'A birthday cannot be in the future.')
    if (input.imageId && input.imageId !== me.imageId) await claimMedia(c, [input.imageId], 'avatar', me.id)
    await db.update(familyMembers).set(input).where(eq(familyMembers.id, me.id))
    if (me.imageId && me.imageId !== input.imageId) await removeMedia(c.env, db, [me.imageId])
    changed(c, ['me', 'events'])
    return c.json({ ok: true })
  })
  .put('/status', async (c) => {
    const { status } = await body(c, z.object({ status: f.optional(80) }))
    await c.var.db.update(familyMembers).set({ status }).where(eq(familyMembers.id, c.var.me.id))
    changed(c, ['me'])
    return c.json({ ok: true })
  })
  .put('/preferences', async (c) => {
    const pref = z.object({ app: z.boolean(), push: z.boolean() })
    const input = await body(c, z.object({
      weekStart: z.union([z.literal(0), z.literal(1), z.literal(6)]),
      notifications: z.object({ message: pref, event: pref, task: pref, announcement: pref, birthday: pref, travel: pref, visit: pref, finance: pref }),
    }))
    await c.var.db.insert(userPreferences).values({ memberId: c.var.me.id, ...input }).onConflictDoUpdate({ target: userPreferences.memberId, set: input })
    return c.json({ ok: true })
  })
  .post('/push', async (c) => {
    const { endpoint } = await body(c, z.object({ endpoint: z.string().max(1000).refine(isPushEndpoint, 'This browser uses a push service Kinora does not support.') }))
    const values = { endpoint, memberId: c.var.me.id }
    await c.var.db.insert(pushSubscriptions).values(values).onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: values })
    return c.json({ ok: true })
  })
  .delete('/push', async (c) => {
    const { endpoint } = await body(c, z.object({ endpoint: z.string().max(1000) }))
    await c.var.db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.memberId, c.var.me.id)))
    return c.json({ ok: true })
  })
  .post('/leave', async (c) => {
    await endMembership(c, c.var.me.id)
    await audit(c, 'member.left')
    changed(c, ['me', 'admin'])
    return c.json({ ok: true })
  })
