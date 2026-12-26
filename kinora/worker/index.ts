import { and, eq, lt, or, isNull } from 'drizzle-orm'
import { Hono } from 'hono'
import { effectivePermissions } from '@shared/permissions'
import { assistantRoutes } from './assistant'
import { families, familyMembers } from './db/schema'
import { createAuth } from './lib/auth'
import { ApiError, type AppEnv, createDb, log } from './lib/context'
import { outbox } from './lib/email'
import { hub } from './lib/realtime'
import { runScheduled } from './lib/scheduled'
import { clientIp, limit } from './lib/security'
import { accountRoutes, profileRoutes, publicRoutes } from './routes/account'
import { adminRoutes } from './routes/admin'
import { calendarRoutes } from './routes/calendar'
import { messageRoutes, notificationRoutes, postRoutes } from './routes/communication'
import { dashboardRoutes } from './routes/dashboard'
import { financeRoutes } from './routes/finances'
import { mediaRoutes, publicMedia } from './routes/media'
import { memoryRoutes } from './routes/memories'
import { shoppingRoutes, taskRoutes } from './routes/tasks'
import { tripRoutes, visitRoutes } from './routes/travel'

export { FamilyHub } from './lib/realtime'

const app = new Hono<AppEnv>().basePath('/api')

app.onError((e, c) => {
  if (e instanceof ApiError) {
    if (e.retryAfter) c.header('retry-after', String(e.retryAfter))
    return c.json({ error: e.message }, e.status)
  }
  log('error', 'request failed', { method: c.req.method, path: c.req.path, error: String(e), cause: String((e as Error).cause ?? ''), stack: (e as Error).stack })
  return c.json({ error: 'Something went wrong. Please try again.' }, 500)
})
app.notFound((c) => c.json({ error: 'Not found.' }, 404))

app.use(async (c, next) => {
  if (!c.env.BETTER_AUTH_SECRET || c.env.BETTER_AUTH_SECRET.length < 32) throw new ApiError(503, 'Kinora is not configured yet: BETTER_AUTH_SECRET is missing.')
  // Requests that change anything, and live connections, must come from this site's own pages.
  const changes = !['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) || c.req.header('upgrade') === 'websocket'
  if (changes && c.req.header('origin') !== new URL(c.req.url).origin) throw new ApiError(403, 'This request came from another site.')
  c.set('db', createDb(c.env))
  await next()
  if (c.res.status === 101) return
  c.res.headers.set('x-content-type-options', 'nosniff')
  c.res.headers.set('referrer-policy', 'no-referrer')
  if (!c.res.headers.has('cache-control')) c.res.headers.set('cache-control', 'no-store')
})

app.get('/health', (c) => c.json({ ok: true }))
app.get('/dev/outbox', (c) => (c.env.ENVIRONMENT === 'development' ? c.json(outbox) : c.json({ error: 'Not found.' }, 404)))

/* Better Auth. Only the endpoints Kinora uses are reachable. */
const AUTH_LIMITS: Record<string, [max: number, seconds: number]> = {
  '/sign-in/email': [15, 900],
  '/request-password-reset': [6, 3600],
  '/reset-password': [10, 3600],
  '/send-verification-email': [6, 3600],
  '/verify-email': [30, 3600],
  '/change-password': [10, 3600],
  '/sign-out': [60, 3600],
  '/list-sessions': [120, 3600],
  '/revoke-other-sessions': [20, 3600],
}
app.on(['GET', 'POST'], '/auth/*', async (c) => {
  const path = c.req.path.replace('/api/auth', '')
  const rule = Object.hasOwn(AUTH_LIMITS, path) ? AUTH_LIMITS[path] : undefined
  if (!rule) return c.json({ error: 'Not found.' }, 404)
  await limit(c.var.db, `auth:${path}:${clientIp(c)}`, ...rule)
  if (c.req.method === 'POST' && ['/sign-in/email', '/request-password-reset', '/send-verification-email'].includes(path)) {
    const input = (await c.req.raw.clone().json().catch(() => null)) as { email?: unknown } | null
    if (typeof input?.email === 'string') await limit(c.var.db, `auth:${path}:${input.email.toLowerCase().slice(0, 254)}`, ...rule)
  }
  return createAuth(c.env, c.var.db, c.req.url, (p) => c.executionCtx.waitUntil(p)).handler(c.req.raw)
})

app.route('/', publicRoutes)
app.route('/', publicMedia)

/* Everything below needs a signed-in, verified account. */
app.use(async (c, next) => {
  const { db } = c.var
  const auth = createAuth(c.env, db, c.req.url, (p) => c.executionCtx.waitUntil(p))
  const found = await auth.api.getSession({ headers: c.req.raw.headers, returnHeaders: true })
  const session = found.response
  if (!session?.user.emailVerified) throw new ApiError(401, 'Please sign in.')
  c.set('user', session.user)
  const [row] = await db.select({ me: familyMembers, family: families }).from(familyMembers).innerJoin(families, eq(families.id, familyMembers.familyId))
    .where(and(eq(familyMembers.userId, session.user.id), eq(familyMembers.state, 'active')))
  if (row) {
    c.set('me', row.me)
    c.set('family', row.family)
    c.set('permissions', new Set(effectivePermissions(row.me.role, row.me.permissions)))
    const stale = Date.now() - 600_000
    if ((row.me.lastSeenAt ?? 0) < stale) {
      c.executionCtx.waitUntil(db.update(familyMembers).set({ lastSeenAt: Date.now() }).where(and(eq(familyMembers.id, row.me.id), or(isNull(familyMembers.lastSeenAt), lt(familyMembers.lastSeenAt, stale)))))
    }
  }
  await next()
  // Passes on the renewed session cookie.
  if (c.res.status !== 101) for (const cookie of found.headers.getSetCookie()) c.res.headers.append('set-cookie', cookie)
})
app.route('/', accountRoutes)

/* Everything below needs an active family membership. */
app.use(async (c, next) => {
  if (!c.var.me) throw new ApiError(403, 'You are not part of a family yet.')
  await next()
})
app.get('/live', (c) => {
  if (c.req.header('upgrade') !== 'websocket') throw new ApiError(400, 'Expected a live connection.')
  const headers = new Headers(c.req.raw.headers)
  headers.set('x-kinora-member', c.var.me.id)
  headers.delete('cookie')
  return hub(c.var.family.id).fetch(new Request(c.req.raw.url, { headers }))
})
app.route('/', profileRoutes)
app.route('/dashboard', dashboardRoutes)
app.route('/admin', adminRoutes)
app.route('/media', mediaRoutes)
app.route('/events', calendarRoutes)
app.route('/tasks', taskRoutes)
app.route('/shopping', shoppingRoutes)
app.route('/conversations', messageRoutes)
app.route('/posts', postRoutes)
app.route('/notifications', notificationRoutes)
app.route('/trips', tripRoutes)
app.route('/visits', visitRoutes)
app.route('/finances', financeRoutes)
app.route('/memories', memoryRoutes)
app.route('/assistant', assistantRoutes)

export default {
  fetch: app.fetch,
  async scheduled(event, env) {
    await runScheduled(env, event.scheduledTime)
  },
} satisfies ExportedHandler<Env>
