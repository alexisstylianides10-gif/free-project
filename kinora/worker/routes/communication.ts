import { and, asc, desc, eq, inArray, isNull, lt, max, ne, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { REACTIONS } from '@shared/constants'
import type { Conversation, Message, Post, Reaction, Thread } from '@shared/types'
import { conversationMembers, conversations, familyMembers, media, messageReactions, messages, notifications, postComments, postReactions, posts } from '../db/schema'
import { type AppEnv, ApiError, type Ctx, body, f, firstName, forbidden, need, notFound, within } from '../lib/context'
import { everyone, tell } from '../lib/notify'
import { changed } from '../lib/realtime'
import { limit } from '../lib/security'
import { claimMedia, removeMedia } from './media'

const emoji = z.object({ emoji: z.enum(REACTIONS), on: z.boolean() })
function group(rows: { emoji: string; memberId: string }[]): Reaction[] {
  const out = new Map<string, string[]>()
  for (const r of rows) out.set(r.emoji, [...(out.get(r.emoji) ?? []), r.memberId])
  return [...out].map(([e, memberIds]) => ({ emoji: e, memberIds }))
}

/** The only way into a conversation is a membership row. No role bypasses this. */
async function join(c: Ctx, id = c.req.param('id')!) {
  const { db, family, me } = c.var
  const [row] = await db.select({ conversation: conversations, lastReadAt: conversationMembers.lastReadAt }).from(conversations)
    .innerJoin(conversationMembers, and(eq(conversationMembers.conversationId, conversations.id), eq(conversationMembers.memberId, me.id)))
    .where(and(eq(conversations.id, id), eq(conversations.familyId, family.id)))
  if (!row) throw notFound()
  return row
}
const peopleIn = async (c: Ctx, id: string) =>
  c.var.db.select({ memberId: conversationMembers.memberId, lastReadAt: conversationMembers.lastReadAt }).from(conversationMembers).where(eq(conversationMembers.conversationId, id))

export const messageRoutes = new Hono<AppEnv>()
  .get('/', async (c) => {
    const { db, family, me } = c.var
    const mine = await db.select({ conversation: conversations, lastReadAt: conversationMembers.lastReadAt }).from(conversations)
      .innerJoin(conversationMembers, and(eq(conversationMembers.conversationId, conversations.id), eq(conversationMembers.memberId, me.id)))
      .where(eq(conversations.familyId, family.id))
    const ids = mine.map((m) => m.conversation.id)
    const [latest, unread] = await db.batch([
      // SQLite returns the other columns from the row that holds max().
      db.select({ conversationId: messages.conversationId, body: messages.body, senderId: messages.senderId, deletedAt: messages.deletedAt, createdAt: max(messages.createdAt) })
        .from(messages).where(within(messages.conversationId, ids)).groupBy(messages.conversationId),
      db.select({ conversationId: messages.conversationId, n: sql<number>`count(*)` }).from(messages)
        .innerJoin(conversationMembers, and(eq(conversationMembers.conversationId, messages.conversationId), eq(conversationMembers.memberId, me.id)))
        .where(and(within(messages.conversationId, ids), ne(messages.senderId, me.id), isNull(messages.deletedAt), sql`${messages.createdAt} > ${conversationMembers.lastReadAt}`))
        .groupBy(messages.conversationId),
    ])
    return c.json<Conversation[]>(mine.map(({ conversation: v }) => {
      const last = latest.find((l) => l.conversationId === v.id)
      return {
        id: v.id, kind: v.kind, withMemberId: v.kind === 'direct' ? v.pairKey.split(':').find((x) => x !== me.id) ?? null : null,
        lastMessage: last ? { body: last.body, senderId: last.senderId, createdAt: last.createdAt!, deleted: !!last.deletedAt } : null,
        unread: unread.find((u) => u.conversationId === v.id)?.n ?? 0,
      }
    }).sort((a, b) => Number(b.kind === 'family') - Number(a.kind === 'family') || (b.lastMessage?.createdAt ?? 0) - (a.lastMessage?.createdAt ?? 0)))
  })
  .post('/direct', async (c) => {
    const { db, family, me } = c.var
    const { memberId } = await body(c, z.object({ memberId: f.id }))
    const [other] = await db.select({ id: familyMembers.id }).from(familyMembers).where(and(eq(familyMembers.id, memberId), eq(familyMembers.familyId, family.id), eq(familyMembers.state, 'active')))
    if (!other || memberId === me.id) throw new ApiError(400, 'Choose another person who has joined the family.')
    const pairKey = [me.id, memberId].sort().join(':')
    await db.insert(conversations).values({ familyId: family.id, kind: 'direct', pairKey }).onConflictDoNothing()
    const [v] = await db.select({ id: conversations.id }).from(conversations).where(and(eq(conversations.familyId, family.id), eq(conversations.pairKey, pairKey)))
    await db.insert(conversationMembers).values([me.id, memberId].map((id) => ({ conversationId: v!.id, memberId: id }))).onConflictDoNothing()
    return c.json({ id: v!.id })
  })
  .get('/:id', async (c) => {
    const { conversation } = await join(c)
    const { db } = c.var
    const before = Number(c.req.query('before')) || Number.MAX_SAFE_INTEGER
    const rows = await db.select().from(messages).where(and(eq(messages.conversationId, conversation.id), lt(messages.createdAt, before))).orderBy(desc(messages.createdAt)).limit(51)
    const page = rows.slice(0, 50).reverse()
    const [reactions, people] = await Promise.all([
      page.length ? db.select().from(messageReactions).where(within(messageReactions.messageId, page.map((m) => m.id))) : [],
      peopleIn(c, conversation.id),
    ])
    return c.json<Thread>({
      messages: page.map((m): Message => ({ id: m.id, clientId: m.clientId, senderId: m.senderId, body: m.body, createdAt: m.createdAt, deleted: !!m.deletedAt, reactions: group(reactions.filter((r) => r.messageId === m.id)) })),
      hasMore: rows.length > 50, readBy: people,
    })
  })
  .post('/:id', async (c) => {
    const { db, me, family } = c.var
    const { conversation } = await join(c)
    await limit(db, `message:${me.id}`, 60, 60)
    const v = await body(c, z.object({ body: f.text(4000), clientId: z.string().min(8).max(64) }))
    // Strictly after the previous message, so order and paging never depend on ties.
    const now = Math.max(Date.now(), (conversation.lastMessageAt ?? 0) + 1)
    const [row] = await db.insert(messages).values({ conversationId: conversation.id, senderId: me.id, body: v.body, clientId: v.clientId, createdAt: now }).onConflictDoNothing().returning({ id: messages.id })
    if (!row) return c.json({ ok: true })
    await db.batch([
      db.update(conversations).set({ lastMessageAt: now }).where(eq(conversations.id, conversation.id)),
      db.update(conversationMembers).set({ lastReadAt: now }).where(and(eq(conversationMembers.conversationId, conversation.id), eq(conversationMembers.memberId, me.id))),
    ])
    const people = (await peopleIn(c, conversation.id)).map((p) => p.memberId)
    tell(c, people, {
      type: 'message', title: conversation.kind === 'family' ? `${firstName(me.name)} in ${family.name}` : firstName(me.name), body: v.body.slice(0, 140),
      link: `/messages/${conversation.id}`, key: `conversation:${conversation.id}`, refresh: true,
    })
    changed(c, ['messages'], people)
    return c.json({ id: row.id })
  })
  .put('/:id/read', async (c) => {
    const { db, me } = c.var
    const { conversation, lastReadAt } = await join(c)
    // Only up to what was actually on screen, so a message arriving meanwhile stays unread.
    const { upTo } = await body(c, z.object({ upTo: z.number().int().positive() }))
    const at = Math.min(upTo, conversation.lastMessageAt ?? 0)
    if (at > lastReadAt) {
      await db.batch([
        db.update(conversationMembers).set({ lastReadAt: at }).where(and(eq(conversationMembers.conversationId, conversation.id), eq(conversationMembers.memberId, me.id), lt(conversationMembers.lastReadAt, at))),
        db.update(notifications).set({ readAt: Date.now() }).where(and(eq(notifications.memberId, me.id), eq(notifications.dedupeKey, `conversation:${conversation.id}`), isNull(notifications.readAt))),
      ])
      changed(c, ['messages'], (await peopleIn(c, conversation.id)).map((p) => p.memberId))
      changed(c, ['notifications'], [me.id])
    }
    return c.json({ ok: true })
  })
  .put('/:id/:message/reaction', async (c) => {
    const { db, me } = c.var
    const { conversation } = await join(c)
    const v = await body(c, emoji)
    const [m] = await db.select({ id: messages.id }).from(messages).where(and(eq(messages.id, c.req.param('message')), eq(messages.conversationId, conversation.id), isNull(messages.deletedAt)))
    if (!m) throw notFound()
    const key = { messageId: m.id, memberId: me.id, emoji: v.emoji }
    if (v.on) await db.insert(messageReactions).values(key).onConflictDoNothing()
    else await db.delete(messageReactions).where(and(eq(messageReactions.messageId, m.id), eq(messageReactions.memberId, me.id), eq(messageReactions.emoji, v.emoji)))
    changed(c, ['messages'], (await peopleIn(c, conversation.id)).map((p) => p.memberId))
    return c.json({ ok: true })
  })
  .delete('/:id/:message', async (c) => {
    const { conversation } = await join(c)
    // The text itself is erased, not just hidden.
    const [m] = await c.var.db.update(messages).set({ body: '', deletedAt: Date.now() })
      .where(and(eq(messages.id, c.req.param('message')), eq(messages.conversationId, conversation.id), eq(messages.senderId, c.var.me.id))).returning({ id: messages.id })
    if (!m) throw notFound()
    changed(c, ['messages'], (await peopleIn(c, conversation.id)).map((p) => p.memberId))
    return c.json({ ok: true })
  })

export async function listPosts(c: Ctx, options: { pinnedOnly?: boolean; before?: number } = {}): Promise<Post[]> {
  const { db, family, me } = c.var
  const base = and(eq(posts.familyId, family.id), isNull(posts.deletedAt))
  const [pinned, recent] = await db.batch([
    db.select().from(posts).where(and(base, sql`${posts.pinnedAt} is not null`)).orderBy(desc(posts.pinnedAt)).limit(options.pinnedOnly ? 1 : 20),
    db.select().from(posts).where(and(base, isNull(posts.pinnedAt), lt(posts.createdAt, options.before ?? Number.MAX_SAFE_INTEGER))).orderBy(desc(posts.createdAt)).limit(options.pinnedOnly ? 0 : 20),
  ])
  const rows = [...(options.before ? [] : pinned), ...recent]
  if (!rows.length) return []
  const ids = rows.map((p) => p.id)
  const [images, reactions, comments] = await db.batch([
    db.select({ id: media.id, parentId: media.parentId }).from(media).where(and(within(media.parentId, ids), eq(media.kind, 'post'))).orderBy(asc(media.createdAt)),
    db.select().from(postReactions).where(within(postReactions.postId, ids)),
    db.select().from(postComments).where(within(postComments.postId, ids)).orderBy(asc(postComments.createdAt)),
  ])
  return rows.map((p) => ({
    id: p.id, authorId: p.authorId, title: p.title, body: p.body, pinned: !!p.pinnedAt, createdAt: p.createdAt,
    images: images.filter((i) => i.parentId === p.id).map((i) => i.id), reactions: group(reactions.filter((r) => r.postId === p.id)),
    comments: comments.filter((x) => x.postId === p.id).map((x) => ({ id: x.id, authorId: x.authorId, body: x.body, createdAt: x.createdAt })),
    canEdit: p.authorId === me.id,
  }))
}

async function loadPost(c: Ctx) {
  const [p] = await c.var.db.select().from(posts).where(and(eq(posts.id, c.req.param('id')!), eq(posts.familyId, c.var.family.id), isNull(posts.deletedAt)))
  if (!p) throw notFound()
  return p
}

export const postRoutes = new Hono<AppEnv>()
  .get('/', async (c) => c.json(await listPosts(c, { before: Number(c.req.query('before')) || undefined })))
  .post('/', async (c) => {
    need(c, 'posts.create')
    const { db, me, family } = c.var
    const v = await body(c, z.object({ title: f.optional(120), body: f.text(5000), images: f.ids.pipe(z.array(z.string()).max(6)) }))
    const id = crypto.randomUUID()
    await claimMedia(c, v.images, 'post', id)
    await db.insert(posts).values({ id, familyId: family.id, authorId: me.id, title: v.title, body: v.body })
    tell(c, await everyone(c), { type: 'announcement', title: v.title ?? `${firstName(me.name)} shared an announcement`, body: v.body.slice(0, 140), link: '/family/announcements', key: `post:${id}` })
    changed(c, ['posts'])
    return c.json({ id })
  })
  .put('/:id', async (c) => {
    const p = await loadPost(c)
    if (p.authorId !== c.var.me.id) throw forbidden()
    await c.var.db.update(posts).set(await body(c, z.object({ title: f.optional(120), body: f.text(5000) }))).where(eq(posts.id, p.id))
    changed(c, ['posts'])
    return c.json({ ok: true })
  })
  .put('/:id/pin', async (c) => {
    need(c, 'posts.manage')
    const p = await loadPost(c)
    const { pinned } = await body(c, z.object({ pinned: z.boolean() }))
    await c.var.db.update(posts).set({ pinnedAt: pinned ? Date.now() : null }).where(eq(posts.id, p.id))
    changed(c, ['posts'])
    return c.json({ ok: true })
  })
  .delete('/:id', async (c) => {
    const p = await loadPost(c)
    if (p.authorId !== c.var.me.id) need(c, 'posts.manage')
    const { db, env } = { db: c.var.db, env: c.env }
    await db.update(posts).set({ deletedAt: Date.now() }).where(eq(posts.id, p.id))
    const files = await db.select({ id: media.id }).from(media).where(and(eq(media.parentId, p.id), eq(media.kind, 'post')))
    await removeMedia(env, db, files.map((x) => x.id))
    changed(c, ['posts'])
    return c.json({ ok: true })
  })
  .put('/:id/reaction', async (c) => {
    const p = await loadPost(c)
    const v = await body(c, emoji)
    const { db, me } = c.var
    if (v.on) await db.insert(postReactions).values({ postId: p.id, memberId: me.id, emoji: v.emoji }).onConflictDoNothing()
    else await db.delete(postReactions).where(and(eq(postReactions.postId, p.id), eq(postReactions.memberId, me.id), eq(postReactions.emoji, v.emoji)))
    changed(c, ['posts'])
    return c.json({ ok: true })
  })
  .post('/:id/comments', async (c) => {
    const p = await loadPost(c)
    const { db, me } = c.var
    await limit(db, `comment:${me.id}`, 30, 60)
    const v = await body(c, z.object({ body: f.text(2000) }))
    const id = crypto.randomUUID()
    await db.insert(postComments).values({ id, postId: p.id, authorId: me.id, body: v.body })
    tell(c, [p.authorId], { type: 'announcement', title: `${firstName(me.name)} commented on your announcement`, body: v.body, link: '/family/announcements', key: `post-comment:${id}` })
    changed(c, ['posts'])
    return c.json({ id })
  })
  .delete('/:id/comments/:comment', async (c) => {
    const p = await loadPost(c)
    const { db, me, permissions } = c.var
    const [x] = await db.select().from(postComments).where(and(eq(postComments.id, c.req.param('comment')), eq(postComments.postId, p.id)))
    if (!x) throw notFound()
    if (x.authorId !== me.id && !permissions.has('posts.manage')) throw forbidden()
    await db.delete(postComments).where(eq(postComments.id, x.id))
    changed(c, ['posts'])
    return c.json({ ok: true })
  })

export const notificationRoutes = new Hono<AppEnv>()
  .get('/', async (c) => c.json(await c.var.db.select({
    id: notifications.id, type: notifications.type, title: notifications.title, body: notifications.body, link: notifications.link, readAt: notifications.readAt, createdAt: notifications.createdAt,
  }).from(notifications).where(eq(notifications.memberId, c.var.me.id)).orderBy(desc(notifications.createdAt)).limit(60)))
  .put('/read', async (c) => {
    const { ids } = await body(c, z.object({ ids: z.array(f.id).max(60).nullable() }))
    const { db, me } = c.var
    await db.update(notifications).set({ readAt: Date.now() }).where(and(eq(notifications.memberId, me.id), isNull(notifications.readAt), ids ? inArray(notifications.id, ids.length ? ids : ['']) : undefined))
    changed(c, ['notifications'], [me.id])
    return c.json({ ok: true })
  })
