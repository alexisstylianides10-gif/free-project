import { eq } from 'drizzle-orm'
import { pushSubscriptions } from '../db/schema'
import { type Db, log, within } from './context'

/** Browser vendors' push services. Anything else is refused, so an endpoint cannot point at other servers. */
const HOSTS = ['fcm.googleapis.com', '.push.services.mozilla.com', '.push.apple.com', '.notify.windows.com']
export function isPushEndpoint(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.port && HOSTS.some((h) => (h.startsWith('.') ? url.hostname.endsWith(h) : url.hostname === h))
  } catch {
    return false
  }
}

const b64 = (data: ArrayBuffer | string) => Buffer.from(data as string).toString('base64url')
export const pushConfigured = (env: Env) => !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT)

async function vapidHeader(env: Env, audience: string) {
  const pub = Buffer.from(env.VAPID_PUBLIC_KEY, 'base64url')
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', d: env.VAPID_PRIVATE_KEY, x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33, 65).toString('base64url') },
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'],
  )
  const input = `${b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))}.${b64(JSON.stringify({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT }))}`
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(input))
  return `vapid t=${input}.${b64(signature)}, k=${env.VAPID_PUBLIC_KEY}`
}

/**
 * Sends an empty wake-up. The service worker then loads the notification from Kinora itself,
 * so family content never passes through Google, Apple, Mozilla or Microsoft.
 */
export async function pushTo(env: Env, db: Db, memberIds: string[]) {
  if (!pushConfigured(env) || !memberIds.length) return
  const subs = await db.select().from(pushSubscriptions).where(within(pushSubscriptions.memberId, memberIds))
  await Promise.allSettled(subs.map(async ({ endpoint }) => {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { authorization: await vapidHeader(env, new URL(endpoint).origin), ttl: '86400', urgency: 'normal', 'content-length': '0' },
    })
    await res.body?.cancel()
    if (res.status === 404 || res.status === 410) await db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint))
    else if (!res.ok) log('error', 'push rejected', { status: res.status })
  }))
}
