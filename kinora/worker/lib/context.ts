import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1'
import { type AnyColumn, type SQL, and, eq, inArray, ne, sql } from 'drizzle-orm'
import type { Context } from 'hono'
import { z } from 'zod'
import { isDate, isTimezone } from '@shared/dates'
import type { Permission } from '@shared/permissions'
import * as schema from '../db/schema'

export type Db = DrizzleD1Database<typeof schema>
export type MemberRow = typeof schema.familyMembers.$inferSelect
export type FamilyRow = typeof schema.families.$inferSelect

export const createDb = (env: Env): Db => drizzle(env.DB, { schema })

export type AppEnv = {
  Bindings: Env
  Variables: {
    db: Db
    user: { id: string; name: string; email: string; emailVerified: boolean }
    /** Both are read from the database on every request, never from the client. */
    me: MemberRow
    family: FamilyRow
    permissions: Set<Permission>
  }
}
export type Ctx = Context<AppEnv>

export class ApiError extends Error {
  constructor(readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 429 | 501 | 503, message: string, readonly retryAfter?: number) {
    super(message)
  }
}
export const notFound = () => new ApiError(404, 'This is no longer available.')
export const forbidden = () => new ApiError(403, 'You do not have permission to do this.')

export function need(c: Ctx, permission: Permission) {
  if (!c.var.permissions.has(permission)) throw forbidden()
}

export async function body<T extends z.ZodType>(c: Context, shape: T): Promise<z.output<T>> {
  const json = await c.req.json().catch(() => {
    throw new ApiError(400, 'The request could not be read.')
  })
  const result = shape.safeParse(json)
  if (!result.success) {
    const issue = result.error.issues[0]!
    const field = issue.path.join('.')
    throw new ApiError(400, issue.code === 'custom' ? issue.message : `${field ? `${field}: ` : ''}${issue.message}`)
  }
  return result.data
}

/** Common field shapes. Blank optional text becomes null. */
export const f = {
  text: (max: number) => z.string().trim().min(1).max(max),
  optional: (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null),
  id: z.string().min(1).max(64),
  ids: z.array(z.string().min(1).max(64)).max(50).transform((v) => [...new Set(v)]),
  date: z.string().refine(isDate, 'Enter a valid date.'),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  timezone: z.string().max(64).refine(isTimezone, 'Unknown time zone.'),
  email: z.email().max(254).transform((v) => v.toLowerCase()),
  repeat: z.enum(['none', 'daily', 'weekly', 'monthly', 'yearly']),
}

/** `IN (...)` that passes the list as one JSON parameter, because D1 allows only 100 parameters per query. */
export const within = (column: AnyColumn, values: string[]): SQL =>
  sql`${column} in (select value from json_each(${JSON.stringify(values)}))`

/** Confirms that every id is a current member of the caller's own family. */
export async function checkMembers(c: Ctx, ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((v): v is string => !!v))]
  if (!unique.length) return
  const m = schema.familyMembers
  const rows = await c.var.db.select({ id: m.id }).from(m)
    .where(and(eq(m.familyId, c.var.family.id), ne(m.state, 'removed'), inArray(m.id, unique)))
  if (rows.length !== unique.length) throw new ApiError(400, 'One of the people selected is not in this family.')
}

export const firstName = (name: string) => name.split(/\s+/)[0] ?? name

export async function audit(c: Ctx, action: string, detail?: string) {
  await c.var.db.insert(schema.auditLogs).values({ familyId: c.var.family.id, actorId: c.var.me.id, action, detail })
}

export function log(level: 'info' | 'error', message: string, data: Record<string, unknown> = {}) {
  console[level === 'error' ? 'error' : 'log'](JSON.stringify({ message, ...data }))
}
