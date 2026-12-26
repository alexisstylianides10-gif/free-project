import { env, runInDurableObject } from 'cloudflare:test'
import { beforeAll, describe, expect, it } from 'vitest'
import type { AppNotification, CalendarEvent, Dashboard, ShoppingList, Task } from '@shared/types'
import { today, zonedToUtc } from '@shared/dates'
import { runScheduled } from '../worker/lib/scheduled'
import { exports } from 'cloudflare:workers'
import type { FamilyHub } from '../worker/lib/realtime'
import { isPushEndpoint } from '../worker/lib/push'
import { Client, ORIGIN, PNG, addMember, event, newFamily } from './helpers'

let admin: Client, bea: Client & { id: string }
const notices = (c: Client) => c.ok<AppNotification[]>('GET', '/notifications')
const until = async (check: () => Promise<boolean>) => {
  for (let i = 0; i < 40; i++) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 50))
  }
  throw new Error('Timed out waiting')
}
beforeAll(async () => {
  admin = await newFamily('Features')
  bea = await addMember(admin, 'Bea', 'adult')
}, 60_000)

describe('features', () => {
  it('repeats events, removes one occurrence and answers invitations', async () => {
    const { id } = await admin.ok('POST', '/events', event({ title: 'Weekly', repeat: 'weekly', attendees: [bea.id] }))
    const list = async () => (await bea.ok<CalendarEvent[]>('GET', '/events?from=2027-03-01&to=2027-03-31&zone=Europe/Nicosia')).filter((e) => e.id === id)
    expect(await list()).toHaveLength(5)
    await admin.ok('DELETE', `/events/${id}?only=2027-03-08`)
    expect((await list()).map((e) => e.key)).toEqual(['2027-03-01', '2027-03-15', '2027-03-22', '2027-03-29'])
    await bea.ok('PUT', `/events/${id}/response`, { response: 'yes' })
    expect((await list())[0]!.attendees).toEqual([{ memberId: bea.id, response: 'yes' }])
    expect((await bea.call('POST', '/events', event({ endAt: 1000 }))).data.error).toBe('The event cannot end before it starts.')
  })

  it('creates one follow-up when a repeating task is finished, and undoes it', async () => {
    const due = today('Europe/Nicosia')
    const { id } = await admin.ok('POST', '/tasks', { title: 'Bins', description: null, priority: 'high', dueDate: due, repeat: 'weekly', assigneeId: bea.id })
    await Promise.all([bea.call('PUT', `/tasks/${id}/done`, { done: true }), bea.call('PUT', `/tasks/${id}/done`, { done: true })])
    const bins = async () => (await bea.ok<Task[]>('GET', '/tasks')).filter((t) => t.title === 'Bins')
    expect(await bins()).toHaveLength(2)
    expect((await bins()).find((t) => !t.completedAt)!.dueDate! > due).toBe(true)
    await bea.ok('PUT', `/tasks/${id}/done`, { done: false })
    expect(await bins()).toHaveLength(1)
    await until(async () => (await notices(bea)).some((n) => n.body === 'Bins'))
  })

  it('shares shopping lists', async () => {
    const { id } = await admin.ok('POST', '/shopping', { name: 'Groceries', assigneeId: bea.id })
    const { id: item } = await bea.ok('POST', `/shopping/${id}/items`, { name: 'Halloumi', quantity: '2' })
    await admin.ok('PUT', `/shopping/items/${item}/purchased`, { purchased: true })
    const find = async () => (await bea.ok<ShoppingList[]>('GET', '/shopping')).find((l) => l.id === id)!
    expect((await find()).items[0]).toMatchObject({ name: 'Halloumi', purchasedAt: expect.any(Number) })
    await bea.ok('DELETE', `/shopping/${id}/purchased`)
    expect((await find()).items).toEqual([])
  })

  it('publishes announcements with pictures, comments, reactions and pins', async () => {
    const image = await admin.upload('post', PNG, 'image/png')
    const { id } = await admin.ok('POST', '/posts', { title: 'Holiday', body: 'Confirmed!', images: [image.data.id] })
    await bea.ok('POST', `/posts/${id}/comments`, { body: 'Yes!' })
    await bea.ok('PUT', `/posts/${id}/reaction`, { emoji: '🎉', on: true })
    await admin.ok('PUT', `/posts/${id}/pin`, { pinned: true })
    expect((await bea.call('PUT', `/posts/${id}/pin`, { pinned: false })).status).toBe(403)
    const [post] = await bea.ok('GET', '/posts')
    expect(post).toMatchObject({ pinned: true, images: [image.data.id], reactions: [{ emoji: '🎉', memberIds: [bea.id] }], comments: [{ body: 'Yes!' }] })
    expect((await bea.ok<Dashboard>('GET', '/dashboard')).pinned!.id).toBe(id)
    await admin.ok('DELETE', `/posts/${id}`)
    expect((await env.MEDIA.list()).objects.some((o) => o.key.endsWith(image.data.id))).toBe(false)
  })

  it('tells open apps that something changed, without saying what', async () => {
    const res = await bea.raw('GET', '/api/live', null, { upgrade: 'websocket' })
    expect(res.status).toBe(101)
    const ws = res.webSocket!
    const got: string[] = []
    ws.accept()
    ws.addEventListener('message', (e) => got.push(String(e.data)))
    await admin.ok('POST', '/posts', { title: null, body: 'Live words', images: [] })
    await until(async () => got.some((g) => g.includes('posts')))
    expect(got.join()).not.toContain('Live words')
    let closed = 0
    ws.addEventListener('close', (e) => {
      closed = e.code
    })
    const stub: unknown = (exports as any).FamilyHub.getByName((await admin.me()).family.id)
    await (runInDurableObject as any)(stub, (hub: FamilyHub) => hub.disconnect(bea.id))
    await until(async () => closed === 4001)
  })

  it('sends each reminder once, only to people who asked', async () => {
    const start = Date.parse('2027-04-10T15:00:00Z')
    await admin.ok('POST', '/events', event({ title: 'Flight', startAt: start, endAt: start + 3_600_000, reminders: [30], attendees: [bea.id] }))
    const count = async (c: Client) => (await notices(c)).filter((n) => n.title === 'Flight' && n.body?.startsWith('Starts in 30')).length
    await runScheduled(env, start - 40 * 60_000)
    expect(await count(admin)).toBe(0)
    await runScheduled(env, start - 29 * 60_000)
    await runScheduled(env, start - 24 * 60_000)
    expect([await count(admin), await count(bea)]).toEqual([1, 0])
  })

  it('announces birthdays and arrivals each morning, respecting preferences', async () => {
    await bea.ok('PATCH', '/profile', { name: 'Bea', birthday: '1999-05-20', occupation: null, location: null, phone: null, about: null, livesAway: true, hidden: [], imageId: null })
    await bea.ok('POST', '/visits', { fromLocation: 'Leeds', arrivalDate: '2027-05-21', returnDate: null, travelInfo: null, notes: null })
    const nine = zonedToUtc('2027-05-20', '09:05', 'Europe/Nicosia')
    await runScheduled(env, nine)
    await runScheduled(env, nine + 300_000)
    const titles = (await notices(admin)).map((n) => n.title)
    expect(titles.filter((t) => t.includes('birthday'))).toHaveLength(1)
    expect(titles).toContain('Bea comes home tomorrow')
    const off = { app: false, push: false }, on = { app: true, push: true }
    await admin.ok('PUT', '/preferences', { weekStart: 1, notifications: { message: off, event: on, task: on, announcement: on, birthday: on, travel: on, visit: on, finance: on } })
    const [chat] = await bea.ok('GET', '/conversations')
    await bea.ok('POST', `/conversations/${chat.id}`, { body: 'quiet', clientId: 'client-quiet' })
    await until(async () => (await admin.me()).unread.messages === 1)
    expect((await notices(admin)).some((n) => n.type === 'message')).toBe(false)
  })

  it('only accepts real push services', async () => {
    expect(isPushEndpoint('https://fcm.googleapis.com/fcm/send/abc')).toBe(true)
    expect(isPushEndpoint('https://web.push.apple.com/abc')).toBe(true)
    for (const bad of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.com/x', 'https://127.0.0.1/', 'https://evilpush.apple.com/x']) expect(isPushEndpoint(bad)).toBe(false)
  })

  it('answers malformed requests politely', async () => {
    for (const path of ['/tasks', '/events', '/posts', '/visits', '/trips']) {
      const res = await admin.raw('POST', `/api${path}`, '{nope', { 'content-type': 'application/json' })
      expect([path, res.status]).toEqual([path, 400])
    }
    expect((await admin.call('GET', '/events?from=2027-01-01&to=2099-01-01')).status).toBe(400)
    expect((await admin.call('POST', '/assistant', { question: 'x', zone: 'UTC' })).status).toBe(501)
    expect((await new Client().raw('GET', '/api/nothing')).headers.get('cache-control')).toBe('no-store')
    expect(ORIGIN).toContain('kinora')
  })

  // Last on purpose: it moves the clock past everyone's session.
  it('clears out files nobody attached', async () => {
    const { data } = await admin.upload('memory', PNG, 'image/png')
    await env.DB.prepare('update media set created_at = 1 where id = ?').bind(data.id).run()
    await runScheduled(env, Date.parse('2027-06-01T12:00:00Z'))
    expect((await env.MEDIA.list()).objects.some((o) => o.key.endsWith(data.id))).toBe(false)
  })
})
