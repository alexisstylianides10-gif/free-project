import { and, eq, isNull, or, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { DOCUMENT_MAX, DOCUMENT_TYPES, IMAGE_MAX, IMAGE_TYPES, VIDEO_MAX, VIDEO_TYPES } from '@shared/constants'
import type { Permission } from '@shared/permissions'
import { type MediaKind, families, media, memories, posts, tripDocuments, tripParticipants, trips } from '../db/schema'
import { type AppEnv, ApiError, type Ctx, type Db, forbidden, notFound, within } from '../lib/context'
import { clientIp, limit } from '../lib/security'

/** Total stored per family. R2's free allowance is 10 GB. */
const FAMILY_QUOTA = 8 * 1024 ** 3
const KINDS: Record<MediaKind, { types: string[]; permission?: Permission }> = {
  avatar: { types: IMAGE_TYPES },
  family: { types: IMAGE_TYPES, permission: 'family.admin' },
  post: { types: IMAGE_TYPES, permission: 'posts.create' },
  memory: { types: [...IMAGE_TYPES, ...VIDEO_TYPES], permission: 'memories.upload' },
  document: { types: DOCUMENT_TYPES },
}

/** Checks the file's own signature, because the declared type can be anything. */
export function matchesType(head: Uint8Array, type: string) {
  const ascii = (from: number, to: number) => String.fromCharCode(...head.subarray(from, to))
  switch (type) {
    case 'image/jpeg': return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff
    case 'image/png': return ascii(1, 4) === 'PNG' && head[0] === 0x89
    case 'image/gif': return ascii(0, 4) === 'GIF8'
    case 'image/webp': return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP'
    case 'application/pdf': return ascii(0, 5) === '%PDF-'
    case 'video/webm': return head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3
    case 'video/mp4':
    case 'video/quicktime': return ['ftyp', 'moov', 'mdat', 'wide', 'free'].includes(ascii(4, 8))
    default: return false
  }
}

async function store(c: Ctx, key: string, type: string, max: number) {
  const size = Number(c.req.header('content-length'))
  if (!size || !c.req.raw.body) throw new ApiError(400, 'The file is empty.')
  if (size > max) throw new ApiError(413, `This file is too large. The limit is ${Math.round(max / 1024 / 1024)} MB.`)
  // Streamed to R2, never held in memory.
  const { readable, writable } = new FixedLengthStream(size)
  const pump = c.req.raw.body.pipeTo(writable)
  const [object] = await Promise.all([c.env.MEDIA.put(key, readable, { httpMetadata: { contentType: type } }), pump])
  const head = await c.env.MEDIA.get(key, { range: { offset: 0, length: Math.min(16, size) } })
  if (!object || !head || !matchesType(new Uint8Array(await head.arrayBuffer()), type)) {
    await c.env.MEDIA.delete(key)
    throw new ApiError(415, 'This file does not look like a supported photo, video or document.')
  }
  return object.size
}

/** Attaches fresh uploads to their post, memory, trip or profile. Only the uploader's own unattached files qualify. */
export async function claimMedia(c: Ctx, ids: string[], kind: MediaKind, parentId: string) {
  if (!ids.length) return
  const rows = await c.var.db.update(media).set({ parentId })
    .where(and(within(media.id, ids), eq(media.familyId, c.var.family.id), eq(media.ownerId, c.var.me.id), eq(media.kind, kind), isNull(media.parentId)))
    .returning({ id: media.id })
  if (rows.length !== new Set(ids).size) throw new ApiError(400, 'One of the files could not be used. Upload it again.')
}

export async function removeMedia(env: Env, db: Db, ids: string[]) {
  if (!ids.length) return
  const rows = await db.select({ id: media.id, key: media.key }).from(media).where(within(media.id, ids))
  const keys = rows.flatMap((r) => [r.key, `${r.key}/thumb`])
  for (let i = 0; i < keys.length; i += 1000) await env.MEDIA.delete(keys.slice(i, i + 1000))
  await db.delete(media).where(within(media.id, rows.map((r) => r.id)))
}

/** Whether this person may open the file, decided by what it is attached to. */
async function canOpen(c: Ctx, file: typeof media.$inferSelect) {
  const { db, me, family } = c.var
  if (!file.parentId) return file.ownerId === me.id
  switch (file.kind) {
    case 'avatar':
    case 'family':
      return true
    case 'post': {
      const [row] = await db.select({ id: posts.id }).from(posts).where(and(eq(posts.id, file.parentId), eq(posts.familyId, family.id), isNull(posts.deletedAt)))
      return !!row
    }
    case 'memory': {
      const [row] = await db.select({ id: memories.id }).from(memories)
        .where(and(eq(memories.mediaId, file.id), eq(memories.familyId, family.id), or(eq(memories.visibility, 'family'), eq(memories.uploadedBy, me.id))))
      return !!row
    }
    case 'document': {
      const [row] = await db.select({ id: tripDocuments.id }).from(tripDocuments).innerJoin(trips, eq(trips.id, tripDocuments.tripId))
        .where(and(eq(tripDocuments.mediaId, file.id), eq(trips.familyId, family.id), isNull(trips.deletedAt), or(
          eq(tripDocuments.uploadedBy, me.id),
          sql`exists (select 1 from ${tripParticipants} where ${tripParticipants.tripId} = ${trips.id} and ${tripParticipants.memberId} = ${me.id})`)))
      return !!row
    }
  }
}

const SAFE = { 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox", 'cross-origin-resource-policy': 'same-origin' }

async function serve(c: Ctx, file: typeof media.$inferSelect, thumb: boolean) {
  const key = thumb && file.hasThumb ? `${file.key}/thumb` : file.key
  const object = await c.env.MEDIA.get(key, { range: c.req.raw.headers, onlyIf: c.req.raw.headers })
  if (!object) throw notFound()
  const headers = new Headers({
    ...SAFE, etag: object.httpEtag, 'accept-ranges': 'bytes',
    'content-type': thumb && file.hasThumb ? 'image/jpeg' : file.contentType,
    // Kept by this browser only, and rechecked so that access ends when permission does.
    'cache-control': 'private, no-cache',
    'content-disposition': `${file.kind === 'document' ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16)}`)}`,
  })
  if (!('body' in object)) return new Response(null, { status: 304, headers })
  const range = object.range as { offset?: number; length?: number; suffix?: number } | undefined
  if (c.req.header('range') && range) {
    const offset = range.suffix !== undefined ? Math.max(0, object.size - range.suffix) : range.offset ?? 0
    const length = range.suffix !== undefined ? object.size - offset : range.length ?? object.size - offset
    headers.set('content-range', `bytes ${offset}-${offset + length - 1}/${object.size}`)
    headers.set('content-length', String(length))
    return new Response(object.body, { status: 206, headers })
  }
  headers.set('content-length', String(object.size))
  return new Response(object.body, { headers })
}

/** A family picture shown to someone holding a valid invitation, before they have an account. The id is only revealed by a valid code. */
export const publicMedia = new Hono<AppEnv>().get('/media/invite/:id', async (c) => {
  await limit(c.var.db, `invite-image:${clientIp(c)}`, 60, 900)
  const [row] = await c.var.db.select({ file: media }).from(media)
    .innerJoin(families, eq(families.imageId, media.id)).where(and(eq(media.id, c.req.param('id')), eq(media.kind, 'family')))
  if (!row) throw notFound()
  return serve(c, row.file, true)
})

export const mediaRoutes = new Hono<AppEnv>()
  .post('/', async (c) => {
    const { db, family, me } = c.var
    const kind = c.req.query('kind') as MediaKind
    const rule = Object.hasOwn(KINDS, kind) ? KINDS[kind] : undefined
    const type = (c.req.header('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
    if (!rule) throw new ApiError(400, 'Unknown upload type.')
    if (rule.permission && !c.var.permissions.has(rule.permission)) throw forbidden()
    if (!rule.types.includes(type)) throw new ApiError(415, kind === 'document' ? 'Upload a PDF or a photo.' : 'This file type is not supported. Use JPEG, PNG, WebP, GIF, MP4, MOV or WebM.')
    await limit(db, `upload:${me.id}`, 300, 3600)
    const [used] = await db.select({ total: sql<number>`coalesce(sum(${media.size}), 0)` }).from(media).where(eq(media.familyId, family.id))
    if ((used?.total ?? 0) + Number(c.req.header('content-length') ?? 0) > FAMILY_QUOTA) throw new ApiError(413, 'Your family has used all of its storage. Remove some files first.')
    const id = crypto.randomUUID()
    const key = `${family.id}/${id}`
    const max = VIDEO_TYPES.includes(type) ? VIDEO_MAX : kind === 'document' ? DOCUMENT_MAX : IMAGE_MAX
    const size = await store(c, key, type, max)
    const name = (c.req.query('name') ?? 'file').replace(/[\p{Cc}/\\]/gu, '').slice(0, 150) || 'file'
    await db.insert(media).values({ id, familyId: family.id, ownerId: me.id, kind, key, contentType: type, size, name })
    return c.json({ id })
  })
  .put('/:id/thumb', async (c) => {
    const { db, me } = c.var
    const [file] = await db.select().from(media).where(and(eq(media.id, c.req.param('id')), eq(media.ownerId, me.id), isNull(media.parentId)))
    if (!file) throw notFound()
    await store(c, `${file.key}/thumb`, 'image/jpeg', 1024 * 1024)
    await db.update(media).set({ hasThumb: true }).where(eq(media.id, file.id))
    return c.json({ ok: true })
  })
  .get('/:id', async (c) => {
    const [file] = await c.var.db.select().from(media).where(and(eq(media.id, c.req.param('id')), eq(media.familyId, c.var.family.id)))
    if (!file || !(await canOpen(c, file))) throw notFound()
    return serve(c, file, c.req.query('size') === 'thumb')
  })
