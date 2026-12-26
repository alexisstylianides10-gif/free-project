import { Send, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { Comment, Task } from '@shared/types'
import { api } from '@/lib/api'
import { ago, dayName, localToday } from '@/lib/format'
import { useAction, useData, useSession } from '@/lib/session'
import { REPEATS } from './event-dialog'
import { Avatar, Button, Dialog, Field, FormFooter, IconButton, Input, MemberSelect, Segmented, Select, Tag, Textarea, confirm, cx } from './ui'

export const due = (t: Task) => (t.dueDate ? <Tag tone={!t.completedAt && t.dueDate < localToday() ? 'danger' : !t.completedAt && t.dueDate === localToday() ? 'warn' : 'neutral'}>{dayName(t.dueDate)}</Tag> : null)

export function Checkbox({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <label className={cx('grid size-11 shrink-0 cursor-pointer place-items-center rounded-full', disabled && 'cursor-not-allowed opacity-40')} title={disabled ? 'Only the person it is assigned to can finish this' : undefined}>
      <input type="checkbox" className="peer sr-only" aria-label={label} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="grid size-[22px] place-items-center rounded-full border-2 border-line-strong text-transparent transition-colors peer-checked:border-good peer-checked:bg-good peer-checked:text-card peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent peer-enabled:hover:border-good">
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m2.5 6.5 2.3 2.3 4.7-5.2" /></svg>
      </span>
    </label>
  )
}

export function TaskForm({ task, onClose }: { task?: Task; onClose: () => void }) {
  const { people } = useSession()
  const [v, set] = useState({ title: task?.title ?? '', description: task?.description ?? '', priority: task?.priority ?? 'normal' as Task['priority'], dueDate: task?.dueDate ?? '', repeat: task?.repeat ?? 'none' as Task['repeat'], assigneeId: task?.assigneeId ?? '' })
  const save = useAction(() => {
    const body = { ...v, dueDate: v.dueDate || null, assigneeId: v.assigneeId || null }
    return task ? api('PUT', `/tasks/${task.id}`, body) : api('POST', '/tasks', body)
  }, ['tasks'], { done: task ? 'Task saved' : 'Task added', onDone: onClose })
  const noDate = v.repeat !== 'none' && !v.dueDate
  return (
    <Dialog title={task ? 'Edit task' : 'New task'} onClose={onClose} onSubmit={() => save.mutate(undefined)} footer={<FormFooter busy={save.isPending} disabled={!v.title.trim() || noDate} onClose={onClose} label={task ? 'Save' : 'Add task'} />}>
      <Field label="Task"><Input autoFocus maxLength={200} value={v.title} onChange={(e) => set({ ...v, title: e.target.value })} /></Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Assigned to"><MemberSelect people={people} none="Anyone" value={v.assigneeId} onChange={(e) => set({ ...v, assigneeId: e.target.value })} /></Field>
        <Field label="Due" optional><Input type="date" value={v.dueDate} onChange={(e) => set({ ...v, dueDate: e.target.value })} /></Field>
        <Field label="Repeats" error={noDate ? 'Choose a due date first.' : null}><Select value={v.repeat} onChange={(e) => set({ ...v, repeat: e.target.value as Task['repeat'] })}>{Object.entries(REPEATS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <div className="space-y-1.5"><p className="text-sm font-medium">Priority</p><Segmented label="Priority" value={v.priority} onChange={(priority) => set({ ...v, priority })} options={[{ value: 'low', label: 'Low' }, { value: 'normal', label: 'Normal' }, { value: 'high', label: 'High' }]} /></div>
      </div>
      <Field label="Details" optional><Textarea maxLength={4000} value={v.description} onChange={(e) => set({ ...v, description: e.target.value })} /></Field>
    </Dialog>
  )
}

export function CommentBox({ onSend, busy, label = 'Write a comment' }: { onSend: (text: string) => Promise<unknown>; busy: boolean; label?: string }) {
  const [text, setText] = useState('')
  return (
    <form className="flex items-end gap-2" onSubmit={async (e) => {
      e.preventDefault()
      e.stopPropagation()
      if (!text.trim()) return
      // The text is only cleared once it has been saved.
      await onSend(text).then(() => setText(''), () => undefined)
    }}>
      <Input aria-label={label} placeholder={label} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
      <Button type="submit" variant="secondary" busy={busy} disabled={!text.trim()} aria-label="Send" className="px-3.5">{!busy && <Send size={18} />}</Button>
    </form>
  )
}
export function Comments({ items, onDelete, canDelete }: { items: Comment[]; onDelete?: (id: string) => void; canDelete?: (c: Comment) => boolean }) {
  const { person } = useSession()
  return (
    <ul className="space-y-3">
      {items.map((c) => (
        <li key={c.id} className="group flex gap-3">
          <Avatar member={person(c.authorId)} size={30} />
          <div className="min-w-0 flex-1"><p className="text-sm"><span className="font-medium">{person(c.authorId).name}</span> <span className="text-soft">{ago(c.createdAt)}</span></p><p className="break-words whitespace-pre-line">{c.body}</p></div>
          {canDelete?.(c) && <IconButton icon={Trash2} label="Delete comment" onClick={() => onDelete?.(c.id)} />}
        </li>
      ))}
    </ul>
  )
}

export function TaskDetails({ task: t, onClose, onEdit }: { task: Task; onClose: () => void; onEdit: () => void }) {
  const { person } = useSession()
  const comments = useData<Comment[]>(['tasks', t.id, 'comments'], `/tasks/${t.id}/comments`)
  const send = useAction((body: string) => api('POST', `/tasks/${t.id}/comments`, { body }), ['tasks'])
  const done = useAction((v: boolean) => api('PUT', `/tasks/${t.id}/done`, { done: v }), ['tasks'])
  const remove = useAction(() => api('DELETE', `/tasks/${t.id}`), ['tasks'], { done: 'Task deleted', onDone: onClose })
  return (
    <Dialog title={t.title} onClose={onClose} footer={<>
      {t.canEdit && <Button variant="danger" className="mr-auto" onClick={async () => { if (await confirm({ title: 'Delete this task?', text: `“${t.title}” will be removed for everyone.`, action: 'Delete', danger: true })) remove.mutate(undefined) }}>Delete</Button>}
      {t.canEdit && <Button variant="secondary" onClick={onEdit}>Edit</Button>}
      {t.canComplete && <Button busy={done.isPending} onClick={() => done.mutate(!t.completedAt)}>{t.completedAt ? 'Reopen' : 'Mark as done'}</Button>}
    </>}>
      <div className="flex flex-wrap items-center gap-2">
        {t.completedAt ? <Tag tone="good">Done by {person(t.completedBy).name}</Tag> : due(t)}
        {t.priority !== 'normal' && <Tag tone={t.priority === 'high' ? 'danger' : 'neutral'}>{t.priority === 'high' ? 'High priority' : 'Low priority'}</Tag>}
        {t.repeat !== 'none' && <Tag>{REPEATS[t.repeat]}</Tag>}
      </div>
      {t.description && <p className="whitespace-pre-line">{t.description}</p>}
      <p className="text-soft">{t.assigneeId ? `For ${person(t.assigneeId).name}` : 'Anyone can do this'}, added by {person(t.createdBy).name}</p>
      <h3 className="pt-2 text-sm font-medium">Comments</h3>
      {comments.data && <Comments items={comments.data} />}
      <CommentBox busy={send.isPending} onSend={send.mutateAsync} />
    </Dialog>
  )
}

export function TaskRow({ task: t, onOpen }: { task: Task; onOpen: () => void }) {
  const { person } = useSession()
  const done = useAction((v: boolean) => api('PUT', `/tasks/${t.id}/done`, { done: v }), ['tasks'])
  return (
    <li className="flex items-center gap-1 rounded-xl pr-3 hover:bg-sunken">
      <Checkbox checked={!!t.completedAt !== done.isPending} disabled={!t.canComplete || done.isPending} label={`Done: ${t.title}`} onChange={(v) => done.mutate(v)} />
      <button type="button" onClick={onOpen} className="flex min-h-12 min-w-0 flex-1 items-center gap-3 text-left">
        <span className={cx('min-w-0 flex-1 truncate', !!t.completedAt && 'text-soft line-through')}>{t.title}</span>
        {t.priority === 'high' && !t.completedAt && <span className="hidden sm:block"><Tag tone="danger">High</Tag></span>}
        {!t.completedAt && due(t)}
        {t.assigneeId && <Avatar member={person(t.assigneeId)} size={26} />}
      </button>
    </li>
  )
}
