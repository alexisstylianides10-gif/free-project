import { SELF } from 'cloudflare:test'
import type { Me } from '@shared/types'
import type { Role } from '@shared/permissions'

export const ORIGIN = 'http://kinora.test'
export const PASSWORD = 'correct horse battery'
let n = 0
export const uniqueEmail = () => `person${++n}-${crypto.randomUUID().slice(0, 8)}@example.com`

export class Client {
  cookies = new Map<string, string>()
  email = ''
  constructor(readonly ip = `10.0.${Math.floor(Math.random() * 250)}.${++n % 250}`) {}

  async raw(method: string, path: string, body?: BodyInit | null, headers: Record<string, string> = {}) {
    const res = await SELF.fetch(ORIGIN + path, {
      method, body, redirect: 'manual',
      headers: { origin: ORIGIN, 'cf-connecting-ip': this.ip, cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '), ...headers },
    })
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';')
      const at = pair!.indexOf('=')
      this.cookies.set(pair!.slice(0, at), pair!.slice(at + 1))
    }
    return res
  }
  async call<T = any>(method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> {
    const res = await this.raw(method, `/api${path}`, body === undefined ? null : JSON.stringify(body), body === undefined ? {} : { 'content-type': 'application/json' })
    const text = await res.text()
    return { status: res.status, data: text ? JSON.parse(text) : null }
  }
  /** Expects success. */
  async ok<T = any>(method: string, path: string, body?: unknown): Promise<T> {
    const r = await this.call<T>(method, path, body)
    if (r.status >= 300) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(r.data)}`)
    return r.data
  }
  async me() {
    const me = await this.ok<Me>('GET', '/me')
    return me.session!
  }
  signIn(password = PASSWORD) {
    return this.call('POST', '/auth/sign-in/email', { email: this.email, password })
  }
  async upload(kind: string, bytes: Uint8Array<ArrayBuffer>, type: string) {
    const res = await this.raw('POST', `/api/media?kind=${kind}&name=test`, bytes, { 'content-type': type, 'content-length': String(bytes.length) })
    return { status: res.status, data: (await res.json()) as { id: string; error?: string } }
  }
}

export async function lastEmail(to: string) {
  const res = await SELF.fetch(`${ORIGIN}/api/dev/outbox`)
  const all = (await res.json()) as { to: string; subject: string; action?: { url: string } }[]
  return all.find((m) => m.to === to)
}
export async function verify(client: Client) {
  const url = new URL((await lastEmail(client.email))!.action!.url)
  return client.raw('GET', url.pathname + url.search)
}

export async function newFamily(name = 'Testfamily') {
  const admin = new Client()
  admin.email = uniqueEmail()
  await admin.ok('POST', '/register/family', { familyName: name, name: 'Ada Admin', email: admin.email, password: PASSWORD, timezone: 'Europe/Nicosia', currency: 'EUR' })
  await verify(admin)
  return admin
}
export async function addMember(admin: Client, name: string, role: Role) {
  const { code, memberId } = await admin.ok('POST', '/admin/members', { name, role, email: null })
  const client = new Client()
  client.email = uniqueEmail()
  await client.ok('POST', '/register/join', { code, email: client.email, password: PASSWORD })
  await verify(client)
  return Object.assign(client, { id: memberId as string, code: code as string })
}

export const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))
export const event = (over: object = {}) => ({
  title: 'Dinner', description: null, location: 'Home', category: 'family', visibility: 'family', allDay: false,
  startAt: Date.parse('2027-03-01T17:00:00Z'), endAt: Date.parse('2027-03-01T19:00:00Z'), startDate: null, endDate: null,
  timezone: 'Europe/Nicosia', repeat: 'none', repeatInterval: 1, repeatUntil: null, attendees: [], reminders: [], ...over,
})
