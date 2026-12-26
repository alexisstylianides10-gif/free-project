import { type QueryKey, QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useContext, useEffect, useSyncExternalStore } from 'react'
import type { Permission } from '@shared/permissions'
import type { Me, Member, Topic } from '@shared/types'
import { toast } from '@/components/ui'
import { ApiError, api } from './api'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, networkMode: 'always', retry: (n, e) => n < 2 && navigator.onLine && !(e instanceof ApiError && e.status >= 400 && e.status < 500) },
    // Fail straight away when offline. A queued change would look saved when it is not.
    mutations: { networkMode: 'always' },
  },
})

/** Which cached data each topic makes stale. */
const KEYS: Record<Topic, string[]> = {
  me: ['me', 'admin'], events: ['events', 'dashboard'], tasks: ['tasks', 'dashboard'], shopping: ['shopping'], messages: ['conversations', 'me'],
  posts: ['posts', 'dashboard'], travel: ['trips', 'visits', 'dashboard'], finances: ['finances'], memories: ['memories', 'albums', 'dashboard'],
  notifications: ['notifications', 'me'], admin: ['admin'],
}
export const refresh = (topics: Topic[]) => Promise.all([...new Set(topics.flatMap((t) => KEYS[t]))].map((k) => queryClient.invalidateQueries({ queryKey: [k] })))

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => api<Me>('GET', '/me'), staleTime: 60_000 })

type Session = NonNullable<Me['session']> & { email: string }
const SessionContext = createContext<Session | null>(null)
export const SessionProvider = SessionContext.Provider
export function useSession() {
  const s = useContext(SessionContext)!
  const unknown: Member = { id: '', name: 'Former member', role: 'member', state: 'removed', imageId: null, birthday: null, occupation: null, location: null, phone: null, email: null, about: null, status: null, livesAway: false }
  return {
    ...s,
    /** Everyone who still belongs to the family, including people who have not registered yet. */
    people: s.members.filter((m) => m.state !== 'removed'),
    person: (id: string | null | undefined) => s.members.find((m) => m.id === id) ?? unknown,
    can: (p: Permission) => s.permissions.includes(p),
  }
}

export function useData<T>(key: QueryKey, path: string, enabled = true) {
  return useQuery({ queryKey: key, queryFn: () => api<T>('GET', path), enabled })
}

/** Runs a change, refreshes what it affects and reports failures. */
export function useAction<A, R = unknown>(run: (input: A) => Promise<R>, topics: Topic[], options: { done?: string; onDone?: (result: R, input: A) => void } = {}) {
  return useMutation({
    mutationFn: run,
    onSuccess: async (result, input) => {
      options.onDone?.(result, input)
      if (options.done) toast(options.done)
      await refresh(topics)
    },
    onError: (e) => toast(e.message, 'error'),
  })
}

/* ---------- Live connection ---------- */
type Live = 'connecting' | 'live' | 'offline'
let live: Live = 'connecting'
const listeners = new Set<() => void>()
function setLive(next: Live) {
  if (live === next) return
  live = next
  for (const l of listeners) l()
}
export const useLive = () => useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => live)

export function useLiveUpdates() {
  const client = useQueryClient()
  useEffect(() => {
    let socket: WebSocket | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let beat: ReturnType<typeof setInterval> | undefined
    let tries = 0
    let heard = Date.now()
    let stopped = false

    function connect() {
      clearTimeout(timer)
      if (stopped || socket) return
      if (!navigator.onLine) return setLive('offline')
      const ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/live`)
      socket = ws
      ws.onopen = () => {
        // Anything could have changed while disconnected.
        if (tries > 0) void client.invalidateQueries()
        tries = 0
        heard = Date.now()
        setLive('live')
      }
      ws.onmessage = (e) => {
        heard = Date.now()
        if (e.data === 'pong') return
        void refresh((JSON.parse(e.data) as { topics: Topic[] }).topics)
      }
      ws.onclose = (e) => {
        if (socket !== ws) return
        socket = null
        if (stopped) return
        if (e.code === 4001) return void client.invalidateQueries({ queryKey: ['me'] })
        tries++
        if (tries > 1) setLive('offline')
        timer = setTimeout(connect, Math.min(30_000, 1000 * 2 ** Math.min(tries, 5)) * (0.7 + Math.random() * 0.6))
      }
    }
    const wake = () => {
      if (document.visibilityState !== 'visible') return
      tries = Math.max(tries, 1)
      if (!socket) connect()
      else void client.invalidateQueries({ refetchType: 'active' })
    }
    const drop = () => {
      setLive('offline')
      socket?.close()
    }
    connect()
    beat = setInterval(() => {
      if (socket?.readyState !== WebSocket.OPEN) return
      if (Date.now() - heard > 70_000) return socket.close()
      socket.send('ping')
    }, 25_000)
    addEventListener('online', wake)
    addEventListener('offline', drop)
    document.addEventListener('visibilitychange', wake)
    return () => {
      stopped = true
      clearTimeout(timer)
      clearInterval(beat)
      removeEventListener('online', wake)
      removeEventListener('offline', drop)
      document.removeEventListener('visibilitychange', wake)
      socket?.close()
    }
  }, [client])
}
