import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { EXPENSE_CATEGORIES } from '@shared/constants'
import { addMonths } from '@shared/dates'
import type { Expense, FinanceMonth } from '@shared/types'
import { budgets, expenseShares, expenses } from '../db/schema'
import { type AppEnv, ApiError, type Ctx, body, checkMembers, f, firstName, forbidden, need, notFound, within } from '../lib/context'
import { tell } from '../lib/notify'
import { changed } from '../lib/realtime'

type Row = typeof expenses.$inferSelect

/** One rule for every read: restricted expenses belong to the people in them. Role is never considered. */
const visible = (c: Ctx) => and(eq(expenses.familyId, c.var.family.id), isNull(expenses.deletedAt), sql`(${expenses.visibility} = 'family'
  or ${expenses.createdBy} = ${c.var.me.id} or ${expenses.paidBy} = ${c.var.me.id}
  or exists (select 1 from ${expenseShares} where ${expenseShares.expenseId} = ${expenses.id} and ${expenseShares.memberId} = ${c.var.me.id}))`)
const canEdit = (c: Ctx, e: Row) => e.createdBy === c.var.me.id || (e.visibility === 'family' && c.var.permissions.has('finances.manage'))

const category = z.enum(Object.keys(EXPENSE_CATEGORIES) as [string, ...string[]])
const input = z.object({
  title: f.text(150), amount: z.number().int().positive().max(100_000_000), category, date: f.date, notes: f.optional(2000),
  paidBy: f.id, visibility: z.enum(['family', 'restricted']),
  shares: z.array(z.object({ memberId: f.id, amount: z.number().int().nonnegative() })).max(50),
}).superRefine((v, ctx) => {
  if (new Set(v.shares.map((s) => s.memberId)).size !== v.shares.length) ctx.addIssue({ code: 'custom', message: 'Someone is listed twice.' })
  if (v.shares.length && v.shares.reduce((n, s) => n + s.amount, 0) !== v.amount) ctx.addIssue({ code: 'custom', message: 'The shares must add up to the total.' })
})

async function load(c: Ctx) {
  const [e] = await c.var.db.select().from(expenses).where(and(eq(expenses.id, c.req.param('id')!), visible(c)))
  if (!e) throw notFound()
  return e
}

export const financeRoutes = new Hono<AppEnv>()
  .use(async (c, next) => {
    need(c, 'finances.view')
    await next()
  })
  .get('/', async (c) => {
    const { db, family, me } = c.var
    const month = c.req.query('month') ?? ''
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ApiError(400, 'Choose a valid month.')
    const first = `${month}-01`
    const [rows, limits, totals, open] = await db.batch([
      db.select().from(expenses).where(and(visible(c), sql`${expenses.date} >= ${first} and ${expenses.date} < ${addMonths(first, 1)}`)).orderBy(desc(expenses.date), desc(expenses.createdAt)).limit(1000),
      db.select().from(budgets).where(eq(budgets.familyId, family.id)),
      db.select({ month: sql<string>`substr(${expenses.date}, 1, 7)`, total: sql<number>`sum(${expenses.amount})` }).from(expenses)
        .where(and(visible(c), sql`${expenses.date} >= ${addMonths(first, -5)} and ${expenses.date} < ${addMonths(first, 1)}`)).groupBy(sql`1`),
      db.select({ from: expenseShares.memberId, to: expenses.paidBy, amount: sql<number>`sum(${expenseShares.amount})` }).from(expenseShares).innerJoin(expenses, eq(expenses.id, expenseShares.expenseId))
        .where(and(visible(c), isNull(expenseShares.settledAt), sql`${expenseShares.memberId} <> ${expenses.paidBy}`)).groupBy(expenseShares.memberId, expenses.paidBy),
    ])
    const shares = rows.length ? await db.select().from(expenseShares).where(within(expenseShares.expenseId, rows.map((r) => r.id))) : []
    const list: Expense[] = rows.map((e) => ({
      id: e.id, title: e.title, amount: e.amount, category: e.category, date: e.date, notes: e.notes, paidBy: e.paidBy, createdBy: e.createdBy, visibility: e.visibility,
      shares: shares.filter((s) => s.expenseId === e.id).map((s) => ({ memberId: s.memberId, amount: s.amount, settledAt: s.settledAt })), canEdit: canEdit(c, e),
    }))
    const spent = (key: string) => rows.filter((r) => r.category === key).reduce((n, r) => n + r.amount, 0)
    // Debts in both directions between two people cancel out.
    const owed: FinanceMonth['owed'] = []
    for (const o of open) {
      const back = open.find((x) => x.from === o.to && x.to === o.from)?.amount ?? 0
      if (o.amount > back) owed.push({ from: o.from, to: o.to, amount: o.amount - back })
    }
    return c.json<FinanceMonth>({
      month, expenses: list, total: rows.reduce((n, r) => n + r.amount, 0),
      byCategory: Object.keys(EXPENSE_CATEGORIES).map((key) => ({ category: key, amount: spent(key), budget: limits.find((b) => b.category === key)?.monthlyLimit ?? null }))
        .filter((x) => x.amount || x.budget).sort((a, b) => b.amount - a.amount),
      trend: Array.from({ length: 6 }, (_, i) => addMonths(first, i - 5).slice(0, 7)).map((m) => ({ month: m, total: totals.find((t) => t.month === m)?.total ?? 0 })),
      owed: owed.sort((a, b) => Number(b.from === me.id || b.to === me.id) - Number(a.from === me.id || a.to === me.id) || b.amount - a.amount),
    })
  })
  .post('/expenses', async (c) => {
    need(c, 'finances.create')
    const { db, family, me } = c.var
    const { shares, ...v } = await body(c, input)
    await checkMembers(c, [v.paidBy, ...shares.map((s) => s.memberId)])
    const id = crypto.randomUUID()
    const now = Date.now()
    await db.batch([
      db.insert(expenses).values({ ...v, id, familyId: family.id, createdBy: me.id }),
      // The payer's own share is settled by definition.
      ...shares.map((s) => db.insert(expenseShares).values({ ...s, expenseId: id, settledAt: s.memberId === v.paidBy ? now : null })),
    ])
    tell(c, shares.map((s) => s.memberId), { type: 'finance', title: `${firstName(me.name)} shared an expense with you`, body: v.title, link: `/finances?month=${v.date.slice(0, 7)}`, key: `expense:${id}` })
    changed(c, ['finances'])
    return c.json({ id })
  })
  .put('/expenses/:id', async (c) => {
    const e = await load(c)
    if (!canEdit(c, e)) throw forbidden()
    const { db, me } = c.var
    const { shares, ...v } = await body(c, input)
    if (e.createdBy !== me.id && v.visibility !== e.visibility) throw new ApiError(403, 'Only the person who recorded this expense can change who sees it.')
    const before = await db.select().from(expenseShares).where(eq(expenseShares.expenseId, e.id))
    const known = new Set([e.paidBy, ...before.map((s) => s.memberId)])
    await checkMembers(c, [v.paidBy, ...shares.map((s) => s.memberId)].filter((id) => !known.has(id)))
    const now = Date.now()
    await db.batch([
      db.update(expenses).set(v).where(eq(expenses.id, e.id)),
      db.delete(expenseShares).where(eq(expenseShares.expenseId, e.id)),
      ...shares.map((s) => {
        const old = before.find((b) => b.memberId === s.memberId)
        // A settled share stays settled only if the same amount is owed to the same person.
        const settledAt = s.memberId === v.paidBy ? old?.settledAt ?? now : old && old.amount === s.amount && v.paidBy === e.paidBy ? old.settledAt : null
        return db.insert(expenseShares).values({ ...s, expenseId: e.id, settledAt })
      }),
    ])
    changed(c, ['finances'])
    return c.json({ ok: true })
  })
  .delete('/expenses/:id', async (c) => {
    const e = await load(c)
    if (!canEdit(c, e)) throw forbidden()
    await c.var.db.update(expenses).set({ deletedAt: Date.now() }).where(eq(expenses.id, e.id))
    changed(c, ['finances'])
    return c.json({ ok: true })
  })
  .put('/expenses/:id/shares/:member', async (c) => {
    const e = await load(c)
    const { me, db } = c.var
    const memberId = c.req.param('member')
    const { settled } = await body(c, z.object({ settled: z.boolean() }))
    // Either side of the debt can record that it was paid.
    if (me.id !== e.paidBy && me.id !== memberId && !canEdit(c, e)) throw forbidden()
    if (memberId === e.paidBy) throw new ApiError(400, 'The person who paid has nothing to settle.')
    await db.update(expenseShares).set({ settledAt: settled ? Date.now() : null }).where(and(eq(expenseShares.expenseId, e.id), eq(expenseShares.memberId, memberId)))
    changed(c, ['finances'])
    return c.json({ ok: true })
  })
  .put('/budgets', async (c) => {
    need(c, 'finances.manage')
    const { db, family } = c.var
    const v = await body(c, z.object({ category, limit: z.number().int().positive().max(100_000_000).nullable() }))
    if (v.limit) {
      await db.insert(budgets).values({ familyId: family.id, category: v.category, monthlyLimit: v.limit })
        .onConflictDoUpdate({ target: [budgets.familyId, budgets.category], set: { monthlyLimit: v.limit, updatedAt: Date.now() } })
    } else await db.delete(budgets).where(and(eq(budgets.familyId, family.id), eq(budgets.category, v.category)))
    changed(c, ['finances'])
    return c.json({ ok: true })
  })
