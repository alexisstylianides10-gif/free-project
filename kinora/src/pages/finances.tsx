import { ArrowRight, ChevronLeft, ChevronRight, EyeOff, Plus, Target, Wallet } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { EXPENSE_CATEGORIES } from '@shared/constants'
import { addMonths } from '@shared/dates'
import type { Expense, FinanceMonth } from '@shared/types'
import { Avatar, Button, Dialog, Empty, Field, FormFooter, IconButton, Input, Load, MemberPicker, MemberSelect, Page, Section, Segmented, Select, Switch, Tag, Textarea, confirm, cx } from '@/components/ui'
import { api } from '@/lib/api'
import { day, dayName, first, localToday, money, parseMoney } from '@/lib/format'
import { useAction, useData, useSession } from '@/lib/session'

const label = (c: string) => EXPENSE_CATEGORIES[c as keyof typeof EXPENSE_CATEGORIES] ?? c
const plain = (n: number) => (n / 100).toFixed(n % 100 ? 2 : 0)
/** Splits an amount so the parts always add up to the whole. */
const split = (amount: number, ids: string[]) => ids.map((memberId, i) => ({ memberId, amount: Math.floor(amount / ids.length) + (i < amount % ids.length ? 1 : 0) }))

export function ExpenseForm({ expense, onClose }: { expense?: Expense; onClose: () => void }) {
  const { people, members, member, family } = useSession()
  const evenly = !expense || expense.shares.every((s) => Math.abs(s.amount - expense.amount / expense.shares.length) <= 1)
  const [v, set] = useState({
    title: expense?.title ?? '', amount: expense ? plain(expense.amount) : '', category: expense?.category ?? 'groceries', date: expense?.date ?? localToday(), notes: expense?.notes ?? '',
    paidBy: expense?.paidBy ?? member.id, visibility: expense?.visibility ?? 'family' as Expense['visibility'], people: expense?.shares.map((s) => s.memberId) ?? [] as string[], even: evenly,
    custom: Object.fromEntries((expense?.shares ?? []).map((s) => [s.memberId, plain(s.amount)])) as Record<string, string>,
  })
  const patch = (p: Partial<typeof v>) => set({ ...v, ...p })
  // Someone who left stays selectable on the expenses they were already part of.
  const involved = members.filter((m) => m.state !== 'removed' || m.id === expense?.paidBy || expense?.shares.some((s) => s.memberId === m.id))
  const amount = parseMoney(v.amount)
  const shares = v.people.length === 0 ? [] : v.even ? split(amount ?? 0, v.people) : v.people.map((memberId) => ({ memberId, amount: parseMoney(v.custom[memberId] || '0') ?? NaN }))
  const gap = (amount ?? 0) - shares.reduce((n, s) => n + s.amount, 0)
  const problem = v.people.length > 0 && !v.even && amount ? (Number.isNaN(gap) ? 'Enter every share as an amount, like 12.50.' : gap > 0 ? `${money(gap, family.currency)} still to divide.` : gap < 0 ? `${money(-gap, family.currency)} too much.` : null) : null
  const save = useAction(() => {
    const body = { title: v.title, amount, category: v.category, date: v.date, notes: v.notes, paidBy: v.paidBy, visibility: v.visibility, shares }
    return expense ? api('PUT', `/finances/expenses/${expense.id}`, body) : api('POST', '/finances/expenses', body)
  }, ['finances'], { done: expense ? 'Expense saved' : 'Expense recorded', onDone: onClose })
  return (
    <Dialog wide title={expense ? 'Edit expense' : 'New expense'} onClose={onClose} onSubmit={() => save.mutate(undefined)} footer={<FormFooter busy={save.isPending} disabled={!v.title.trim() || !amount || !v.date || !!problem} onClose={onClose} label={expense ? 'Save' : 'Add expense'} />}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="What was it for?"><Input autoFocus maxLength={150} value={v.title} onChange={(e) => patch({ title: e.target.value })} /></Field>
        <Field label={`Amount (${family.currency})`} error={v.amount && !amount ? 'Enter an amount, like 12.50.' : null}><Input inputMode="decimal" value={v.amount} onChange={(e) => patch({ amount: e.target.value })} /></Field>
        <Field label="Category"><Select value={v.category} onChange={(e) => patch({ category: e.target.value })}>{Object.entries(EXPENSE_CATEGORIES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Date"><Input type="date" value={v.date} onChange={(e) => patch({ date: e.target.value })} /></Field>
        <Field label="Paid by"><MemberSelect people={involved} value={v.paidBy} onChange={(e) => patch({ paidBy: e.target.value })} /></Field>
      </div>
      <div className="space-y-2"><p className="text-sm font-medium">Share the cost between</p><MemberPicker label="Share the cost between" people={involved.filter((m) => people.includes(m) || v.people.includes(m.id))} value={v.people} onChange={(p) => patch({ people: p })} /><p className="text-sm text-soft">{v.people.length === 0 ? 'Choose nobody if it does not need to be paid back.' : v.even && amount ? `${money(shares[0]!.amount, family.currency)} each.` : ''}</p></div>
      {v.people.length > 0 && <Switch label="Split equally" checked={v.even} onChange={(even) => patch({ even, custom: even ? v.custom : Object.fromEntries(split(amount ?? 0, v.people).map((s) => [s.memberId, plain(s.amount)])) })} />}
      {v.people.length > 0 && !v.even && <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{v.people.map((id) => <Field key={id} label={involved.find((m) => m.id === id)?.name ?? ''}><Input inputMode="decimal" value={v.custom[id] ?? ''} onChange={(e) => patch({ custom: { ...v.custom, [id]: e.target.value } })} /></Field>)}</div>}
      {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
      {(!expense || expense.createdBy === member.id) && <div className="space-y-2"><p className="text-sm font-medium">Who can see it?</p><Segmented label="Who can see it" value={v.visibility} onChange={(visibility) => patch({ visibility })} options={[{ value: 'family', label: 'Family' }, { value: 'restricted', label: 'Only people involved' }]} /><p className="text-sm text-soft">{v.visibility === 'family' ? 'Everyone with access to finances.' : 'Only you, the payer and the people sharing it. Administrators are not included.'}</p></div>}
      <Field label="Notes" optional><Textarea maxLength={2000} value={v.notes} onChange={(e) => patch({ notes: e.target.value })} /></Field>
    </Dialog>
  )
}

function ExpenseDetails({ expense: e, onClose, onEdit }: { expense: Expense; onClose: () => void; onEdit: () => void }) {
  const { person, member, family } = useSession()
  const settle = useAction((s: { id: string; settled: boolean }) => api('PUT', `/finances/expenses/${e.id}/shares/${s.id}`, { settled: s.settled }), ['finances'])
  const remove = useAction(() => api('DELETE', `/finances/expenses/${e.id}`), ['finances'], { done: 'Expense deleted', onDone: onClose })
  return (
    <Dialog title={e.title} onClose={onClose} footer={e.canEdit ? <><Button variant="danger" className="mr-auto" onClick={async () => { if (await confirm({ title: 'Delete this expense?', text: 'It will no longer count towards totals or what people owe.', action: 'Delete', danger: true })) remove.mutate(undefined) }}>Delete</Button><Button variant="secondary" onClick={onEdit}>Edit</Button></> : undefined}>
      <p className="text-3xl font-semibold tracking-tight">{money(e.amount, family.currency)}</p>
      <p className="flex items-center gap-3"><Avatar member={person(e.paidBy)} size={32} />Paid by {person(e.paidBy).name}, {dayName(e.date)}</p>
      <div className="flex flex-wrap gap-2"><Tag>{label(e.category)}</Tag>{e.visibility === 'restricted' && <Tag tone="accent"><EyeOff size={13} />Only people involved</Tag>}</div>
      {e.notes && <p className="whitespace-pre-line text-soft">{e.notes}</p>}
      {e.shares.length > 0 && <div><h3 className="mb-1 text-sm font-medium">Shared between</h3><ul>{e.shares.map((s) => {
        const payer = s.memberId === e.paidBy
        return <li key={s.memberId} className="flex min-h-12 items-center gap-3"><Avatar member={person(s.memberId)} size={30} /><span className="min-w-0 flex-1 truncate">{person(s.memberId).name}</span><span className="tabular-nums">{money(s.amount, family.currency)}</span>
          {payer ? <Tag>Paid</Tag> : e.canEdit || [e.paidBy, s.memberId].includes(member.id) ? <Button small variant={s.settledAt ? 'ghost' : 'secondary'} busy={settle.isPending && settle.variables.id === s.memberId} onClick={() => settle.mutate({ id: s.memberId, settled: !s.settledAt })}>{s.settledAt ? 'Paid back' : 'Mark paid back'}</Button> : <Tag tone={s.settledAt ? 'good' : 'warn'}>{s.settledAt ? 'Paid back' : 'Open'}</Tag>}</li>
      })}</ul></div>}
    </Dialog>
  )
}

function BudgetForm({ data, onClose }: { data: FinanceMonth; onClose: () => void }) {
  const { family } = useSession()
  const [v, set] = useState(() => Object.fromEntries(Object.keys(EXPENSE_CATEGORIES).map((c) => { const b = data.byCategory.find((x) => x.category === c)?.budget; return [c, b ? plain(b) : ''] })))
  const bad = Object.values(v).some((t) => t && !parseMoney(t))
  const save = useAction(async () => {
    for (const [category, text] of Object.entries(v)) {
      const limit = text ? parseMoney(text) : null
      if (limit !== (data.byCategory.find((x) => x.category === category)?.budget ?? null)) await api('PUT', '/finances/budgets', { category, limit })
    }
  }, ['finances'], { done: 'Budgets saved', onDone: onClose })
  return (
    <Dialog title="Monthly budgets" onClose={onClose} onSubmit={() => save.mutate(undefined)} footer={<FormFooter busy={save.isPending} disabled={bad} onClose={onClose} />}>
      <p className="text-soft">Set how much the family wants to spend each month. Leave a category empty for no budget.</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{Object.entries(EXPENSE_CATEGORIES).map(([c, l]) => <Field key={c} label={`${l} (${family.currency})`} error={v[c] && !parseMoney(v[c]) ? 'Enter an amount.' : null}><Input inputMode="decimal" value={v[c]} onChange={(e) => set({ ...v, [c]: e.target.value })} /></Field>)}</div>
    </Dialog>
  )
}

/** Six months of totals. One series, so one colour; the chosen month is emphasised. */
function Trend({ data, onPick }: { data: FinanceMonth; onPick: (m: string) => void }) {
  const { family } = useSession()
  const max = Math.max(1, ...data.trend.map((t) => t.total))
  return (
    <ul className="flex h-44 items-stretch gap-1.5">
      {data.trend.map((t) => {
        const current = t.month === data.month
        const text = day(`${t.month}-01`, { month: 'long', year: 'numeric' })
        return (
          <li key={t.month} className="min-w-0 flex-1">
            <button type="button" aria-current={current || undefined} onClick={() => onPick(t.month)} className="group relative flex h-full w-full flex-col items-center rounded-lg pt-1 hover:bg-sunken">
              <span className="sr-only">{`${text}: ${money(t.total, family.currency)}`}</span>
              <span aria-hidden="true" className="flex w-full flex-1 flex-col items-center justify-end border-b border-line">
                <span className={cx('mb-1 text-xs whitespace-nowrap tabular-nums', current ? 'font-semibold' : 'text-soft opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100')}>{money(Math.round(t.total / 100) * 100, family.currency)}</span>
                {t.total > 0 && <span className={cx('w-6 max-w-full rounded-t bg-accent', !current && 'opacity-45 group-hover:opacity-80')} style={{ height: `${Math.max(2, (t.total / max) * 78)}%` }} />}
              </span>
              <span aria-hidden="true" className={cx('py-1.5 text-xs', current ? 'font-semibold' : 'text-soft')}>{day(`${t.month}-01`, { month: 'short' })}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function Categories({ data }: { data: FinanceMonth }) {
  const { family } = useSession()
  const max = Math.max(1, ...data.byCategory.map((c) => Math.max(c.amount, c.budget ?? 0)))
  return (
    <ul className="space-y-4">
      {data.byCategory.map((c) => {
        const over = c.budget !== null && c.amount > c.budget
        // With a budget the track is the budget. Without one, bars compare categories with each other.
        const share = c.budget ? Math.min(1, c.amount / c.budget) : c.amount / max
        return (
          <li key={c.category}>
            <div className="mb-1.5 flex items-baseline justify-between gap-3"><span>{label(c.category)}</span><span className="tabular-nums"><span className="font-medium">{money(c.amount, family.currency)}</span>{c.budget !== null && <span className="text-sm text-soft"> of {money(c.budget, family.currency)}</span>}</span></div>
            <div className={cx('h-2 rounded-full', !!c.budget && (over ? 'bg-danger-wash' : 'bg-accent-wash'))} aria-hidden><div className={cx('h-full rounded-full', over ? 'bg-danger' : 'bg-accent')} style={{ width: `${share * 100}%` }} /></div>
            {over && <p className="mt-1 text-sm text-danger">{money(c.amount - c.budget!, family.currency)} over budget</p>}
          </li>
        )
      })}
    </ul>
  )
}

export function Finances() {
  const { can, person, member, family } = useSession()
  const [params, setParams] = useSearchParams()
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(params.get('month') ?? '') ? params.get('month')! : localToday().slice(0, 7)
  const query = useData<FinanceMonth>(['finances', month], `/finances?month=${month}`, can('finances.view'))
  const [creating, setCreating] = useState(false)
  const [budgets, setBudgets] = useState(false)
  const [selected, setSelected] = useState<{ id: string; edit: boolean } | null>(null)
  const go = (m: string) => setParams({ month: m }, { replace: true })
  const step = (n: number) => go(addMonths(`${month}-01`, n).slice(0, 7))
  if (!can('finances.view')) return <Page title="Finances"><p className="text-soft">You do not have access to family finances. An administrator can change this.</p></Page>
  const e = query.data?.expenses.find((x) => x.id === selected?.id)
  return (
    <Page title="Finances" actions={<>{can('finances.manage') && query.data && <Button variant="secondary" icon={Target} onClick={() => setBudgets(true)}>Budgets</Button>}{can('finances.create') && <Button icon={Plus} onClick={() => setCreating(true)}>New expense</Button>}</>}>
      <div className="mb-4 flex items-center gap-1"><IconButton icon={ChevronLeft} label="Previous month" onClick={() => step(-1)} /><h2 aria-live="polite" className="min-w-40 text-center text-lg font-semibold">{day(`${month}-01`, { month: 'long', year: 'numeric' })}</h2><IconButton icon={ChevronRight} label="Next month" onClick={() => step(1)} /></div>
      <Load query={query}>{(d) => (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
          <div className="space-y-5">
            <Section title="Spent this month">
              <p className="mb-5 text-4xl font-semibold tracking-tight">{money(d.total, family.currency)}</p>
              <Trend data={d} onPick={go} />
              {d.expenses.some((x) => x.visibility === 'restricted') && <p className="mt-3 text-sm text-soft">Includes restricted expenses only some people can see, so others may see a lower total.</p>}
            </Section>
            <Section title="Expenses">
              {d.expenses.length === 0 ? <Empty icon={Wallet} title="Nothing recorded this month" /> : <ul className="-mx-2">{d.expenses.map((x) => (
                <li key={x.id}><button type="button" onClick={() => setSelected({ id: x.id, edit: false })} className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left hover:bg-sunken"><Avatar member={person(x.paidBy)} size={34} /><span className="min-w-0 flex-1"><span className="flex items-center gap-1.5 font-medium"><span className="truncate">{x.title}</span>{x.visibility === 'restricted' && <EyeOff size={14} className="shrink-0 text-muted" aria-label="Only people involved" />}</span><span className="block truncate text-sm text-soft">{label(x.category)}, {day(x.date)}</span></span><span className="text-right"><span className="block font-medium tabular-nums">{money(x.amount, family.currency)}</span>{x.shares.some((s) => !s.settledAt && s.memberId !== x.paidBy) && <span className="block text-sm text-warn">Open</span>}</span></button></li>
              ))}</ul>}
            </Section>
          </div>
          <div className="space-y-5">
            <Section title="Who owes whom">{d.owed.length === 0 ? <p className="text-soft">Everyone is settled up.</p> : <ul className="space-y-3">{d.owed.map((o) => (
              <li key={o.from + o.to} className="flex items-center gap-2"><Avatar member={person(o.from)} size={28} /><span className="truncate">{o.from === member.id ? 'You' : first(person(o.from).name)}</span><ArrowRight size={15} className="shrink-0 text-muted" aria-label="owes" /><Avatar member={person(o.to)} size={28} /><span className="flex-1 truncate">{o.to === member.id ? 'You' : first(person(o.to).name)}</span><span className="font-medium tabular-nums">{money(o.amount, family.currency)}</span></li>
            ))}</ul>}<p className="mt-3 text-sm text-soft">Across all months. Kinora keeps the record and does not move money.</p></Section>
            {d.byCategory.length > 0 && <Section title="By category"><Categories data={d} /></Section>}
          </div>
        </div>
      )}</Load>
      {creating && <ExpenseForm onClose={() => setCreating(false)} />}
      {budgets && query.data && <BudgetForm data={query.data} onClose={() => setBudgets(false)} />}
      {e && (selected!.edit ? <ExpenseForm expense={e} onClose={() => setSelected(null)} /> : <ExpenseDetails expense={e} onClose={() => setSelected(null)} onEdit={() => setSelected({ id: e.id, edit: true })} />)}
    </Page>
  )
}
