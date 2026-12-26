import { Briefcase, Cake, ImagePlus, Mail, MapPin, Megaphone, MessageCircle, Phone, Pin, PinOff, SmilePlus, X } from 'lucide-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { REACTIONS } from '@shared/constants'
import { ROLE_LABELS } from '@shared/permissions'
import type { Post, Reaction } from '@shared/types'
import { AddMember } from '@/components/members'
import { CommentBox, Comments } from '@/components/task-dialog'
import { Avatar, Button, Dialog, Empty, Field, FormFooter, IconButton, Input, Load, Page, Tabs, Tag, Textarea, confirm, cx, toast } from '@/components/ui'
import { api, mediaUrl } from '@/lib/api'
import { ago, day, first, list } from '@/lib/format'
import { useAction, useSession } from '@/lib/session'
import { upload } from '@/lib/upload'

const TABS = [{ to: '/family', label: 'Members', end: true }, { to: '/family/announcements', label: 'Announcements' }]

export function useStartChat() {
  const navigate = useNavigate()
  return useAction((memberId: string) => api<{ id: string }>('POST', '/conversations/direct', { memberId }), ['messages'], { onDone: (r) => navigate(`/messages/${r.id}`) })
}

export function Members() {
  const { people, member, can, family } = useSession()
  return (
    <Page title="Family" intro={`The ${family.name} family`} actions={can('family.admin') && <AddMember />}>
      <Tabs items={TABS} />
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {people.map((m) => (
          <li key={m.id}>
            <Link to={`/family/${m.id}`} className="card flex h-full items-center gap-4 p-5 transition-colors hover:border-line-strong">
              <Avatar member={m} size={60} />
              <span className="min-w-0"><span className="block truncate font-semibold">{m.name}{m.id === member.id && ' (you)'}</span><span className="block truncate text-sm text-soft">{m.status ?? m.occupation ?? ROLE_LABELS[m.role]}</span>{m.state === 'invited' ? <span className="mt-1.5 block"><Tag>Not joined yet</Tag></span> : m.location && <span className="mt-1 flex items-center gap-1 text-sm text-soft"><MapPin size={14} />{m.location}</span>}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Page>
  )
}

export function MemberProfile() {
  const { id } = useParams()
  const { members, member } = useSession()
  const chat = useStartChat()
  const m = members.find((x) => x.id === id && x.state !== 'removed')
  if (!m) return <Page title="Not found" back={{ to: '/family', label: 'Family' }}><p className="text-soft">This person is not in your family.</p></Page>
  const facts = [
    { icon: Briefcase, label: 'University or occupation', value: m.occupation },
    { icon: MapPin, label: m.livesAway ? 'Living away in' : 'Lives in', value: m.location },
    { icon: Cake, label: 'Birthday', value: m.birthday && day(m.birthday, { day: 'numeric', month: 'long', year: 'numeric' }) },
    { icon: Phone, label: 'Phone', value: m.phone }, { icon: Mail, label: 'Email', value: m.email },
  ].filter((f) => f.value)
  const me = m.id === member.id
  return (
    <Page title={m.name} back={{ to: '/family', label: 'Family' }} actions={me ? <Link to="/settings"><Button variant="secondary">Edit profile</Button></Link> : m.state === 'active' && <Button icon={MessageCircle} busy={chat.isPending} onClick={() => chat.mutate(m.id)}>Message</Button>}>
      <div className="card p-6">
        <div className="flex flex-wrap items-center gap-5"><Avatar member={m} size={96} /><div><Tag tone={m.role === 'admin' ? 'accent' : 'neutral'}>{ROLE_LABELS[m.role]}</Tag>{m.status && <p className="mt-2 text-lg">{m.status}</p>}</div></div>
        {m.about && <p className="mt-5 max-w-prose whitespace-pre-line">{m.about}</p>}
        {facts.length > 0 ? <dl className="mt-6 grid gap-5 border-t border-line pt-6 sm:grid-cols-2">{facts.map((f) => <div key={f.label} className="flex gap-3"><f.icon size={19} className="mt-0.5 shrink-0 text-muted" /><div className="min-w-0"><dt className="text-sm text-soft">{f.label}</dt><dd className="break-words">{f.value}</dd></div></div>)}</dl>
          : <p className="mt-6 text-soft">{me ? 'Your profile is empty. Add what you want your family to know.' : m.state === 'invited' ? `${first(m.name)} has not joined yet.` : `${first(m.name)} has not shared anything else.`}</p>}
      </div>
    </Page>
  )
}

export function PostForm({ post, onClose }: { post?: Post; onClose: () => void }) {
  const [v, set] = useState({ title: post?.title ?? '', body: post?.body ?? '' })
  const [images, setImages] = useState<string[]>([])
  const [uploading, setUploading] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const save = useAction(() => (post ? api('PUT', `/posts/${post.id}`, v) : api('POST', '/posts', { ...v, images })), ['posts'], { done: post ? 'Announcement saved' : 'Announcement published', onDone: onClose })
  return (
    <Dialog title={post ? 'Edit announcement' : 'New announcement'} onClose={onClose} onSubmit={() => save.mutate(undefined)} footer={<FormFooter busy={save.isPending} disabled={!v.body.trim() || uploading} onClose={onClose} label={post ? 'Save' : 'Publish'} />}>
      <Field label="Title" optional><Input autoFocus maxLength={120} value={v.title} onChange={(e) => set({ ...v, title: e.target.value })} /></Field>
      <Field label="What’s the news?"><Textarea rows={5} maxLength={5000} value={v.body} onChange={(e) => set({ ...v, body: e.target.value })} /></Field>
      {!post && <>
        {images.length > 0 && <ul className="grid grid-cols-3 gap-2">{images.map((id) => <li key={id} className="relative"><img src={mediaUrl(id, true)} alt="" className="aspect-square w-full rounded-xl object-cover" /><button type="button" aria-label="Remove picture" onClick={() => setImages(images.filter((x) => x !== id))} className="absolute top-1.5 right-1.5 grid size-8 place-items-center rounded-full bg-black/60 text-white"><X size={16} /></button></li>)}</ul>}
        <Button small variant="secondary" icon={ImagePlus} busy={uploading} disabled={images.length >= 6} onClick={() => input.current?.click()}>Add pictures</Button>
        <input ref={input} type="file" accept="image/*" multiple className="hidden" aria-label="Choose pictures" onChange={async (e) => {
          const files = [...(e.target.files ?? [])].slice(0, 6 - images.length)
          e.target.value = ''
          setUploading(true)
          for (const file of files) await upload('post', file).then((id) => setImages((x) => [...x, id]), (err) => toast(err.message, 'error'))
          setUploading(false)
        }} />
      </>}
    </Dialog>
  )
}

export function Reactions({ reactions, onToggle, align = 'left' }: { reactions: Reaction[]; onToggle: (emoji: string, on: boolean) => void; align?: 'left' | 'right' }) {
  const { member, person } = useSession()
  const [open, setOpen] = useState(false)
  return (
    <div className="relative flex flex-wrap items-center gap-1.5">
      {reactions.map((r) => {
        const on = r.memberIds.includes(member.id)
        const names = list(r.memberIds.map((id) => first(person(id).name)))
        return <button key={r.emoji} type="button" aria-pressed={on} aria-label={`${r.emoji} ${names}`} title={names} onClick={() => onToggle(r.emoji, !on)} className={cx('flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-sm', on ? 'border-accent bg-accent-wash' : 'border-line bg-card hover:bg-sunken')}>{r.emoji}<span className="font-medium">{r.memberIds.length}</span></button>
      })}
      <IconButton icon={SmilePlus} label="React" aria-expanded={open} onClick={() => setOpen(!open)} />
      {open && <div className={cx('absolute bottom-full z-10 mb-1 flex rounded-full border border-line bg-card p-1 shadow-pop', align === 'right' ? 'right-0' : 'left-0')}>{REACTIONS.map((e) => <button key={e} type="button" aria-label={`React ${e}`} onClick={() => { onToggle(e, !reactions.find((r) => r.emoji === e)?.memberIds.includes(member.id)); setOpen(false) }} className="grid size-10 place-items-center rounded-full text-xl hover:bg-sunken">{e}</button>)}</div>}
    </div>
  )
}

function PostCard({ post: p, onEdit, onImage }: { post: Post; onEdit: () => void; onImage: (id: string) => void }) {
  const { person, can, member } = useSession()
  const [showComments, setShowComments] = useState(p.comments.length > 0 && p.comments.length <= 3)
  const react = useAction((v: { emoji: string; on: boolean }) => api('PUT', `/posts/${p.id}/reaction`, v), ['posts'])
  const comment = useAction((body: string) => api('POST', `/posts/${p.id}/comments`, { body }), ['posts'])
  const removeComment = useAction((id: string) => api('DELETE', `/posts/${p.id}/comments/${id}`), ['posts'])
  const pin = useAction((pinned: boolean) => api('PUT', `/posts/${p.id}/pin`, { pinned }), ['posts'])
  const remove = useAction(() => api('DELETE', `/posts/${p.id}`), ['posts'], { done: 'Announcement deleted' })
  return (
    <article className="card p-5">
      <header className="mb-3 flex items-center gap-3">
        <Avatar member={person(p.authorId)} size={40} />
        <div className="min-w-0 flex-1"><p className="truncate font-medium">{person(p.authorId).name}</p><p className="text-sm text-soft"><time dateTime={new Date(p.createdAt).toISOString()}>{ago(p.createdAt)}</time></p></div>
        {p.pinned && <Tag tone="accent"><Pin size={13} />Pinned</Tag>}
      </header>
      {p.title && <h2 className="mb-1 text-lg font-semibold">{p.title}</h2>}
      <p className="max-w-prose break-words whitespace-pre-line">{p.body}</p>
      {p.images.length > 0 && <div className={cx('mt-4 grid gap-2', p.images.length > 1 && 'grid-cols-2', p.images.length > 4 && 'sm:grid-cols-3')}>{p.images.map((id) => <button key={id} type="button" onClick={() => onImage(id)} aria-label="Open picture"><img loading="lazy" src={mediaUrl(id, p.images.length > 1)} alt="" className={cx('w-full rounded-xl object-cover', p.images.length > 1 ? 'aspect-[4/3]' : 'max-h-[460px]')} /></button>)}</div>}
      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1">
        <Reactions reactions={p.reactions} onToggle={(emoji, on) => react.mutate({ emoji, on })} />
        <Button small variant="ghost" aria-expanded={showComments} icon={MessageCircle} onClick={() => setShowComments(!showComments)}>{p.comments.length ? `${p.comments.length} ${p.comments.length === 1 ? 'comment' : 'comments'}` : 'Comment'}</Button>
        <span className="ml-auto flex">
          {can('posts.manage') && <IconButton icon={p.pinned ? PinOff : Pin} label={p.pinned ? 'Unpin' : 'Pin to the top'} onClick={() => pin.mutate(!p.pinned)} />}
          {p.canEdit && <Button small variant="ghost" onClick={onEdit}>Edit</Button>}
          {(p.canEdit || can('posts.manage')) && <Button small variant="ghost" onClick={async () => { if (await confirm({ title: 'Delete this announcement?', text: 'Its pictures and comments go with it.', action: 'Delete', danger: true })) remove.mutate(undefined) }}>Delete</Button>}
        </span>
      </div>
      {showComments && <div className="mt-4 space-y-4 border-t border-line pt-4"><Comments items={p.comments} canDelete={(c) => c.authorId === member.id || can('posts.manage')} onDelete={(id) => removeComment.mutate(id)} /><CommentBox busy={comment.isPending} onSend={comment.mutateAsync} /></div>}
    </article>
  )
}

export function Announcements() {
  const { can } = useSession()
  const [form, setForm] = useState<{ post?: Post } | null>(null)
  const [image, setImage] = useState<string | null>(null)
  const query = useInfiniteQuery({
    queryKey: ['posts'], initialPageParam: '',
    queryFn: ({ pageParam }) => api<Post[]>('GET', `/posts${pageParam ? `?before=${pageParam}` : ''}`),
    getNextPageParam: (last) => { const recent = last.filter((p) => !p.pinned); return recent.length === 20 ? String(recent.at(-1)!.createdAt) : undefined },
  })
  return (
    <Page title="Family" actions={can('posts.create') && <Button icon={Megaphone} onClick={() => setForm({})}>New announcement</Button>}>
      <Tabs items={TABS} />
      <div className="mx-auto max-w-2xl">
        <Load query={query}>{(d) => {
          const posts = d.pages.flat()
          return posts.length === 0 ? <Empty icon={Megaphone} title="No announcements yet">Share news that everyone should see, like a holiday or someone coming home.</Empty> : (
            <div className="space-y-5">
              {posts.map((p) => <PostCard key={p.id} post={p} onEdit={() => setForm({ post: p })} onImage={setImage} />)}
              {query.hasNextPage && <div className="text-center"><Button variant="secondary" busy={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>Show earlier</Button></div>}
            </div>
          )
        }}</Load>
      </div>
      {form && <PostForm {...form} onClose={() => setForm(null)} />}
      {image && <Dialog wide title="Picture" onClose={() => setImage(null)}><img src={mediaUrl(image)} alt="" className="mx-auto max-h-[70dvh] rounded-xl" /></Dialog>}
    </Page>
  )
}
