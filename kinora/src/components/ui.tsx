import { Check, ChevronLeft, ImagePlus, Loader2, X } from 'lucide-react'
import {
  type ButtonHTMLAttributes, type ComponentType, type FormEvent, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes,
  createContext, useContext, useEffect, useId, useRef, useState, useSyncExternalStore,
} from 'react'
import { Link, NavLink } from 'react-router'
import type { Member } from '@shared/types'
import { ApiError, mediaUrl } from '@/lib/api'
import { first } from '@/lib/format'
import { upload } from '@/lib/upload'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')
type Icon = ComponentType<{ size?: number; className?: string; strokeWidth?: number }>

/* ---------- Buttons ---------- */
const VARIANTS = {
  primary: 'bg-primary text-on-primary hover:bg-primary-hover',
  secondary: 'border border-line-strong bg-card hover:bg-sunken',
  ghost: 'text-soft hover:bg-sunken hover:text-ink',
  danger: 'bg-danger-wash text-danger hover:brightness-95',
}
interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> { variant?: keyof typeof VARIANTS; busy?: boolean; icon?: Icon; small?: boolean }
export function Button({ variant = 'primary', busy, icon: I, small, className, children, disabled, type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type} disabled={disabled || busy} aria-busy={busy || undefined}
      className={cx('inline-flex shrink-0 items-center justify-center gap-2 rounded-xl font-medium transition-colors disabled:opacity-55', small ? 'min-h-9 px-3 text-sm' : 'min-h-11 px-4', VARIANTS[variant], className)}
      {...props}
    >
      {busy ? <Loader2 size={17} className="animate-spin" /> : I && <I size={small ? 16 : 18} />}
      {children}
    </button>
  )
}
export function IconButton({ icon: I, label, className, active, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: Icon; label: string; active?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} className={cx('grid size-11 shrink-0 place-items-center rounded-xl text-soft transition-colors hover:bg-sunken hover:text-ink disabled:opacity-40 md:size-9', active && 'bg-sunken text-ink', className)} {...props}>
      <I size={19} />
    </button>
  )
}

/* ---------- Forms ---------- */
const FieldId = createContext<{ id: string; hint?: string; invalid?: boolean } | null>(null)
export function Field({ label, hint, error, optional, children }: { label: string; hint?: ReactNode; error?: string | null; optional?: boolean; children: ReactNode }) {
  const id = useId()
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="flex items-baseline justify-between text-sm font-medium">
        {label}
        {optional && <span className="font-normal text-soft">Optional</span>}
      </label>
      <FieldId.Provider value={{ id, hint: hint || error ? `${id}-hint` : undefined, invalid: !!error }}>{children}</FieldId.Provider>
      {(error || hint) && <p id={`${id}-hint`} className={cx('text-sm', error ? 'text-danger' : 'text-soft')}>{error || hint}</p>}
    </div>
  )
}
function useField() {
  const f = useContext(FieldId)
  return f ? { id: f.id, 'aria-describedby': f.hint, 'aria-invalid': f.invalid || undefined } : {}
}
export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <input {...useField()} className={cx('field', className)} {...p} />
export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...useField()} rows={3} className={cx('field resize-y', className)} {...p} />
export const Select = ({ className, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => <select {...useField()} className={cx('field', className)} {...p} />
export function MemberSelect({ people, none, ...p }: SelectHTMLAttributes<HTMLSelectElement> & { people: Member[]; none?: string }) {
  return (
    <Select {...p}>
      {none && <option value="">{none}</option>}
      {people.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
    </Select>
  )
}
export function Switch({ checked, onChange, label, disabled, hideLabel, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; hideLabel?: boolean; hint?: string }) {
  return (
    <label className={cx('flex min-h-11 items-center justify-between gap-4', disabled && 'opacity-55')}>
      <span className={hideLabel ? 'sr-only' : ''}>{label}{hint && <span className="block text-sm text-soft">{hint}</span>}</span>
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span aria-hidden className="relative h-6 w-10 shrink-0 rounded-full bg-line-strong transition-colors after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:bg-accent peer-checked:after:translate-x-4 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent" />
    </label>
  )
}
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-xl bg-sunken p-1">
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}
          className={cx('min-h-9 flex-1 rounded-lg px-3 text-sm font-medium transition-colors', value === o.value ? 'bg-card text-ink shadow-card' : 'text-soft hover:text-ink')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
export function MemberPicker({ people, value, onChange, label }: { people: Member[]; value: string[]; onChange: (v: string[]) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {people.map((m) => {
        const on = value.includes(m.id)
        return (
          <button key={m.id} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== m.id) : [...value, m.id])}
            className={cx('flex min-h-10 items-center gap-2 rounded-full border py-1 pr-3.5 pl-1.5 text-sm transition-colors', on ? 'border-accent bg-accent-wash text-accent-ink' : 'border-line-strong hover:bg-sunken')}>
            {on ? <span className="grid size-7 place-items-center rounded-full bg-accent text-white"><Check size={15} /></span> : <Avatar member={m} size={28} />}
            {first(m.name)}
          </button>
        )
      })}
    </div>
  )
}
export function ImagePicker({ value, onChange, kind, name, busy, setBusy }: { value: string | null; onChange: (id: string | null) => void; kind: 'avatar' | 'family'; name: string; busy: boolean; setBusy: (b: boolean) => void }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="flex items-center gap-4">
      <Picture imageId={value} name={name} size={72} square={kind === 'family'} />
      <div className="flex flex-wrap gap-2">
        <Button small variant="secondary" icon={ImagePlus} busy={busy} onClick={() => input.current?.click()}>{value ? 'Change picture' : 'Add picture'}</Button>
        {value && !busy && <Button small variant="ghost" onClick={() => onChange(null)}>Remove</Button>}
      </div>
      <input ref={input} type="file" accept="image/*" className="hidden" aria-label="Choose a picture" onChange={async (e) => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file) return
        setBusy(true)
        try {
          onChange(await upload(kind, file))
        } catch (err) {
          toast((err as Error).message, 'error')
        } finally {
          setBusy(false)
        }
      }} />
    </div>
  )
}

/* ---------- People ---------- */
const TONES = ['#5279C7', '#B4637A', '#2F8F83', '#C0822B', '#8A63C0', '#64748B']
export function Picture({ imageId, name, size, square }: { imageId: string | null; name: string; size: number; square?: boolean }) {
  const [broken, setBroken] = useState<string | null>(null)
  const shape = square ? 'rounded-[28%]' : 'rounded-full'
  if (imageId && broken !== imageId) return <img src={mediaUrl(imageId)} alt="" width={size} height={size} onError={() => setBroken(imageId)} className={cx('shrink-0 object-cover', shape)} style={{ width: size, height: size }} />
  const words = name.trim().split(/\s+/)
  const initials = ((words[0]?.[0] ?? '') + (words.length > 1 ? words.at(-1)![0]! : '')).toUpperCase()
  const tone = TONES[[...name].reduce((n, ch) => (n * 31 + ch.codePointAt(0)!) >>> 0, 7) % TONES.length]!
  return <span aria-hidden className={cx('tint inline-grid shrink-0 place-items-center font-semibold', shape)} style={{ width: size, height: size, fontSize: size * 0.37, ['--tint' as string]: tone }}>{initials}</span>
}
export const Avatar = ({ member, size = 36 }: { member: Member; size?: number }) => <Picture imageId={member.imageId} name={member.name} size={size} />
export function AvatarStack({ members, max = 4, size = 26 }: { members: Member[]; max?: number; size?: number }) {
  if (!members.length) return null
  return (
    <span className="flex items-center" role="img" aria-label={members.map((m) => m.name).join(', ')}>
      {members.slice(0, max).map((m, i) => <span key={m.id} className={cx('rounded-full ring-2 ring-card', i > 0 && '-ml-1.5')}><Avatar member={m} size={size} /></span>)}
      {members.length > max && <span className="ml-1 text-sm text-soft">+{members.length - max}</span>}
    </span>
  )
}

/* ---------- Layout pieces ---------- */
export function Page({ title, actions, children, back, wide, intro }: { title: string; actions?: ReactNode; children: ReactNode; back?: { to: string; label: string }; wide?: boolean; intro?: ReactNode }) {
  useEffect(() => {
    document.title = `${title} · Kinora`
  }, [title])
  return (
    <div className={cx('mx-auto w-full px-4 pt-5 pb-10 md:px-8 md:pt-9', wide ? 'max-w-[1240px]' : 'max-w-[1040px]')}>
      {back && <Link to={back.to} className="mb-2 -ml-1 inline-flex min-h-9 items-center gap-1 text-sm text-soft hover:text-ink"><ChevronLeft size={16} />{back.label}</Link>}
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight md:text-[28px]">{title}</h1>
          {intro && <p className="mt-1 text-soft">{intro}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      {children}
    </div>
  )
}
export function Tabs({ items }: { items: { to: string; label: string; end?: boolean }[] }) {
  return (
    <nav className="mb-6 flex gap-6 overflow-x-auto border-b border-line [scrollbar-width:none]">
      {items.map((t) => (
        <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => cx('-mb-px flex min-h-11 items-center border-b-2 font-medium whitespace-nowrap transition-colors', isActive ? 'border-accent' : 'border-transparent text-soft hover:text-ink')}>{t.label}</NavLink>
      ))}
    </nav>
  )
}
export function Section({ title, action, children, className }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('card p-5', className)}>
      <div className="mb-3 flex min-h-8 items-center justify-between gap-3"><h2 className="font-semibold">{title}</h2>{action}</div>
      {children}
    </section>
  )
}
export function Empty({ icon: I, title, children, action }: { icon: Icon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-4 py-12 text-center">
      <I size={30} strokeWidth={1.5} className="mb-3 text-muted" />
      <p className="font-medium">{title}</p>
      {children && <p className="mt-1 max-w-sm text-soft">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}
const TAGS = { neutral: 'bg-sunken text-soft', accent: 'bg-accent-wash text-accent-ink', good: 'bg-good-wash text-good', warn: 'bg-warn-wash text-warn', danger: 'bg-danger-wash text-danger' }
export const Tag = ({ tone = 'neutral', children }: { tone?: keyof typeof TAGS; children: ReactNode }) => <span className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[13px] font-medium whitespace-nowrap', TAGS[tone])}>{children}</span>
export const Spinner = () => <div role="status" className="grid place-items-center py-16 text-muted"><Loader2 className="animate-spin" /><span className="sr-only">Loading</span></div>

/** Shows loading and failure states, then the content. */
export function Load<T>({ query, children }: { query: { data: T | undefined; error: Error | null; isPending: boolean; refetch: () => unknown }; children: (data: T) => ReactNode }) {
  if (query.data !== undefined) return <>{children(query.data)}</>
  if (query.isPending && !query.error) return <Spinner />
  const e = query.error
  return (
    <div role="alert" className="flex flex-col items-center gap-3 py-14 text-center">
      <p className="text-soft">{e instanceof ApiError && e.offline ? 'This cannot be shown while you are offline.' : e?.message}</p>
      <Button small variant="secondary" onClick={() => query.refetch()}>Try again</Button>
    </div>
  )
}

/* ---------- Dialogs ---------- */
export function Dialog({ title, onClose, children, footer, wide, onSubmit }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean; onSubmit?: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current!
    if (!d.open) d.showModal()
    document.documentElement.style.overflow = 'hidden'
    return () => {
      if (!document.querySelector('dialog[open]:not([data-closing])')) document.documentElement.style.overflow = ''
      else if (document.querySelectorAll('dialog[open]').length <= 1) document.documentElement.style.overflow = ''
    }
  }, [])
  const inner = (
    <>
      <header className="flex items-center justify-between gap-3 border-b border-line py-3 pr-3 pl-5">
        <h2 id={id} className="text-lg font-semibold">{title}</h2>
        <IconButton icon={X} label="Close" onClick={onClose} />
      </header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-5">{children}</div>
      {footer && <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</footer>}
    </>
  )
  const box = 'flex max-h-[92dvh] flex-col md:max-h-[86dvh]'
  return (
    <dialog
      ref={ref} aria-labelledby={id}
      onCancel={(e) => { e.preventDefault(); onClose() }}
      onMouseDown={(e) => { if (e.target === ref.current) onClose() }}
      className={cx('m-0 mt-auto w-full max-w-none rounded-t-3xl bg-card p-0 text-ink shadow-pop md:m-auto md:rounded-2xl', wide ? 'md:max-w-2xl' : 'md:max-w-lg')}
    >
      {onSubmit ? <form noValidate className={box} onSubmit={(e: FormEvent) => { e.preventDefault(); e.stopPropagation(); onSubmit() }}>{inner}</form> : <div className={box}>{inner}</div>}
    </dialog>
  )
}
/** Usual footer: optional delete on the left, cancel and save on the right. */
export function FormFooter({ busy, onClose, onDelete, label = 'Save', disabled }: { busy?: boolean; onClose: () => void; onDelete?: () => void; label?: string; disabled?: boolean }) {
  return (
    <>
      {onDelete && <Button variant="danger" className="mr-auto" onClick={onDelete}>Delete</Button>}
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button type="submit" busy={busy} disabled={disabled}>{label}</Button>
    </>
  )
}

/* ---------- Toasts and confirmation ---------- */
type Toast = { id: number; text: string; tone: 'info' | 'error' }
type Question = { title: string; text?: string; action: string; danger?: boolean; answer: (yes: boolean) => void }
let toasts: Toast[] = []
let question: Question | null = null
let version = 0
const watchers = new Set<() => void>()
const emit = () => { version++; for (const w of watchers) w() }
export function toast(text: string, tone: Toast['tone'] = 'info') {
  const id = Math.random()
  toasts = [...toasts.filter((t) => t.text !== text), { id, text, tone }].slice(-3)
  emit()
  setTimeout(() => { toasts = toasts.filter((t) => t.id !== id); emit() }, tone === 'error' ? 7000 : 3500)
}
export const confirm = (q: Omit<Question, 'answer'>) => new Promise<boolean>((resolve) => {
  question = { ...q, answer: (yes) => { question = null; emit(); resolve(yes) } }
  emit()
})
export function Overlays() {
  useSyncExternalStore((w) => (watchers.add(w), () => void watchers.delete(w)), () => version)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // A popover sits in the top layer, so messages stay visible above open dialogs.
    const el = box.current
    if (!el?.showPopover) return
    if (el.matches(':popover-open')) el.hidePopover()
    if (toasts.length) el.showPopover()
  })
  return (
    <>
      {question && (
        <Dialog title={question.title} onClose={() => question?.answer(false)} footer={<>
          <Button variant="ghost" onClick={() => question?.answer(false)}>Cancel</Button>
          <Button variant={question.danger ? 'danger' : 'primary'} onClick={() => question?.answer(true)}>{question.action}</Button>
        </>}>
          <p className="text-soft">{question.text}</p>
        </Dialog>
      )}
      <div ref={box} popover="manual" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-auto overflow-visible bottom-[calc(5rem+env(safe-area-inset-bottom))] m-0 w-full flex-col items-center gap-2 border-0 bg-transparent px-4 open:flex md:bottom-8">
        {toasts.map((t) => <div key={t.id} role={t.tone === 'error' ? 'alert' : 'status'} className={cx('max-w-md rounded-xl px-4 py-3 text-sm font-medium shadow-pop', t.tone === 'error' ? 'border border-danger/30 bg-danger-wash text-danger' : 'bg-primary text-on-primary')}>{t.text}</div>)}
      </div>
    </>
  )
}
