import { useInfiniteQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, FolderPlus, Images, ImagePlus, Lock, Play, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { zoned } from '@shared/dates'
import type { Album, Memory } from '@shared/types'
import { Avatar, Button, Dialog, Empty, Field, FormFooter, IconButton, Input, Load, Page, Segmented, Select, Tabs, Textarea, confirm, cx, toast } from '@/components/ui'
import { api, mediaUrl } from '@/lib/api'
import { day, localToday, zone } from '@/lib/format'
import { useAction, useData, useSession } from '@/lib/session'
import { upload } from '@/lib/upload'

const TABS = [{ to: '/memories', label: 'Photos and videos', end: true }, { to: '/memories/albums', label: 'Albums' }]
type Feed = { years: { year: string; count: number }[]; hasMore: boolean; items: Memory[] }
type Details = { caption: string; takenOn: string; albumId: string; visibility: Memory['visibility'] }

function DetailFields({ v, set, caption }: { v: Details; set: (v: Details) => void; caption: string }) {
  const albums = useData<Album[]>(['albums'], '/memories/albums')
  return <>
    <Field label={caption} optional><Textarea rows={2} maxLength={500} value={v.caption} onChange={(e) => set({ ...v, caption: e.target.value })} /></Field>
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <Field label="Date"><Input type="date" max={localToday()} value={v.takenOn} onChange={(e) => set({ ...v, takenOn: e.target.value })} /></Field>
      <Field label="Album" optional><Select value={v.albumId} onChange={(e) => set({ ...v, albumId: e.target.value })}><option value="">None</option>{albums.data?.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</Select></Field>
    </div>
    <Segmented label="Who can see it" value={v.visibility} onChange={(visibility) => set({ ...v, visibility })} options={[{ value: 'family', label: 'Whole family' }, { value: 'private', label: 'Only me' }]} />
  </>
}

export function UploadDialog({ albumId, onClose }: { albumId?: string; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<{ file: File; url: string }[]>([])
  const [v, set] = useState<Details>({ caption: '', takenOn: localToday(), albumId: albumId ?? '', visibility: 'family' })
  const [progress, setProgress] = useState(0)
  const urls = useRef<string[]>([])
  // Uploaded files are remembered, so trying again after a failure does not send them twice.
  const sent = useRef(new Map<File, string>())
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), [])
  const save = useAction(async () => {
    setProgress(0)
    for (const [i, { file }] of files.entries()) {
      if (!sent.current.has(file)) sent.current.set(file, await upload('memory', file))
      setProgress(i + 1)
    }
    await api('POST', '/memories', { ...v, albumId: v.albumId || null, mediaIds: files.map((f) => sent.current.get(f.file)) })
  }, ['memories'], { done: files.length === 1 ? 'Memory added' : 'Memories added', onDone: onClose })
  return (
    <Dialog wide title="Add memories" onClose={() => { if (!save.isPending) onClose() }} onSubmit={() => save.mutate(undefined)} footer={<FormFooter busy={save.isPending} disabled={!files.length || !v.takenOn} onClose={onClose} label={save.isPending ? `Uploading ${Math.min(progress + 1, files.length)} of ${files.length}` : 'Add'} />}>
      {files.length > 0 && <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">{files.map((f) => <li key={f.url} className="relative aspect-square overflow-hidden rounded-xl bg-sunken">{f.file.type.startsWith('video/') ? <video src={f.url} muted playsInline className="size-full object-cover" /> : <img src={f.url} alt="" className="size-full object-cover" />}{!save.isPending && <button type="button" aria-label={`Remove ${f.file.name}`} onClick={() => setFiles(files.filter((x) => x !== f))} className="absolute top-1 right-1 grid size-8 place-items-center rounded-full bg-black/60 text-white"><X size={15} /></button>}</li>)}</ul>}
      <Button variant="secondary" icon={ImagePlus} disabled={save.isPending} onClick={() => input.current?.click()} className={files.length ? '' : 'min-h-28 w-full border-dashed'}>{files.length ? 'Add more' : 'Choose photos or videos'}</Button>
      <input ref={input} type="file" multiple accept="image/*,video/mp4,video/webm,video/quicktime" className="hidden" aria-label="Choose photos or videos" onChange={(e) => {
        const picked = [...(e.target.files ?? [])]
        e.target.value = ''
        if (files.length + picked.length > 50) toast('You can add up to 50 at a time.', 'error')
        const next = picked.slice(0, 50 - files.length).map((file) => ({ file, url: URL.createObjectURL(file) }))
        urls.current.push(...next.map((n) => n.url))
        // Phones record when a picture was taken. Use the first one as the suggested date.
        if (!files.length && next[0]) set({ ...v, takenOn: zoned(next[0].file.lastModified, zone).date })
        setFiles([...files, ...next])
      }} />
      <DetailFields v={v} set={set} caption={files.length > 1 ? 'Caption for all of them' : 'Caption'} />
    </Dialog>
  )
}

function EditMemory({ memory: m, onClose }: { memory: Memory; onClose: () => void }) {
  const [v, set] = useState<Details>({ caption: m.caption ?? '', takenOn: m.takenOn, albumId: m.albumId ?? '', visibility: m.visibility })
  const save = useAction(() => api('PUT', `/memories/${m.id}`, { ...v, albumId: v.albumId || null }), ['memories'], { done: 'Saved', onDone: onClose })
  return <Dialog title="Edit memory" onClose={onClose} onSubmit={() => save.mutate(undefined)} footer={<FormFooter busy={save.isPending} disabled={!v.takenOn} onClose={onClose} />}><DetailFields v={v} set={set} caption="Caption" /></Dialog>
}

function Viewer({ items, index, onMove, onClose }: { items: Memory[]; index: number; onMove: (i: number) => void; onClose: () => void }) {
  const { person } = useSession()
  const m = items[index]!
  const [editing, setEditing] = useState(false)
  const remove = useAction(() => api('DELETE', `/memories/${m.id}`), ['memories'], { done: 'Memory deleted', onDone: onClose })
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (editing || (e.target as HTMLElement).tagName === 'VIDEO') return
      if (e.key === 'ArrowLeft' && index > 0) onMove(index - 1)
      if (e.key === 'ArrowRight' && index < items.length - 1) onMove(index + 1)
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [index, items.length, onMove, editing])
  if (editing) return <EditMemory memory={m} onClose={() => setEditing(false)} />
  return (
    <Dialog wide title={day(m.takenOn, { day: 'numeric', month: 'long', year: 'numeric' })} onClose={onClose} footer={<>
      <span className="mr-auto flex"><IconButton icon={ChevronLeft} label="Previous" disabled={index === 0} onClick={() => onMove(index - 1)} /><IconButton icon={ChevronRight} label="Next" disabled={index === items.length - 1} onClick={() => onMove(index + 1)} /></span>
      {m.canEdit && <><Button variant="danger" onClick={async () => { if (await confirm({ title: 'Delete this memory?', text: 'The file is removed for everyone and cannot be brought back.', action: 'Delete', danger: true })) remove.mutate(undefined) }}>Delete</Button><Button variant="secondary" onClick={() => setEditing(true)}>Edit</Button></>}
    </>}>
      <div className="grid min-h-60 place-items-center rounded-xl bg-sunken">{m.video ? <video key={m.id} src={mediaUrl(m.mediaId)} poster={m.hasThumb ? mediaUrl(m.mediaId, true) : undefined} controls playsInline className="max-h-[60dvh] w-full rounded-xl" /> : <img key={m.id} src={mediaUrl(m.mediaId)} alt={m.caption ?? 'Family photo'} className="max-h-[60dvh] rounded-xl" />}</div>
      {m.caption && <p className="text-lg whitespace-pre-line">{m.caption}</p>}
      <p className="flex items-center gap-2.5 text-soft"><Avatar member={person(m.uploadedBy)} size={28} />Added by {person(m.uploadedBy).name}{m.visibility === 'private' && <span className="flex items-center gap-1"><Lock size={15} />Only you can see this</span>}</p>
    </Dialog>
  )
}

export function Memories() {
  const { can } = useSession()
  const [params, setParams] = useSearchParams()
  const year = params.get('year') ?? ''
  const album = params.get('album') ?? ''
  const albums = useData<Album[]>(['albums'], '/memories/albums', !!album)
  const current = albums.data?.find((a) => a.id === album)
  const [uploading, setUploading] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const query = useInfiniteQuery({
    queryKey: ['memories', year, album], initialPageParam: 0,
    queryFn: ({ pageParam }) => api<Feed>('GET', `/memories?before=${pageParam}${year ? `&year=${year}` : ''}${album ? `&album=${album}` : ''}`),
    getNextPageParam: (last, pages) => (last.hasMore ? pages.length * 60 : undefined),
  })
  const items = [...new Map((query.data?.pages.flatMap((p) => p.items) ?? []).map((m) => [m.id, m])).values()]
  const index = items.findIndex((m) => m.id === open)
  const months = [...new Set(items.map((m) => m.takenOn.slice(0, 7)))]
  return (
    <Page wide title={album ? current?.title ?? 'Album' : 'Memories'} back={album ? { to: '/memories/albums', label: 'Albums' } : undefined} intro={current?.description} actions={can('memories.upload') && <Button icon={ImagePlus} onClick={() => setUploading(true)}>Add memories</Button>}>
      {!album && <Tabs items={TABS} />}
      <Load query={query}>{(d) => <>
        {!album && d.pages[0]!.years.length > 1 && <div role="group" aria-label="Year" className="mb-6 flex gap-2 overflow-x-auto [scrollbar-width:none]">{[{ year: '', count: 0 }, ...d.pages[0]!.years].map((y) => <button key={y.year} type="button" aria-pressed={y.year === year} onClick={() => setParams(y.year ? { year: y.year } : {}, { replace: true })} className={cx('min-h-10 rounded-full border px-4 text-sm font-medium', y.year === year ? 'border-accent bg-accent-wash text-accent-ink' : 'border-line-strong hover:bg-sunken')}>{y.year || 'All years'}</button>)}</div>}
        {items.length === 0 ? <Empty icon={Images} title={album ? 'This album is empty' : 'No memories yet'}>Photos and videos stay private to your family.</Empty> : (
          <div className="space-y-8">{months.map((month) => (
            <section key={month}><h2 className="mb-3 font-semibold">{day(`${month}-01`, { month: 'long', year: 'numeric' })}</h2>
              <ul className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 sm:gap-2.5 lg:grid-cols-6">{items.filter((m) => m.takenOn.startsWith(month)).map((m) => (
                <li key={m.id}><button type="button" onClick={() => setOpen(m.id)} aria-label={`${m.video ? 'Video' : 'Photo'}, ${m.caption ?? day(m.takenOn)}`} className="relative block aspect-square w-full overflow-hidden rounded-xl bg-sunken">
                  {m.video && !m.hasThumb ? <span className="grid size-full place-items-center text-muted"><Play size={28} /></span> : <img loading="lazy" decoding="async" src={mediaUrl(m.mediaId, m.hasThumb)} alt="" className="size-full object-cover" />}
                  {m.video && <span className="absolute bottom-1.5 left-1.5 grid size-7 place-items-center rounded-full bg-black/60 text-white"><Play size={14} /></span>}
                  {m.visibility === 'private' && <span className="absolute top-1.5 right-1.5 grid size-7 place-items-center rounded-full bg-black/60 text-white"><Lock size={14} /></span>}
                </button></li>
              ))}</ul></section>
          ))}{query.hasNextPage && <div className="text-center"><Button variant="secondary" busy={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>Show more</Button></div>}</div>
        )}
      </>}</Load>
      {uploading && <UploadDialog albumId={album} onClose={() => setUploading(false)} />}
      {index >= 0 && <Viewer items={items} index={index} onMove={(i) => setOpen(items[i]!.id)} onClose={() => setOpen(null)} />}
    </Page>
  )
}

function AlbumForm({ album, onClose }: { album?: Album; onClose: () => void }) {
  const [v, set] = useState({ title: album?.title ?? '', description: album?.description ?? '', date: album?.date ?? '' })
  const save = useAction(() => { const body = { ...v, date: v.date || null }; return album ? api('PUT', `/memories/albums/${album.id}`, body) : api('POST', '/memories/albums', body) }, ['memories'], { done: album ? 'Album saved' : 'Album created', onDone: onClose })
  const remove = useAction(() => api('DELETE', `/memories/albums/${album!.id}`), ['memories'], { done: 'Album deleted', onDone: onClose })
  return (
    <Dialog title={album ? 'Edit album' : 'New album'} onClose={onClose} onSubmit={() => save.mutate(undefined)} footer={<FormFooter busy={save.isPending} disabled={!v.title.trim()} onClose={onClose} label={album ? 'Save' : 'Create album'} onDelete={album && (async () => { if (await confirm({ title: 'Delete this album?', text: 'The photos and videos in it are kept.', action: 'Delete album', danger: true })) remove.mutate(undefined) })} />}>
      <Field label="Name"><Input autoFocus maxLength={100} value={v.title} onChange={(e) => set({ ...v, title: e.target.value })} /></Field>
      <Field label="Date" optional><Input type="date" value={v.date} onChange={(e) => set({ ...v, date: e.target.value })} /></Field>
      <Field label="Description" optional><Textarea maxLength={500} value={v.description} onChange={(e) => set({ ...v, description: e.target.value })} /></Field>
    </Dialog>
  )
}
export function Albums() {
  const { can } = useSession()
  const query = useData<Album[]>(['albums'], '/memories/albums')
  const [form, setForm] = useState<{ album?: Album } | null>(null)
  return (
    <Page wide title="Memories" actions={can('memories.upload') && <Button icon={FolderPlus} onClick={() => setForm({})}>New album</Button>}>
      <Tabs items={TABS} />
      <Load query={query}>{(albums) => albums.length === 0 ? <Empty icon={Images} title="No albums yet">Group a holiday, a birthday or a whole summer.</Empty> : (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-6 md:grid-cols-3 lg:grid-cols-4">{albums.map((a) => (
          <li key={a.id}><Link to={`/memories?album=${a.id}`} className="block"><span className="grid aspect-[4/3] place-items-center overflow-hidden rounded-2xl bg-sunken text-muted">{a.coverId ? <img src={mediaUrl(a.coverId, true)} alt="" loading="lazy" className="size-full object-cover" /> : <Images size={28} strokeWidth={1.5} />}</span><span className="mt-2.5 block truncate font-semibold">{a.title}</span></Link>
            <span className="flex items-center justify-between text-sm text-soft">{a.count} {a.count === 1 ? 'item' : 'items'}{a.date && `, ${day(a.date, { month: 'short', year: 'numeric' })}`}{a.canEdit && <Button small variant="ghost" className="-mr-2" onClick={() => setForm({ album: a })}>Edit</Button>}</span></li>
        ))}</ul>
      )}</Load>
      {form && <AlbumForm {...form} onClose={() => setForm(null)} />}
    </Page>
  )
}
