import { env } from 'cloudflare:test'
import { beforeAll, describe, expect, it } from 'vitest'
import { Client, ORIGIN, PASSWORD, addMember, event, lastEmail, newFamily, uniqueEmail, verify } from './helpers'

describe('accounts and invitations', () => {
  let admin: Client
  beforeAll(async () => {
    admin = await newFamily('Andreou')
  })

  it('creates a family with its creator as administrator', async () => {
    const me = await admin.me()
    expect(me.family.name).toBe('Andreou')
    expect(me.member.role).toBe('admin')
    expect(me.permissions).toContain('family.admin')
  })

  it('requires a verified email before sign-in', async () => {
    const c = new Client()
    c.email = uniqueEmail()
    await c.ok('POST', '/register/family', { familyName: 'X', name: 'Y', email: c.email, password: PASSWORD, timezone: 'UTC', currency: 'EUR' })
    expect((await c.signIn()).status).toBe(403)
    expect((await c.call('GET', '/me')).status).toBe(401)
    await verify(c)
    expect((await c.call('GET', '/me')).status).toBe(200)
  })

  it('takes someone from code to member, and never accepts the code again', async () => {
    const { code, memberId } = await admin.ok('POST', '/admin/members', { name: 'Alex Test', role: 'member', email: null })
    expect(code).toMatch(/^KIN-[2-9A-Z]{4}-[2-9A-Z]{4}-[2-9A-Z]{2}$/)
    const c = new Client()
    c.email = uniqueEmail()
    expect(await c.ok('POST', '/invitations/check', { code: code.toLowerCase().replaceAll('-', ' ') })).toMatchObject({ familyName: 'Andreou', memberName: 'Alex Test', role: 'member' })
    await c.ok('POST', '/register/join', { code, email: c.email, password: PASSWORD, role: 'admin' })
    expect((await verify(c)).headers.get('location')).toContain('/verified')
    const me = await c.me()
    expect(me.member).toMatchObject({ id: memberId, role: 'member', name: 'Alex Test' })
    expect(me.permissions).not.toContain('family.admin')
    expect((await new Client().call('POST', '/invitations/check', { code })).status).toBe(404)
    expect((await new Client().call('POST', '/register/join', { code, email: uniqueEmail(), password: PASSWORD })).status).toBe(404)
  })

  it('lets only one of two people registered with the same code in', async () => {
    const { code } = await admin.ok('POST', '/admin/members', { name: 'Race', role: 'adult', email: null })
    const [a, b] = [new Client(), new Client()]
    for (const c of [a, b]) {
      c.email = uniqueEmail()
      await c.ok('POST', '/register/join', { code, email: c.email, password: PASSWORD })
    }
    await Promise.all([verify(a), verify(b)])
    const sessions = await Promise.all([a, b].map(async (c) => (await c.ok('GET', '/me')).session))
    expect(sessions.filter(Boolean)).toHaveLength(1)
  })

  it('stores no plaintext code or password', async () => {
    const { code } = await admin.ok('POST', '/admin/members', { name: 'Secret', role: 'member', email: null })
    const dump = JSON.stringify([
      (await env.DB.prepare('select * from family_invitations').all()).results,
      (await env.DB.prepare('select * from audit_logs').all()).results,
      (await env.DB.prepare('select * from accounts').all()).results,
    ])
    expect(dump).not.toContain(code)
    expect(dump).not.toContain(code.replace(/^KIN-|-/g, ''))
    expect(dump).not.toContain(PASSWORD)
  })

  it('rejects revoked, replaced and expired codes', async () => {
    const one = await admin.ok('POST', '/admin/members', { name: 'Late', role: 'member', email: null })
    const two = await admin.ok('POST', `/admin/members/${one.memberId}/invite`, { send: false })
    expect((await new Client().call('POST', '/invitations/check', { code: one.code })).status).toBe(404)
    expect((await new Client().call('POST', '/invitations/check', { code: two.code })).status).toBe(200)
    await env.DB.prepare('update family_invitations set expires_at = 1 where member_id = ? and revoked_at is null').bind(one.memberId).run()
    expect((await new Client().call('POST', '/invitations/check', { code: two.code })).status).toBe(404)
    const three = await admin.ok('POST', `/admin/members/${one.memberId}/invite`, { send: false })
    await admin.ok('POST', `/admin/members/${one.memberId}/revoke`)
    expect((await new Client().call('POST', '/invitations/check', { code: three.code })).status).toBe(404)
  })

  it('does not let a revoked code complete a registration already in progress', async () => {
    const { code, memberId } = await admin.ok('POST', '/admin/members', { name: 'Halfway', role: 'member', email: null })
    const c = new Client()
    c.email = uniqueEmail()
    await c.ok('POST', '/register/join', { code, email: c.email, password: PASSWORD })
    await admin.ok('POST', `/admin/members/${memberId}/revoke`)
    await verify(c)
    expect((await c.ok('GET', '/me')).session).toBeNull()
  })

  it('blocks guessing codes', async () => {
    const c = new Client()
    const results = []
    for (let i = 0; i < 14; i++) results.push((await c.call('POST', '/invitations/check', { code: 'KIN-2222-2222-22' })).status)
    expect(results.slice(0, 12).every((s) => s === 404)).toBe(true)
    expect(results.slice(12)).toEqual([429, 429])
  })

  it('blocks password guessing against one account from many addresses', async () => {
    const statuses = []
    for (let i = 0; i < 17; i++) {
      const c = new Client(`192.0.2.${i}`)
      c.email = admin.email
      statuses.push((await c.signIn('wrong password here')).status)
    }
    expect(statuses[0]).toBe(401)
    expect(statuses.at(-1)).toBe(429)
  })

  it('does not reveal whether an email is registered', async () => {
    const c = new Client()
    const existing = await c.call('POST', '/register/family', { familyName: 'Copy', name: 'C', email: admin.email, password: PASSWORD, timezone: 'UTC', currency: 'EUR' })
    expect(existing).toEqual({ status: 200, data: { ok: true } })
    expect((await lastEmail(admin.email))!.subject).toContain('already have')
    expect((await admin.me()).family.name).toBe('Andreou')
  })

  it('lets an existing account without a family join by code', async () => {
    const m = await addMember(admin, 'Leaver', 'adult')
    await m.ok('POST', '/leave')
    expect((await m.ok('GET', '/me')).session).toBeNull()
    expect((await m.call('GET', '/events?from=2027-01-01&to=2027-01-31')).status).toBe(403)
    const { code } = await admin.ok('POST', `/admin/members/${m.id}/invite`, { send: false })
    await m.ok('POST', '/invitations/accept', { code })
    expect((await m.me()).member.id).toBe(m.id)
  })

  it('refuses requests from other sites and unknown auth endpoints', async () => {
    const body = JSON.stringify({ status: 'x' })
    const headers = { 'content-type': 'application/json' }
    expect((await admin.raw('PUT', '/api/status', body, { ...headers, origin: 'https://evil.example' })).status).toBe(403)
    expect((await admin.raw('PUT', '/api/status', body, { ...headers, origin: '' })).status).toBe(403)
    expect((await admin.raw('GET', '/api/live', null, { upgrade: 'websocket', origin: 'https://evil.example' })).status).toBe(403)
    expect((await admin.call('POST', '/auth/sign-up/email', { email: uniqueEmail(), password: PASSWORD, name: 'x' })).status).toBe(404)
    expect((await admin.call('POST', '/auth/update-user', { name: 'x' })).status).toBe(404)
  })

  it('resets a password and signs out every other device', async () => {
    const m = await addMember(admin, 'Forgetful', 'member')
    await m.ok('POST', '/auth/request-password-reset', { email: m.email })
    const url = new URL((await lastEmail(m.email))!.action!.url)
    expect(url.origin).toBe(ORIGIN)
    const fresh = new Client()
    fresh.email = m.email
    await fresh.ok('POST', '/auth/reset-password', { token: decodeURIComponent(url.hash.slice(7)), newPassword: 'a brand new password' })
    expect((await m.call('GET', '/me')).status).toBe(401)
    expect((await fresh.signIn()).status).toBe(401)
    expect((await fresh.signIn('a brand new password')).status).toBe(200)
  })
})

describe('roles', () => {
  let admin: Client, adult: Client & { id: string }, member: Client & { id: string }
  beforeAll(async () => {
    admin = await newFamily()
    adult = await addMember(admin, 'Bea Adult', 'adult')
    member = await addMember(admin, 'Cy Member', 'member')
  })

  it('keeps administration to administrators', async () => {
    for (const c of [adult, member]) {
      expect((await c.call('GET', '/admin')).status).toBe(403)
      expect((await c.call('POST', '/admin/members', { name: 'X', role: 'admin', email: null })).status).toBe(403)
      expect((await c.call('PATCH', `/admin/members/${c.id}`, { role: 'admin', permissions: {} })).status).toBe(403)
      expect((await c.call('PATCH', '/profile', { name: 'X', role: 'admin', birthday: null, livesAway: false, hidden: [], imageId: null })).status).toBe(200)
    }
    expect((await adult.me()).member.role).toBe('adult')
  })

  it('applies role defaults and per-person permissions at once', async () => {
    const task = { title: 'T', description: null, priority: 'normal', dueDate: null, repeat: 'none', assigneeId: null }
    expect((await member.call('POST', '/tasks', task)).status).toBe(403)
    expect((await member.call('GET', '/finances?month=2027-01')).status).toBe(403)
    await admin.ok('PATCH', `/admin/members/${member.id}`, { role: 'member', permissions: { 'tasks.create': true, 'events.create': false } })
    expect((await member.call('POST', '/tasks', task)).status).toBe(200)
    expect((await member.call('POST', '/events', event())).status).toBe(403)
    await admin.ok('PATCH', `/admin/members/${member.id}`, { role: 'member', permissions: {} })
  })

  it('never leaves a family without an administrator', async () => {
    const id = (await admin.me()).member.id
    expect((await admin.call('PATCH', `/admin/members/${id}`, { role: 'member', permissions: {} })).status).toBe(409)
    expect((await admin.call('POST', '/leave')).status).toBe(409)
  })

  it('ends access immediately when someone is removed', async () => {
    const m = await addMember(admin, 'Gone', 'adult')
    await m.ok('GET', '/conversations')
    await admin.ok('DELETE', `/admin/members/${m.id}`)
    for (const path of ['/conversations', '/dashboard', '/posts', '/events?from=2027-01-01&to=2027-01-02']) expect((await m.call('GET', path)).status).toBe(403)
  })
})
