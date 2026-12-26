import { and, asc, desc, eq, isNull, or, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { nextDate, today } from '@shared/dates'
import type { Comment, ShoppingList, Task } from '@shared/types'
import { shoppingItems, shoppingLists, taskComments, tasks } from '../db/schema'
import { type AppEnv, ApiError, type Ctx, body, checkMembers, f, firstName, forbidden, need, notFound, within } from '../lib/context'
import { tell } from '../lib/notify'
import { changed } from '../lib/realtime'

type TaskRow = typeof tasks.$inferSelect
const canEdit = (c: Ctx, t: TaskRow) => (t.createdBy === c.var.me.id && c.var.permissions.has('tasks.create')) || c.var.permissions.has('tasks.manage')
const canComplete = (c: Ctx, t: TaskRow) => !t.assigneeId || t.assigneeId === c.var.me.id || t.createdBy === c.var.me.id || c.var.permissions.has('tasks.manage')

export async function listTasks(c: Ctx, open = false): Promise<Task[]> {
  const { db, family } = c.var
  const rows = await db.select({
    task: tasks,
    comments: sql<number>`(select count(*) from ${taskComments} where ${taskComments.taskId} = ${tasks.id})`,
  }).from(tasks).where(and(eq(tasks.familyId, family.id), isNull(tasks.deletedAt),
    open ? isNull(tasks.completedAt) : or(isNull(tasks.completedAt), sql`${tasks.completedAt} > ${Date.now() - 60 * 86_400_000}`)))
    .orderBy(sql`${tasks.dueDate} is null`, asc(tasks.dueDate), sql`case ${tasks.priority} when 'high' then 0 when 'normal' then 1 else 2 end`, desc(tasks.createdAt)).limit(500)
  return rows.map(({ task: t, comments }) => ({
    id: t.id, title: t.title, description: t.description, priority: t.priority, dueDate: t.dueDate, repeat: t.repeat, assigneeId: t.assigneeId,
    createdBy: t.createdBy, completedAt: t.completedAt, completedBy: t.completedBy, comments, canEdit: canEdit(c, t), canComplete: canComplete(c, t),
  }))
}

async function load(c: Ctx) {
  const [t] = await c.var.db.select().from(tasks).where(and(eq(tasks.id, c.req.param('id')!), eq(tasks.familyId, c.var.family.id), isNull(tasks.deletedAt)))
  if (!t) throw notFound()
  return t
}

const input = z.object({
  title: f.text(200), description: f.optional(4000), priority: z.enum(['low', 'normal', 'high']),
  dueDate: f.date.nullable(), repeat: f.repeat, assigneeId: f.id.nullable(),
}).refine((v) => v.repeat === 'none' || v.dueDate, { message: 'A repeating task needs a due date.' })

const assigned = (c: Ctx, id: string, title: string, assigneeId: string | null) => {
  if (assigneeId) tell(c, [assigneeId], { type: 'task', title: `${firstName(c.var.me.name)} gave you a task`, body: title, link: `/tasks?task=${id}`, key: `task:${id}:${assigneeId}` })
}

export const taskRoutes = new Hono<AppEnv>()
  .get('/', async (c) => c.json(await listTasks(c)))
  .post('/', async (c) => {
    need(c, 'tasks.create')
    const v = await body(c, input)
    await checkMembers(c, [v.assigneeId])
    const id = crypto.randomUUID()
    await c.var.db.insert(tasks).values({ ...v, id, familyId: c.var.family.id, createdBy: c.var.me.id })
    assigned(c, id, v.title, v.assigneeId)
    changed(c, ['tasks'])
    return c.json({ id })
  })
  .put('/:id', async (c) => {
    const t = await load(c)
    if (!canEdit(c, t)) throw forbidden()
    const v = await body(c, input)
    await checkMembers(c, [v.assigneeId])
    await c.var.db.update(tasks).set(v).where(eq(tasks.id, t.id))
    if (v.assigneeId !== t.assigneeId) assigned(c, t.id, v.title, v.assigneeId)
    changed(c, ['tasks'])
    return c.json({ ok: true })
  })
  .put('/:id/done', async (c) => {
    const { db, me, family } = c.var
    const t = await load(c)
    if (!canComplete(c, t)) throw forbidden()
    const { done } = await body(c, z.object({ done: z.boolean() }))
    if (done) {
      const [row] = await db.update(tasks).set({ completedAt: Date.now(), completedBy: me.id }).where(and(eq(tasks.id, t.id), isNull(tasks.completedAt))).returning({ id: tasks.id })
      if (row) {
        if (t.repeat !== 'none' && t.dueDate) {
          const now = today(family.timezone)
          let n = 1
          while (nextDate(t.dueDate, t.repeat, 1, n) <= now && n < 4000) n++
          await db.insert(tasks).values({
            familyId: family.id, createdBy: t.createdBy, assigneeId: t.assigneeId, title: t.title, description: t.description,
            priority: t.priority, repeat: t.repeat, dueDate: nextDate(t.dueDate, t.repeat, 1, n), previousId: t.id,
          }).onConflictDoNothing()
        }
        tell(c, [t.createdBy], { type: 'task', title: `${firstName(me.name)} finished a task`, body: t.title, link: `/tasks?task=${t.id}`, key: `task-done:${t.id}` })
      }
    } else {
      await db.batch([
        db.update(tasks).set({ completedAt: null, completedBy: null }).where(eq(tasks.id, t.id)),
        // The follow-up only existed because this one was finished.
        db.delete(tasks).where(and(eq(tasks.previousId, t.id), isNull(tasks.completedAt))),
      ])
    }
    changed(c, ['tasks'])
    return c.json({ ok: true })
  })
  .delete('/:id', async (c) => {
    const t = await load(c)
    if (!canEdit(c, t)) throw forbidden()
    await c.var.db.update(tasks).set({ deletedAt: Date.now() }).where(eq(tasks.id, t.id))
    changed(c, ['tasks'])
    return c.json({ ok: true })
  })
  .get('/:id/comments', async (c) => {
    const t = await load(c)
    return c.json<Comment[]>(await c.var.db.select({ id: taskComments.id, authorId: taskComments.authorId, body: taskComments.body, createdAt: taskComments.createdAt })
      .from(taskComments).where(eq(taskComments.taskId, t.id)).orderBy(asc(taskComments.createdAt)).limit(300))
  })
  .post('/:id/comments', async (c) => {
    const t = await load(c)
    const v = await body(c, z.object({ body: f.text(2000) }))
    const id = crypto.randomUUID()
    await c.var.db.insert(taskComments).values({ id, taskId: t.id, authorId: c.var.me.id, body: v.body })
    tell(c, [t.createdBy, ...(t.assigneeId ? [t.assigneeId] : [])], { type: 'task', title: `${firstName(c.var.me.name)} commented on ${t.title}`, body: v.body, link: `/tasks?task=${t.id}`, key: `task-comment:${id}` })
    changed(c, ['tasks'])
    return c.json({ id })
  })

async function loadList(c: Ctx, id = c.req.param('id')!) {
  const [l] = await c.var.db.select().from(shoppingLists).where(and(eq(shoppingLists.id, id), eq(shoppingLists.familyId, c.var.family.id), isNull(shoppingLists.deletedAt)))
  if (!l) throw notFound()
  return l
}
async function loadItem(c: Ctx) {
  const [row] = await c.var.db.select({ item: shoppingItems }).from(shoppingItems).innerJoin(shoppingLists, eq(shoppingLists.id, shoppingItems.listId))
    .where(and(eq(shoppingItems.id, c.req.param('item')!), eq(shoppingLists.familyId, c.var.family.id), isNull(shoppingLists.deletedAt)))
  if (!row) throw notFound()
  return row.item
}
const listInput = z.object({ name: f.text(100), assigneeId: f.id.nullable() })
const itemInput = z.object({ name: f.text(150), quantity: f.optional(40) })

export const shoppingRoutes = new Hono<AppEnv>()
  .get('/', async (c) => {
    const { db, family } = c.var
    const lists = await db.select().from(shoppingLists).where(and(eq(shoppingLists.familyId, family.id), isNull(shoppingLists.deletedAt))).orderBy(desc(shoppingLists.createdAt)).limit(100)
    const items = lists.length ? await db.select().from(shoppingItems).where(within(shoppingItems.listId, lists.map((l) => l.id))).orderBy(asc(shoppingItems.createdAt)) : []
    return c.json<ShoppingList[]>(lists.map((l) => ({
      id: l.id, name: l.name, assigneeId: l.assigneeId, createdBy: l.createdBy,
      items: items.filter((i) => i.listId === l.id).map(({ id, name, quantity, addedBy, purchasedAt, purchasedBy }) => ({ id, name, quantity, addedBy, purchasedAt, purchasedBy })),
    })))
  })
  .use(async (c, next) => {
    need(c, 'shopping.edit')
    await next()
    if (c.res.ok) changed(c, ['shopping'])
  })
  .post('/', async (c) => {
    const v = await body(c, listInput)
    await checkMembers(c, [v.assigneeId])
    const id = crypto.randomUUID()
    await c.var.db.insert(shoppingLists).values({ ...v, id, familyId: c.var.family.id, createdBy: c.var.me.id })
    if (v.assigneeId) tell(c, [v.assigneeId], { type: 'task', title: `${firstName(c.var.me.name)} asked you to shop`, body: v.name, link: '/tasks/shopping', key: `list:${id}:${v.assigneeId}` })
    return c.json({ id })
  })
  .put('/:id', async (c) => {
    const l = await loadList(c)
    const v = await body(c, listInput)
    await checkMembers(c, [v.assigneeId])
    await c.var.db.update(shoppingLists).set(v).where(eq(shoppingLists.id, l.id))
    if (v.assigneeId && v.assigneeId !== l.assigneeId) tell(c, [v.assigneeId], { type: 'task', title: `${firstName(c.var.me.name)} asked you to shop`, body: v.name, link: '/tasks/shopping', key: `list:${l.id}:${v.assigneeId}` })
    return c.json({ ok: true })
  })
  .delete('/:id', async (c) => {
    const l = await loadList(c)
    await c.var.db.update(shoppingLists).set({ deletedAt: Date.now() }).where(eq(shoppingLists.id, l.id))
    return c.json({ ok: true })
  })
  .post('/:id/items', async (c) => {
    const l = await loadList(c)
    const v = await body(c, itemInput)
    const [n] = await c.var.db.select({ n: sql<number>`count(*)` }).from(shoppingItems).where(eq(shoppingItems.listId, l.id))
    if ((n?.n ?? 0) >= 300) throw new ApiError(400, 'This list is full. Start a new one.')
    const id = crypto.randomUUID()
    await c.var.db.insert(shoppingItems).values({ ...v, id, listId: l.id, addedBy: c.var.me.id })
    return c.json({ id })
  })
  .delete('/:id/purchased', async (c) => {
    const l = await loadList(c)
    await c.var.db.delete(shoppingItems).where(and(eq(shoppingItems.listId, l.id), sql`${shoppingItems.purchasedAt} is not null`))
    return c.json({ ok: true })
  })
  .put('/items/:item', async (c) => {
    const i = await loadItem(c)
    await c.var.db.update(shoppingItems).set(await body(c, itemInput)).where(eq(shoppingItems.id, i.id))
    return c.json({ ok: true })
  })
  .put('/items/:item/purchased', async (c) => {
    const i = await loadItem(c)
    const { purchased } = await body(c, z.object({ purchased: z.boolean() }))
    await c.var.db.update(shoppingItems).set(purchased ? { purchasedAt: Date.now(), purchasedBy: c.var.me.id } : { purchasedAt: null, purchasedBy: null }).where(eq(shoppingItems.id, i.id))
    return c.json({ ok: true })
  })
  .delete('/items/:item', async (c) => {
    const i = await loadItem(c)
    await c.var.db.delete(shoppingItems).where(eq(shoppingItems.id, i.id))
    return c.json({ ok: true })
  })
