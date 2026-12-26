import { CheckSquare, ListPlus, Pencil, Plus, ShoppingBasket, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import type { ShoppingItem, ShoppingList, Task } from '@shared/types'
import { Checkbox, TaskDetails, TaskForm, TaskRow } from '@/components/task-dialog'
import { Avatar, Button, Dialog, Empty, Field, FormFooter, IconButton, Input, Load, MemberSelect, Page, Section, Segmented, Tabs, confirm, cx } from '@/components/ui'
import { api } from '@/lib/api'
import { first, localToday, nextWeek } from '@/lib/format'
import { useAction, useData, useSession } from '@/lib/session'

const TABS = [{ to: '/tasks', label: 'Tasks', end: true }, { to: '/tasks/shopping', label: 'Shopping lists' }]

export function Tasks() {
  const { member, can } = useSession()
  const [params, setParams] = useSearchParams()
  const query = useData<Task[]>(['tasks'], '/tasks')
  const [filter, setFilter] = useState<'all' | 'mine' | 'done'>('all')
  const [editing, setEditing] = useState(false)
  const [creating, setCreating] = useState(false)
  const openId = params.get('task')
  const open = (id: string | null) => { setEditing(false); setParams(id ? { task: id } : {}, { replace: true }) }
  const task = query.data?.find((t) => t.id === openId)
  return (
    <Page title="Tasks" actions={can('tasks.create') && <Button icon={Plus} onClick={() => setCreating(true)}>New task</Button>}>
      <Tabs items={TABS} />
      <div className="mb-5 max-w-sm"><Segmented label="Show" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'To do' }, { value: 'mine', label: 'Mine' }, { value: 'done', label: 'Done' }]} /></div>
      <Load query={query}>{(all) => {
        const now = localToday()
        const week = nextWeek()
        const shown = all.filter((t) => (filter === 'done' ? t.completedAt : !t.completedAt && (filter === 'all' || t.assigneeId === member.id)))
        if (!shown.length) return <Empty icon={CheckSquare} title={filter === 'done' ? 'Nothing finished yet' : 'Nothing to do'}>{filter === 'done' ? 'Finished tasks stay here for 60 days.' : can('tasks.create') ? 'Add a task and give it to someone, or leave it open for anyone.' : 'Tasks given to you will appear here.'}</Empty>
        const groups: [string, Task[]][] = filter === 'done' ? [['Finished', [...shown].sort((a, b) => b.completedAt! - a.completedAt!)]] : [
          ['Overdue', shown.filter((t) => t.dueDate && t.dueDate < now)], ['Today', shown.filter((t) => t.dueDate === now)],
          ['Next 7 days', shown.filter((t) => t.dueDate && t.dueDate > now && t.dueDate <= week)], ['Later', shown.filter((t) => t.dueDate && t.dueDate > week)], ['No date', shown.filter((t) => !t.dueDate)],
        ]
        return <div className="space-y-6">{groups.filter(([, l]) => l.length).map(([label, l]) => <section key={label}><h2 className={cx('mb-1.5 px-3 text-sm font-semibold', label === 'Overdue' ? 'text-danger' : 'text-soft')}>{label}</h2><ul className="card p-1.5">{l.map((t) => <TaskRow key={t.id} task={t} onOpen={() => open(t.id)} />)}</ul></section>)}</div>
      }}</Load>
      {creating && <TaskForm onClose={() => setCreating(false)} />}
      {task && (editing ? <TaskForm task={task} onClose={() => open(null)} /> : <TaskDetails task={task} onClose={() => open(null)} onEdit={() => setEditing(true)} />)}
      {openId && query.data && !task && <Dialog title="Task not found" onClose={() => open(null)}><p className="text-soft">It may have been deleted.</p></Dialog>}
    </Page>
  )
}

function ListForm({ list, onClose }: { list?: ShoppingList; onClose: () => void }) {
  const { people } = useSession()
  const [v, set] = useState({ name: list?.name ?? '', assigneeId: list?.assigneeId ?? '' })
  const save = useAction(() => { const body = { ...v, assigneeId: v.assigneeId || null }; return list ? api('PUT', `/shopping/${list.id}`, body) : api('POST', '/shopping', body) }, ['shopping'], { onDone: onClose })
  const remove = useAction(() => api('DELETE', `/shopping/${list!.id}`), ['shopping'], { done: 'List deleted', onDone: onClose })
  return (
    <Dialog title={list ? 'Edit list' : 'New shopping list'} onClose={onClose} onSubmit={() => save.mutate(undefined)} footer={<FormFooter busy={save.isPending} disabled={!v.name.trim()} onClose={onClose} label={list ? 'Save' : 'Create list'} onDelete={list && (async () => { if (await confirm({ title: 'Delete this list?', text: `“${list.name}” and its items will be removed for everyone.`, action: 'Delete', danger: true })) remove.mutate(undefined) })} />}>
      <Field label="Name"><Input autoFocus maxLength={100} placeholder="Weekly groceries" value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} /></Field>
      <Field label="Who is shopping?"><MemberSelect people={people} none="Not decided" value={v.assigneeId} onChange={(e) => set({ ...v, assigneeId: e.target.value })} /></Field>
    </Dialog>
  )
}
function ItemForm({ item, onClose }: { item: ShoppingItem; onClose: () => void }) {
  const [v, set] = useState({ name: item.name, quantity: item.quantity ?? '' })
  const save = useAction(() => api('PUT', `/shopping/items/${item.id}`, v), ['shopping'], { onDone: onClose })
  const remove = useAction(() => api('DELETE', `/shopping/items/${item.id}`), ['shopping'], { onDone: onClose })
  return (
    <Dialog title="Edit item" onClose={onClose} onSubmit={() => save.mutate(undefined)} footer={<FormFooter busy={save.isPending} disabled={!v.name.trim()} onClose={onClose} onDelete={() => remove.mutate(undefined)} />}>
      <Field label="Item"><Input autoFocus maxLength={150} value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} /></Field>
      <Field label="Amount" optional><Input maxLength={40} placeholder="2 kg" value={v.quantity} onChange={(e) => set({ ...v, quantity: e.target.value })} /></Field>
    </Dialog>
  )
}

function ListCard({ list }: { list: ShoppingList }) {
  const { person, can } = useSession()
  const [v, set] = useState({ name: '', quantity: '' })
  const [editing, setEditing] = useState<'list' | ShoppingItem | null>(null)
  const edit = can('shopping.edit')
  const add = useAction((item: typeof v) => api('POST', `/shopping/${list.id}/items`, item), ['shopping'])
  const toggle = useAction((i: { id: string; purchased: boolean }) => api('PUT', `/shopping/items/${i.id}/purchased`, { purchased: i.purchased }), ['shopping'])
  const clear = useAction(() => api('DELETE', `/shopping/${list.id}/purchased`), ['shopping'])
  const left = list.items.filter((i) => !i.purchasedAt)
  const bought = list.items.filter((i) => i.purchasedAt)
  return (
    <Section title={list.name} action={<span className="flex items-center gap-1">{list.assigneeId && <span className="flex items-center gap-2 text-sm text-soft"><Avatar member={person(list.assigneeId)} size={26} />{first(person(list.assigneeId).name)}</span>}{edit && <IconButton icon={Pencil} label={`Edit ${list.name}`} onClick={() => setEditing('list')} />}</span>}>
      <ul className="-mx-3">
        {[...left, ...bought].map((i) => {
          const waiting = toggle.isPending && toggle.variables.id === i.id
          return (
            <li key={i.id} className="flex items-center rounded-xl pr-2 hover:bg-sunken">
              <Checkbox checked={waiting ? toggle.variables.purchased : !!i.purchasedAt} disabled={!edit || waiting} label={`Bought: ${i.name}`} onChange={(purchased) => toggle.mutate({ id: i.id, purchased })} />
              <button type="button" disabled={!edit} onClick={() => setEditing(i)} className={cx('min-h-11 min-w-0 flex-1 text-left', !!i.purchasedAt && 'text-soft')}><span className={cx(!!i.purchasedAt && 'line-through')}>{i.name}</span>{i.quantity && <span className="ml-2 text-sm text-soft">{i.quantity}</span>}</button>
              {i.purchasedAt && <span className="text-sm text-soft">{first(person(i.purchasedBy).name)}</span>}
            </li>
          )
        })}
        {!list.items.length && <li className="px-3 pb-1 text-soft">This list is empty.</li>}
      </ul>
      {edit && <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (v.name.trim()) add.mutate(v, { onSuccess: () => set({ name: '', quantity: '' }) }) }}>
        <Input aria-label={`Add to ${list.name}`} placeholder="Add an item" maxLength={150} value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} />
        <Input aria-label="Amount" placeholder="Amount" maxLength={40} className="max-w-24" value={v.quantity} onChange={(e) => set({ ...v, quantity: e.target.value })} />
        <Button type="submit" variant="secondary" aria-label="Add item" busy={add.isPending} disabled={!v.name.trim()} className="px-3">{!add.isPending && <Plus size={19} />}</Button>
      </form>}
      {edit && bought.length > 0 && <Button small variant="ghost" icon={Trash2} className="mt-2 -ml-2" busy={clear.isPending} onClick={() => clear.mutate(undefined)}>Remove bought items</Button>}
      {editing === 'list' ? <ListForm list={list} onClose={() => setEditing(null)} /> : editing && <ItemForm item={editing} onClose={() => setEditing(null)} />}
    </Section>
  )
}

export function Shopping() {
  const { can } = useSession()
  const query = useData<ShoppingList[]>(['shopping'], '/shopping')
  const [creating, setCreating] = useState(false)
  useEffect(() => { document.title = 'Shopping lists · Kinora' }, [])
  return (
    <Page title="Tasks" actions={can('shopping.edit') && <Button icon={ListPlus} onClick={() => setCreating(true)}>New list</Button>}>
      <Tabs items={TABS} />
      <Load query={query}>{(lists) => lists.length === 0 ? <Empty icon={ShoppingBasket} title="No shopping lists">Lists update for everyone as items are added or bought.</Empty> : <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-2">{lists.map((l) => <ListCard key={l.id} list={l} />)}</div>}</Load>
      {creating && <ListForm onClose={() => setCreating(false)} />}
    </Page>
  )
}
