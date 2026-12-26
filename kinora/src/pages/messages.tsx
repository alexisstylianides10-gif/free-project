import { type InfiniteData, useInfiniteQuery } from '@tanstack/react-query'
import { ArrowLeft, MessageCircle, RotateCw, Send, SquarePen, Trash2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { zoned } from '@shared/dates'
import type { Conversation, Message, Thread } from '@shared/types'
import { Avatar, Button, Dialog, Empty, IconButton, Load, Picture, confirm, cx } from '@/components/ui'
import { api } from '@/lib/api'
import { ago, clock, dayName, first, list, zone } from '@/lib/format'
import { refresh, useAction, useData, useSession } from '@/lib/session'
import { Reactions, useStartChat } from './family'

type Pending = { clientId: string; body: string; at: number; failed: string | null }

function useName() {
  const { person, family } = useSession()
  return (c: Conversation) => (c.kind === 'family' ? `${family.name} family` : person(c.withMemberId).name)
}
function Face({ conversation: c, size }: { conversation: Conversation; size: number }) {
  const { person, family } = useSession()
  return c.kind === 'family' ? <Picture imageId={family.imageId} name={family.name} size={size} square /> : <Avatar member={person(c.withMemberId)} size={size} />
}

function Bubble({ m, mine, showName, conversationId }: { m: Message; mine: boolean; showName: boolean; conversationId: string }) {
  const { person } = useSession()
  const react = useAction((v: { emoji: string; on: boolean }) => api('PUT', `/conversations/${conversationId}/${m.id}/reaction`, v), ['messages'])
  const remove = useAction(() => api('DELETE', `/conversations/${conversationId}/${m.id}`), ['messages'])
  return (
    <li className={cx('group flex gap-2.5', mine && 'flex-row-reverse')}>
      {!mine && <span className="w-8 shrink-0">{showName && <Avatar member={person(m.senderId)} size={32} />}</span>}
      <div className={cx('flex max-w-[78%] min-w-0 flex-col', mine && 'items-end')}>
        {showName && !mine && <span className="mb-1 text-sm font-medium text-soft">{first(person(m.senderId).name)}</span>}
        <div className={cx('rounded-2xl px-3.5 py-2 break-words whitespace-pre-wrap', m.deleted ? 'border border-line text-soft italic' : mine ? 'bg-accent-ink text-card' : 'bg-sunken')}>{m.deleted ? 'Message deleted' : m.body}</div>
        <div className={cx('flex items-center gap-1 text-xs text-soft', mine && 'flex-row-reverse')}>
          <time dateTime={new Date(m.createdAt).toISOString()} className="px-1">{clock(m.createdAt)}</time>
          {!m.deleted && <span className={cx('flex items-center transition-opacity', m.reactions.length === 0 && 'opacity-60 group-focus-within:opacity-100 group-hover:opacity-100 md:opacity-0')}>
            <Reactions align={mine ? 'right' : 'left'} reactions={m.reactions} onToggle={(emoji, on) => react.mutate({ emoji, on })} />
            {mine && <IconButton icon={Trash2} label="Delete message" onClick={async () => { if (await confirm({ title: 'Delete this message?', text: 'It is erased for everyone.', action: 'Delete', danger: true })) remove.mutate(undefined) }} />}
          </span>}
        </div>
      </div>
    </li>
  )
}

function ThreadView({ conversation: c }: { conversation: Conversation }) {
  const { member, person } = useSession()
  const title = useName()(c)
  const [text, setText] = useState('')
  const [pending, setPending] = useState<Pending[]>([])
  const scroller = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)
  const before = useRef<number | null>(null)
  const query = useInfiniteQuery<Thread, Error, InfiniteData<Thread>, string[], string>({
    queryKey: ['conversations', c.id], initialPageParam: '',
    queryFn: ({ pageParam }) => api('GET', `/conversations/${c.id}${pageParam ? `?before=${pageParam}` : ''}`),
    getNextPageParam: (last) => (last.hasMore ? String(last.messages[0]!.createdAt) : undefined),
  })
  const messages = query.data ? [...new Map([...query.data.pages].reverse().flatMap((p) => p.messages).map((m) => [m.id, m])).values()] : []
  const waiting = pending.filter((p) => !messages.some((m) => m.clientId === p.clientId))
  const latest = messages.at(-1)

  async function send(p: Pending) {
    setPending((all) => [...all.filter((x) => x.clientId !== p.clientId), { ...p, failed: null }])
    try {
      await api('POST', `/conversations/${c.id}`, { body: p.body, clientId: p.clientId })
      await refresh(['messages'])
      setPending((all) => all.filter((x) => x.clientId !== p.clientId))
    } catch (e) {
      setPending((all) => all.map((x) => (x.clientId === p.clientId ? { ...x, failed: (e as Error).message } : x)))
    }
  }
  const submit = () => {
    if (!text.trim()) return
    atBottom.current = true
    void send({ clientId: crypto.randomUUID(), body: text.trim(), at: Date.now(), failed: null })
    setText('')
  }

  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    if (before.current !== null) {
      // Older messages were added above: hold the reading position.
      el.scrollTop += el.scrollHeight - before.current
      before.current = null
    } else if (atBottom.current) el.scrollTop = el.scrollHeight
  }, [messages.length, waiting.length, latest?.reactions.length])

  const mine = query.data?.pages[0]?.readBy.find((r) => r.memberId === member.id)?.lastReadAt ?? 0
  const latestAt = latest?.createdAt ?? 0
  useEffect(() => {
    const mark = () => {
      if (latestAt > mine && document.visibilityState === 'visible') void api('PUT', `/conversations/${c.id}/read`, { upTo: latestAt }).then(() => refresh(['messages', 'notifications']), () => undefined)
    }
    mark()
    document.addEventListener('visibilitychange', mark)
    return () => document.removeEventListener('visibilitychange', mark)
  }, [c.id, latestAt, mine])

  const seen = latest?.senderId === member.id && !waiting.length ? (query.data?.pages[0]?.readBy ?? []).filter((r) => r.memberId !== member.id && r.lastReadAt >= latest.createdAt).map((r) => first(person(r.memberId).name)) : []
  return (
    <section aria-label={title} className="flex h-dvh flex-col bg-card md:h-full md:rounded-r-2xl">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-line px-3 md:px-5">
        <Link to="/messages" aria-label="All conversations" className="grid size-10 place-items-center rounded-xl md:hidden"><ArrowLeft size={20} /></Link>
        <Face conversation={c} size={38} />
        <div className="min-w-0"><h2 className="truncate font-semibold">{title}</h2>{c.kind === 'direct' && person(c.withMemberId).status && <p className="truncate text-sm text-soft">{person(c.withMemberId).status}</p>}</div>
      </header>
      <div ref={scroller} role="log" aria-label="Messages" tabIndex={0} onScroll={(e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80 }} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 md:px-5">
        <Load query={query}>{() => messages.length === 0 && waiting.length === 0 ? <Empty icon={MessageCircle} title="No messages yet">{c.kind === 'family' ? 'Say hello to everyone.' : 'Only the two of you can read this conversation.'}</Empty> : (
          <ol className="space-y-2">
            {query.hasNextPage && <li className="pb-3 text-center"><Button small variant="secondary" busy={query.isFetchingNextPage} onClick={() => { before.current = scroller.current!.scrollHeight; void query.fetchNextPage() }}>Load earlier messages</Button></li>}
            {messages.map((m, i) => {
              const prev = messages[i - 1]
              const date = zoned(m.createdAt, zone).date
              const newDay = !prev || zoned(prev.createdAt, zone).date !== date
              return [newDay && <li key={date} className="py-3 text-center text-sm text-soft">{dayName(date)}</li>, <Bubble key={m.id} m={m} conversationId={c.id} mine={m.senderId === member.id} showName={newDay || prev?.senderId !== m.senderId || m.createdAt - prev.createdAt > 600_000} />]
            })}
            {waiting.map((p) => (
              <li key={p.clientId} className="flex flex-col items-end">
                <div className="max-w-[78%] rounded-2xl bg-accent-ink px-3.5 py-2 break-words whitespace-pre-wrap text-card opacity-60">{p.body}</div>
                {p.failed ? <span role="alert" className="mt-1 flex items-center gap-2 text-sm text-danger">Not sent. {p.failed}<button type="button" className="inline-flex min-h-9 items-center gap-1 font-medium underline" onClick={() => send(p)}><RotateCw size={14} />Try again</button><button type="button" className="min-h-9 font-medium underline" onClick={() => setPending((all) => all.filter((x) => x !== p))}>Discard</button></span> : <span className="mt-1 text-xs text-soft">Sending</span>}
              </li>
            ))}
            {seen.length > 0 && <li className="text-right text-xs text-soft">Seen by {list(seen)}</li>}
          </ol>
        )}</Load>
      </div>
      <form className="flex shrink-0 items-end gap-2 border-t border-line p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-5" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <textarea aria-label={`Message ${title}`} placeholder="Message" rows={1} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); submit() } }}
          className="field max-h-40 resize-none [field-sizing:content]" />
        <Button type="submit" aria-label="Send" disabled={!text.trim()} className="px-3.5"><Send size={19} /></Button>
      </form>
    </section>
  )
}

export function Messages() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { people, member, person } = useSession()
  const name = useName()
  const query = useData<Conversation[]>(['conversations'], '/conversations')
  const [picking, setPicking] = useState(false)
  const chat = useStartChat()
  const others = people.filter((m) => m.id !== member.id && m.state === 'active')
  useEffect(() => { document.title = 'Messages · Kinora' }, [])
  const current = query.data?.find((c) => c.id === id)
  useEffect(() => {
    if (id && query.data && !query.isFetching && !current) navigate('/messages', { replace: true })
  }, [id, query.data, query.isFetching, current, navigate])
  return (
    <div className={cx('mx-auto max-w-[1240px] md:h-dvh md:p-6', !id && 'px-4 pt-5')}>
      <div className="md:card md:grid md:h-full md:grid-cols-[300px_minmax(0,1fr)] md:overflow-hidden">
        <div className={cx('min-h-0 flex-col border-line md:flex md:border-r', id ? 'hidden' : 'flex')}>
          <header className="flex items-center justify-between pb-3 md:h-16 md:px-5 md:pb-0"><h1 className="text-2xl font-semibold tracking-tight md:text-xl">Messages</h1><IconButton icon={SquarePen} label="New conversation" onClick={() => setPicking(true)} /></header>
          <Load query={query}>{(all) => (
            <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto md:px-2">
              {all.map((c) => (
                <li key={c.id}><Link to={`/messages/${c.id}`} aria-current={c.id === id ? 'page' : undefined} className={cx('flex items-center gap-3 rounded-xl p-2.5', c.id === id ? 'bg-accent-wash' : 'hover:bg-sunken')}>
                  <Face conversation={c} size={46} />
                  <span className="min-w-0 flex-1"><span className="flex items-baseline gap-2"><span className="flex-1 truncate font-medium">{name(c)}</span>{c.lastMessage && <span className="shrink-0 text-xs text-soft">{ago(c.lastMessage.createdAt)}</span>}</span>
                    <span className="flex items-center gap-2"><span className={cx('flex-1 truncate text-sm', c.unread ? 'font-medium' : 'text-soft')}>{c.lastMessage ? (c.lastMessage.deleted ? 'Message deleted' : `${c.lastMessage.senderId === member.id ? 'You: ' : c.kind === 'family' ? `${first(person(c.lastMessage.senderId).name)}: ` : ''}${c.lastMessage.body}`) : 'No messages yet'}</span>{c.unread > 0 && <span aria-label={`${c.unread} unread`} className="grid h-5 min-w-5 place-items-center rounded-full bg-accent-ink px-1.5 text-xs font-semibold text-card">{c.unread}</span>}</span></span>
                </Link></li>
              ))}
            </ul>
          )}</Load>
        </div>
        {current ? <ThreadView key={current.id} conversation={current} /> : <div className="hidden place-items-center md:grid"><Empty icon={MessageCircle} title="Choose a conversation">Direct messages can only be read by the two people in them. Administrators cannot open them.</Empty></div>}
      </div>
      {picking && <Dialog title="New conversation" onClose={() => setPicking(false)}>
        {others.length === 0 ? <p className="text-soft">Nobody else has joined yet.</p> : <ul className="-mx-2">{others.map((m) => <li key={m.id}><button type="button" disabled={chat.isPending} onClick={() => chat.mutate(m.id, { onSuccess: () => setPicking(false) })} className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 text-left hover:bg-sunken"><Avatar member={m} size={38} /><span className="font-medium">{m.name}</span></button></li>)}</ul>}
      </Dialog>}
    </div>
  )
}
