import { sql } from 'drizzle-orm'
import type { Context } from 'hono'
import { rateLimits } from '../db/schema'
import { ApiError, type Db } from './context'

/** No 0/O, 1/I/L or U: codes get read out over the phone. */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ'

/** Ten random characters, about 49 bits. Guessing is also rate limited and codes expire. */
export function newInviteCode() {
  let out = ''
  while (out.length < 10) {
    for (const byte of crypto.getRandomValues(new Uint8Array(16))) {
      if (byte < 240 && out.length < 10) out += ALPHABET[byte % 30]
    }
  }
  return `KIN-${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8)}`
}

/** Forgives spaces, missing dashes, lower case and a missing prefix. Returns null when it cannot be a code. */
export function normaliseCode(input: string) {
  const raw = input.toUpperCase().replace(/[^A-Z0-9]/g, '')
  const core = raw.length === 13 && raw.startsWith('KIN') ? raw.slice(3) : raw
  return core.length === 10 && [...core].every((ch) => ALPHABET.includes(ch)) ? core : null
}

export async function hashCode(env: Env, core: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(`invite:${env.BETTER_AUTH_SECRET}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return Buffer.from(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(core))).toString('hex')
}

/** One household shares an IPv6 /64, so limits apply to that. */
export function clientIp(c: Context) {
  const ip = c.req.header('cf-connecting-ip') ?? 'local'
  return ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip
}

/** Fixed-window limit counted in one atomic statement. */
export async function limit(db: Db, key: string, max: number, seconds: number) {
  const now = Date.now()
  const [row] = await db.insert(rateLimits).values({ key, count: 1, resetAt: now + seconds * 1000 })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${rateLimits.resetAt} <= ${now} then 1 else ${rateLimits.count} + 1 end`,
        resetAt: sql`case when ${rateLimits.resetAt} <= ${now} then ${now + seconds * 1000} else ${rateLimits.resetAt} end`,
      },
    }).returning()
  if (row && row.count > max) {
    const wait = Math.max(1, Math.ceil((row.resetAt - now) / 1000))
    throw new ApiError(429, `Too many attempts. Try again in ${wait < 90 ? 'a minute' : `${Math.ceil(wait / 60)} minutes`}.`, wait)
  }
}
