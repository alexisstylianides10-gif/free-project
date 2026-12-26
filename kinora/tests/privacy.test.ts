import { beforeAll, describe, expect, it } from 'vitest'
import type { CalendarEvent, Conversation, FinanceMonth, Thread } from '@shared/types'
import { Client, PNG, addMember, event, newFamily } from './helpers'

type Person = Client & { id: string }
let admin: Client, adminId: string, bea: Person, cy: Person, outsider: Client
const march = '/events?from=2027-03-01&to=2027-03-31&zone=Europe/Nicosia'
const expense = (paidBy: string, over: object = {}) => ({ title: 'Gift', amount: 5000, category: 'gifts', date: '2027-03-10', notes: null, paidBy, visibility: 'family', shares: [], ...over })
const memory = (mediaId: string, visibility: string) => ({ mediaIds: [mediaId], caption: null, takenOn: '2026-08-01', albumId: null, visibility })
const trip = (participants: string[]) => ({ title: 'Rome', destination: 'Rome', startDate: '2027-05-01', endDate: '2027-05-05', participants, transport: null, flight: 'CY123', accommodation: null, notes: null })

beforeAll(async () => {
  admin = await newFamily('Inside')
  adminId = (await admin.me()).member.id
  bea = await addMember(admin, 'Bea', 'adult')
  cy = await addMember(admin, 'Cy', 'adult')
  outsider = await newFamily('Outside')
}, 60_000)

describe('people inside one family', () => {
  it('keeps direct messages from everyone else, including administrators', async () => {
    const { id } = await bea.ok('POST', '/conversations/direct', { memberId: cy.id })
    expect((await cy.ok('POST', '/conversations/direct', { memberId: bea.id })).id).toBe(id)
    const sent = await bea.ok('POST', `/conversations/${id}`, { body: 'surprise party', clientId: 'client-id-1' })
    for (const c of [admin, outsider]) {
      expect((await c.call('GET', `/conversations/${id}`)).status).toBe(404)
      expect((await c.call('POST', `/conversations/${id}`, { body: 'hi', clientId: 'client-id-2' })).status).toBe(404)
      expect((await c.call('PUT', `/conversations/${id}/${sent.id}/reaction`, { emoji: '👍', on: true })).status).toBe(404)
      expect((await c.call('DELETE', `/conversations/${id}/${sent.id}`)).status).toBe(404)
      expect(JSON.stringify(await c.ok('GET', '/conversations'))).not.toContain('surprise')
      expect(JSON.stringify(await c.ok('GET', '/notifications'))).not.toContain('surprise')
      expect(JSON.stringify(await c.ok('GET', '/dashboard'))).not.toContain('surprise')
    }
  })

  it('tracks unread and read state, and never posts a retry twice', async () => {
    const find = async (c: Client) => (await c.ok<Conversation[]>('GET', '/conversations')).find((x) => x.kind === 'direct')!
    const { id, unread } = await find(cy)
    expect(unread).toBe(1)
    await bea.ok('POST', `/conversations/${id}`, { body: 'surprise party', clientId: 'client-id-1' })
    const thread = await cy.ok<Thread>('GET', `/conversations/${id}`)
    expect(thread.messages).toHaveLength(1)
    await cy.ok('PUT', `/conversations/${id}/read`, { upTo: thread.messages[0]!.createdAt })
    expect((await find(cy)).unread).toBe(0)
    expect((await bea.ok<Thread>('GET', `/conversations/${id}`)).readBy.find((r) => r.memberId === cy.id)!.lastReadAt).toBeGreaterThan(0)
    // Someone else's message cannot be deleted, your own can, and its text is gone.
    expect((await cy.call('DELETE', `/conversations/${id}/${thread.messages[0]!.id}`)).status).toBe(404)
    await bea.ok('DELETE', `/conversations/${id}/${thread.messages[0]!.id}`)
    expect((await cy.ok<Thread>('GET', `/conversations/${id}`)).messages[0]).toMatchObject({ deleted: true, body: '' })
  })

  it('shows busy events without details and private ones not at all', async () => {
    const busy = await bea.ok('POST', '/events', event({ title: 'Job interview', location: 'Acme', visibility: 'busy' }))
    const secret = await bea.ok('POST', '/events', event({ title: 'Doctor', visibility: 'private', attendees: [cy.id] }))
    const seen = await admin.ok<CalendarEvent[]>('GET', march)
    expect(seen.find((e) => e.id === busy.id)).toMatchObject({ title: 'Busy', location: null, masked: true, canEdit: false })
    expect(JSON.stringify(seen)).not.toMatch(/interview|Acme|Doctor/)
    expect((await admin.call('PUT', `/events/${secret.id}`, event())).status).toBe(404)
    expect((await admin.call('DELETE', `/events/${busy.id}`)).status).toBe(404)
    expect((await admin.call('PUT', `/events/${secret.id}/reminders`, { reminders: [10] })).status).toBe(404)
    expect(JSON.stringify(await cy.ok('GET', march))).toContain('Doctor')
    expect(JSON.stringify(await bea.ok('GET', march))).toContain('Job interview')
  })

  it('stops a helper from taking over a shared event', async () => {
    const { id } = await admin.ok('POST', '/events', event({ title: 'Shared' }))
    expect((await bea.call('PUT', `/events/${id}`, event({ visibility: 'private' }))).status).toBe(403)
    expect((await bea.call('PUT', `/events/${id}`, event({ title: 'Renamed' }))).status).toBe(200)
  })

  it('keeps restricted expenses to the people in them', async () => {
    const { id } = await bea.ok('POST', '/finances/expenses', expense(bea.id, { title: 'Secret loan', visibility: 'restricted', shares: [{ memberId: bea.id, amount: 2000 }, { memberId: cy.id, amount: 3000 }] }))
    const view = await admin.ok<FinanceMonth>('GET', '/finances?month=2027-03')
    expect(view.total).toBe(0)
    expect(view.owed).toEqual([])
    expect(view.trend.every((t) => t.total === 0)).toBe(true)
    for (const [method, path, data] of [['PUT', '', expense(adminId)], ['DELETE', '', undefined], ['PUT', `/shares/${cy.id}`, { settled: true }]] as const) {
      expect((await admin.call(method, `/finances/expenses/${id}${path}`, data)).status).toBe(404)
    }
    const mine = await cy.ok<FinanceMonth>('GET', '/finances?month=2027-03')
    expect(mine.owed).toEqual([{ from: cy.id, to: bea.id, amount: 3000 }])
    await cy.ok('PUT', `/finances/expenses/${id}/shares/${cy.id}`, { settled: true })
    expect((await bea.ok<FinanceMonth>('GET', '/finances?month=2027-03')).owed).toEqual([])
  })

  it('rejects shares that do not add up', async () => {
    const r = await bea.call('POST', '/finances/expenses', expense(bea.id, { shares: [{ memberId: cy.id, amount: 1 }] }))
    expect(r).toMatchObject({ status: 400, data: { error: 'The shares must add up to the total.' } })
  })

  it('respects what each person chose to hide on their profile', async () => {
    await bea.ok('PATCH', '/profile', { name: 'Bea', birthday: '1999-03-15', occupation: 'Student', location: 'Leeds', phone: '99123456', about: null, livesAway: true, hidden: ['birthday', 'phone'], imageId: null })
    const seen = (await admin.me()).members.find((m) => m.id === bea.id)!
    expect(seen).toMatchObject({ birthday: null, phone: null, occupation: 'Student', location: 'Leeds' })
    expect(JSON.stringify(await admin.ok('GET', march))).not.toContain('birthday')
    expect(JSON.stringify(await admin.ok('GET', '/admin'))).not.toMatch(/99123456|1999-03-15/)
  })

  it('serves private memories only to their owner', async () => {
    const mine = await bea.upload('memory', PNG, 'image/png')
    const shared = await bea.upload('memory', PNG, 'image/png')
    expect((await cy.raw('GET', `/api/media/${mine.data.id}`)).status).toBe(404)
    await bea.ok('POST', '/memories', memory(mine.data.id, 'private'))
    await bea.ok('POST', '/memories', memory(shared.data.id, 'family'))
    expect((await admin.raw('GET', `/api/media/${mine.data.id}`)).status).toBe(404)
    expect((await bea.raw('GET', `/api/media/${mine.data.id}`)).status).toBe(200)
    const res = await cy.raw('GET', `/api/media/${shared.data.id}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toContain('private')
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG)
    const part = await cy.raw('GET', `/api/media/${shared.data.id}`, null, { range: 'bytes=0-3' })
    expect([part.status, part.headers.get('content-range')]).toEqual([206, `bytes 0-3/${PNG.length}`])
    expect((await admin.ok('GET', '/memories')).items).toHaveLength(1)
  })

  it('opens travel documents only to travellers', async () => {
    const { id } = await bea.ok('POST', '/trips', trip([bea.id]))
    const file = await bea.upload('document', new TextEncoder().encode('%PDF-1.4 passport'), 'application/pdf')
    await bea.ok('POST', `/trips/${id}/documents`, { mediaId: file.data.id, label: 'Passport' })
    expect((await admin.ok('GET', `/trips/${id}`)).documents).toBeNull()
    expect((await admin.raw('GET', `/api/media/${file.data.id}`)).status).toBe(404)
    // An administrator cannot add themselves to the trip to get at them.
    expect((await admin.call('PUT', `/trips/${id}`, trip([bea.id, adminId]))).status).toBe(403)
    const res = await bea.raw('GET', `/api/media/${file.data.id}`)
    expect(res.headers.get('content-disposition')).toMatch(/^attachment/)
  })

  it('refuses disguised files and files uploaded by others', async () => {
    const html = new TextEncoder().encode('<script>alert(1)</script>')
    expect((await bea.upload('memory', html, 'image/png')).status).toBe(415)
    expect((await bea.upload('memory', html, 'text/html')).status).toBe(415)
    expect((await bea.upload('memory', html, 'image/svg+xml')).status).toBe(415)
    const file = await bea.upload('memory', PNG, 'image/png')
    expect((await cy.call('POST', '/memories', memory(file.data.id, 'family'))).status).toBe(400)
  })

  it('lets only the traveller change a Coming Home visit', async () => {
    const visit = { fromLocation: 'Leeds', arrivalDate: '2027-12-20', returnDate: '2028-01-05', travelInfo: null, notes: null }
    const { id } = await bea.ok('POST', '/visits', visit)
    expect((await admin.call('PUT', `/visits/${id}`, visit)).status).toBe(403)
    expect(await admin.ok('GET', '/visits')).toHaveLength(1)
  })
})

describe('another family', () => {
  it('cannot read, change or refer to anything here', async () => {
    const task = await admin.ok('POST', '/tasks', { title: 'Inside task', description: null, priority: 'normal', dueDate: null, repeat: 'none', assigneeId: null })
    const list = await admin.ok('POST', '/shopping', { name: 'Inside list', assigneeId: null })
    const item = await admin.ok('POST', `/shopping/${list.id}/items`, { name: 'Milk', quantity: null })
    const post = await admin.ok('POST', '/posts', { title: null, body: 'Inside post', images: [] })
    const ev = await admin.ok('POST', '/events', event({ title: 'Inside event' }))
    const tr = await admin.ok('POST', '/trips', trip([]))
    const ex = await admin.ok('POST', '/finances/expenses', expense(adminId))
    const album = await admin.ok('POST', '/memories/albums', { title: 'Inside album', description: null, date: null })
    const attempts: [string, string, unknown?][] = [
      ['PUT', `/tasks/${task.id}/done`, { done: true }], ['DELETE', `/tasks/${task.id}`], ['GET', `/tasks/${task.id}/comments`],
      ['DELETE', `/shopping/${list.id}`], ['POST', `/shopping/${list.id}/items`, { name: 'x', quantity: null }], ['DELETE', `/shopping/items/${item.id}`],
      ['POST', `/posts/${post.id}/comments`, { body: 'x' }], ['DELETE', `/posts/${post.id}`], ['PUT', `/posts/${post.id}/pin`, { pinned: true }],
      ['DELETE', `/events/${ev.id}`], ['PUT', `/events/${ev.id}`, event()], ['GET', `/trips/${tr.id}`], ['DELETE', `/trips/${tr.id}`],
      ['DELETE', `/finances/expenses/${ex.id}`], ['DELETE', `/memories/albums/${album.id}`], ['DELETE', `/admin/members/${bea.id}`],
      ['PATCH', `/admin/members/${bea.id}`, { role: 'admin', permissions: {} }], ['POST', `/admin/members/${bea.id}/invite`, { send: false }],
    ]
    for (const [method, path, data] of attempts) expect([path, (await outsider.call(method, path, data)).status]).toEqual([path, 404])
    for (const path of ['/dashboard', '/tasks', '/shopping', '/posts', '/trips', '/visits', '/memories', '/memories/albums', '/finances?month=2027-03', march, '/admin', '/me']) {
      expect(JSON.stringify(await outsider.ok('GET', path))).not.toMatch(/Inside|"Bea"/)
    }
    expect((await outsider.call('POST', '/events', event({ attendees: [bea.id] }))).status).toBe(400)
    expect((await outsider.call('POST', '/finances/expenses', expense(bea.id))).status).toBe(400)
    expect((await outsider.call('POST', '/conversations/direct', { memberId: bea.id })).status).toBe(400)
  })
})
