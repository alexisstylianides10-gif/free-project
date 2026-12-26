import { and, desc, eq, isNull, or, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import type { Album, Memory } from '@shared/types'
import { albums, media, memories } from '../db/schema'
import { type AppEnv, ApiError, type Ctx, body, f, firstName, forbidden, need, notFound } from '../lib/context'
import { everyone, tell } from '../lib/notify'
import { changed } from '../lib/realtime'
import { claimMedia, removeMedia } from './media'

const visible = (c: Ctx) => and(eq(memories.familyId, c.var.family.id), or(eq(memories.visibility, 'family'), eq(memories.uploadedBy, c.var.me.id)))
const canEdit = (c: Ctx, m: { uploadedBy: string; visibility: string }) => m.uploadedBy === c.var.me.id || (m.visibility === 'family' && c.var.permissions.has('memories.manage'))

async function checkAlbum(c: Ctx, id: string | null) {
  if (!id) return
  const [a] = await c.var.db.select({ id: albums.id }).from(albums).where(and(eq(albums.id, id), eq(albums.familyId, c.var.family.id), isNull(albums.deletedAt)))
  if (!a) throw new ApiError(400, 'That album no longer exists.')
}

const fields = { caption: f.optional(500), takenOn: f.date, albumId: f.id.nullable(), visibility: z.enum(['family', 'private']) }

export const memoryRoutes = new Hono<AppEnv>()
  .get('/', async (c) => {
    const { db } = c.var
    const { year, album, before } = c.req.query()
    const offset = Math.max(0, Number(before) || 0)
    const [years, rows] = await db.batch([
      db.select({ year: sql<string>`substr(${memories.takenOn}, 1, 4)`, count: sql<number>`count(*)` }).from(memories).where(visible(c)).groupBy(sql`1`).orderBy(sql`1 desc`),
      db.select({ memory: memories, contentType: media.contentType, hasThumb: media.hasThumb }).from(memories).innerJoin(media, eq(media.id, memories.mediaId))
        .where(and(visible(c), year && /^\d{4}$/.test(year) ? sql`substr(${memories.takenOn}, 1, 4) = ${year}` : undefined, album ? eq(memories.albumId, album) : undefined))
        .orderBy(desc(memories.takenOn), desc(memories.createdAt), desc(memories.id)).limit(61).offset(offset),
    ])
    return c.json({
      years, hasMore: rows.length > 60,
      items: rows.slice(0, 60).map(({ memory: m, contentType, hasThumb }): Memory => ({
        id: m.id, mediaId: m.mediaId, video: contentType.startsWith('video/'), hasThumb, caption: m.caption, takenOn: m.takenOn, albumId: m.albumId,
        visibility: m.visibility, uploadedBy: m.uploadedBy, canEdit: canEdit(c, m),
      })),
    })
  })
  .post('/', async (c) => {
    need(c, 'memories.upload')
    const { db, family, me } = c.var
    const v = await body(c, z.object({ ...fields, mediaIds: z.array(f.id).min(1).max(50) }))
    await checkAlbum(c, v.albumId)
    const { mediaIds, ...rest } = v
    const batch = crypto.randomUUID()
    await claimMedia(c, mediaIds, 'memory', batch)
    const [first, ...others] = mediaIds.map((mediaId) => db.insert(memories).values({ ...rest, mediaId, familyId: family.id, uploadedBy: me.id }))
    await db.batch([first!, ...others])
    if (v.visibility === 'family') {
      tell(c, await everyone(c), { type: 'announcement', title: `${firstName(me.name)} added ${mediaIds.length === 1 ? 'a memory' : `${mediaIds.length} memories`}`, body: v.caption, link: '/memories', key: `memories:${batch}` })
    }
    changed(c, ['memories'])
    return c.json({ ok: true })
  })
  .get('/albums', async (c) => {
    const { db, family, me, permissions } = c.var
    const shown = sql`m.album_id = ${albums.id} and (m.visibility = 'family' or m.uploaded_by = ${me.id})`
    const rows = await db.select({
      album: albums, count: sql<number>`(select count(*) from memories m where ${shown})`,
      coverId: sql<string | null>`(select m.media_id from memories m join media x on x.id = m.media_id where ${shown} and x.content_type like 'image/%' order by m.taken_on desc limit 1)`,
    }).from(albums).where(and(eq(albums.familyId, family.id), isNull(albums.deletedAt))).orderBy(sql`coalesce(${albums.date}, '') desc`, desc(albums.createdAt)).limit(200)
    return c.json<Album[]>(rows.map(({ album: a, count, coverId }) => ({
      id: a.id, title: a.title, description: a.description, date: a.date, createdBy: a.createdBy, count, coverId, canEdit: a.createdBy === me.id || permissions.has('memories.manage'),
    })))
  })
  .post('/albums', async (c) => {
    need(c, 'memories.upload')
    const id = crypto.randomUUID()
    await c.var.db.insert(albums).values({ ...(await body(c, z.object({ title: f.text(100), description: f.optional(500), date: f.date.nullable() }))), id, familyId: c.var.family.id, createdBy: c.var.me.id })
    changed(c, ['memories'])
    return c.json({ id })
  })
  .on(['PUT', 'DELETE'], '/albums/:id', async (c) => {
    const { db, family, me, permissions } = c.var
    const [a] = await db.select().from(albums).where(and(eq(albums.id, c.req.param('id')), eq(albums.familyId, family.id), isNull(albums.deletedAt)))
    if (!a) throw notFound()
    if (a.createdBy !== me.id && !permissions.has('memories.manage')) throw forbidden()
    if (c.req.method === 'PUT') {
      await db.update(albums).set(await body(c, z.object({ title: f.text(100), description: f.optional(500), date: f.date.nullable() }))).where(eq(albums.id, a.id))
    } else {
      // The photos stay in the library.
      await db.batch([db.update(memories).set({ albumId: null }).where(eq(memories.albumId, a.id)), db.update(albums).set({ deletedAt: Date.now() }).where(eq(albums.id, a.id))])
    }
    changed(c, ['memories'])
    return c.json({ ok: true })
  })
  .on(['PUT', 'DELETE'], '/:id', async (c) => {
    const { db, me } = c.var
    const [m] = await db.select().from(memories).where(and(eq(memories.id, c.req.param('id')), visible(c)))
    if (!m) throw notFound()
    if (!canEdit(c, m)) throw forbidden()
    if (c.req.method === 'PUT') {
      const v = await body(c, z.object(fields))
      if (m.uploadedBy !== me.id && v.visibility !== m.visibility) throw forbidden()
      await checkAlbum(c, v.albumId)
      await db.update(memories).set(v).where(eq(memories.id, m.id))
    } else {
      await db.delete(memories).where(eq(memories.id, m.id))
      await removeMedia(c.env, db, [m.mediaId])
    }
    changed(c, ['memories'])
    return c.json({ ok: true })
  })
