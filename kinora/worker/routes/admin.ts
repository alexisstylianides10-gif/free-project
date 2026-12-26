import { and, desc, eq, isNull, ne } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { CURRENCIES } from '@shared/constants'
import { GRANTABLE, type Permission, ROLES, ROLE_LABELS, ROLE_PERMISSIONS, effectivePermissions } from '@shared/permissions'
import type { AdminOverview, Invitation } from '@shared/types'
import { auditLogs, families, familyInvitations as inv, familyMembers, invitationAuditLogs } from '../db/schema'
import { type AppEnv, ApiError, type Ctx, audit, body, f, need, notFound } from '../lib/context'
import { endMembership, invite, keepsAdmin } from '../lib/membership'
import { changed, hub } from '../lib/realtime'
import { limit } from '../lib/security'
import { publicMember } from './account'
import { claimMedia, removeMedia } from './media'

async function target(c: Ctx) {
  const [row] = await c.var.db.select().from(familyMembers)
    .where(and(eq(familyMembers.id, c.req.param('id')!), eq(familyMembers.familyId, c.var.family.id)))
  if (!row) throw notFound()
  return row
}

export const adminRoutes = new Hono<AppEnv>()
  .use(async (c, next) => {
    need(c, 'family.admin')
    await next()
  })
  .get('/', async (c) => {
    const { db, family, me } = c.var
    const [members, invitations, audits, inviteAudits] = await db.batch([
      db.select().from(familyMembers).where(eq(familyMembers.familyId, family.id)).orderBy(familyMembers.createdAt),
      db.select().from(inv).where(eq(inv.familyId, family.id)).orderBy(desc(inv.createdAt)),
      db.select().from(auditLogs).where(eq(auditLogs.familyId, family.id)).orderBy(desc(auditLogs.createdAt)).limit(100),
      db.select({ id: invitationAuditLogs.id, actorId: invitationAuditLogs.actorMemberId, action: invitationAuditLogs.action, createdAt: invitationAuditLogs.createdAt, name: familyMembers.name })
        .from(invitationAuditLogs).innerJoin(inv, eq(inv.id, invitationAuditLogs.invitationId)).innerJoin(familyMembers, eq(familyMembers.id, inv.memberId))
        .where(eq(invitationAuditLogs.familyId, family.id)).orderBy(desc(invitationAuditLogs.createdAt)).limit(100),
    ])
    const latest = (memberId: string): Invitation | null => {
      const i = invitations.find((x) => x.memberId === memberId)
      if (!i || i.usedAt) return null
      const status = i.revokedAt ? 'revoked' : i.expiresAt <= Date.now() ? 'expired' : i.pendingUserId ? 'registered' : 'pending'
      return { id: i.id, status, createdAt: i.createdAt, expiresAt: i.expiresAt }
    }
    return c.json<AdminOverview>({
      members: members.map((m) => ({
        ...publicMember(m, me.id),
        // The address typed for an invitation is needed to resend it. Once someone joins, their own choice applies.
        email: m.state === 'invited' ? m.email : publicMember(m, me.id).email,
        overrides: m.permissions, permissions: effectivePermissions(m.role, m.permissions), joinedAt: m.joinedAt, lastSeenAt: m.lastSeenAt,
        invitation: m.state === 'active' ? null : latest(m.id),
      })),
      audit: [
        ...audits.map((a) => ({ id: a.id, actorId: a.actorId, action: a.action, detail: a.detail, createdAt: a.createdAt })),
        ...inviteAudits.map((a) => ({ id: a.id, actorId: a.actorId, action: `invitation.${a.action}`, detail: a.name, createdAt: a.createdAt })),
      ].sort((a, b) => b.createdAt - a.createdAt).slice(0, 100),
    })
  })
  .patch('/family', async (c) => {
    const { db, family } = c.var
    const input = await body(c, z.object({ name: f.text(60), timezone: f.timezone, currency: z.enum(CURRENCIES), imageId: f.id.nullable() }))
    if (input.imageId && input.imageId !== family.imageId) await claimMedia(c, [input.imageId], 'family', family.id)
    await db.update(families).set(input).where(eq(families.id, family.id))
    if (family.imageId && family.imageId !== input.imageId) await removeMedia(c.env, db, [family.imageId])
    await audit(c, 'family.updated')
    changed(c, ['me', 'admin'])
    return c.json({ ok: true })
  })
  .post('/onboarded', async (c) => {
    await c.var.db.update(families).set({ onboardedAt: Date.now() }).where(and(eq(families.id, c.var.family.id), isNull(families.onboardedAt)))
    return c.json({ ok: true })
  })
  .post('/members', async (c) => {
    const { db, family } = c.var
    await limit(db, `members:${family.id}`, 40, 3600)
    const input = await body(c, z.object({ name: f.text(80), role: z.enum(ROLES), email: f.email.nullable(), imageId: f.id.nullish(), send: z.boolean().default(false) }))
    const id = crypto.randomUUID()
    await db.insert(familyMembers).values({ id, familyId: family.id, name: input.name, role: input.role, email: input.email, hidden: ['phone', 'email'] })
    if (input.imageId) {
      await claimMedia(c, [input.imageId], 'avatar', id)
      await db.update(familyMembers).set({ imageId: input.imageId }).where(eq(familyMembers.id, id))
    }
    const invitation = await invite(c, { id, name: input.name, email: input.email, role: input.role }, input.send)
    await audit(c, 'member.added', `${input.name} as ${ROLE_LABELS[input.role]}`)
    changed(c, ['me', 'admin'])
    return c.json(invitation)
  })
  // Also serves "resend": codes are not stored, so sending again means issuing a new one.
  .post('/members/:id/invite', async (c) => {
    await limit(c.var.db, `members:${c.var.family.id}`, 40, 3600)
    const { send } = await body(c, z.object({ send: z.boolean() }))
    const m = await target(c)
    if (m.state === 'active') throw new ApiError(409, `${m.name} has already joined.`)
    const invitation = await invite(c, m, send)
    changed(c, ['me', 'admin'])
    return c.json(invitation)
  })
  .post('/members/:id/revoke', async (c) => {
    const { db, family, me } = c.var
    const m = await target(c)
    const rows = await db.update(inv).set({ revokedAt: Date.now(), pendingUserId: null })
      .where(and(eq(inv.memberId, m.id), isNull(inv.usedAt), isNull(inv.revokedAt))).returning({ id: inv.id })
    if (rows[0]) await db.insert(invitationAuditLogs).values({ familyId: family.id, invitationId: rows[0].id, action: 'revoked', actorMemberId: me.id })
    changed(c, ['admin'])
    return c.json({ ok: true })
  })
  .patch('/members/:id', async (c) => {
    const { db, family } = c.var
    const shape = Object.fromEntries(GRANTABLE.map((p) => [p, z.boolean().optional()])) as Record<Permission, z.ZodOptional<z.ZodBoolean>>
    const input = await body(c, z.object({ role: z.enum(ROLES), permissions: z.object(shape) }))
    const m = await target(c)
    if (m.state === 'removed') throw notFound()
    // Keep only real differences from the role, so later changes to a role still apply.
    const permissions = input.role === 'admin' ? {} : Object.fromEntries(
      Object.entries(input.permissions).filter(([p, on]) => on !== undefined && on !== ROLE_PERMISSIONS[input.role].includes(p as Permission)))
    const guard = input.role === 'admin' ? undefined : keepsAdmin(family.id, m.id)
    const [row] = await db.update(familyMembers).set({ role: input.role, permissions })
      .where(and(eq(familyMembers.id, m.id), ne(familyMembers.state, 'removed'), guard)).returning({ id: familyMembers.id })
    if (!row) throw new ApiError(409, 'A family needs at least one administrator. Make someone else an administrator first.')
    await db.update(inv).set({ role: input.role }).where(and(eq(inv.memberId, m.id), isNull(inv.usedAt)))
    if (m.role !== input.role) await audit(c, 'member.role', `${m.name}: ${ROLE_LABELS[m.role]} to ${ROLE_LABELS[input.role]}`)
    if (JSON.stringify(m.permissions) !== JSON.stringify(permissions)) await audit(c, 'member.permissions', m.name)
    changed(c, ['me', 'admin', 'events', 'tasks', 'finances', 'travel', 'memories', 'posts'])
    return c.json({ ok: true })
  })
  .delete('/members/:id', async (c) => {
    const m = await target(c)
    if (m.id === c.var.me.id) throw new ApiError(400, 'To leave the family yourself, use Settings.')
    await endMembership(c, m.id)
    await audit(c, 'member.removed', m.name)
    c.executionCtx.waitUntil(hub(c.var.family.id).disconnect(m.id))
    changed(c, ['me', 'admin'])
    return c.json({ ok: true })
  })
