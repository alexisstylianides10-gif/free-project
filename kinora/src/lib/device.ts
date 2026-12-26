import { useEffect, useState } from 'react'
import { api } from './api'

export type Theme = 'system' | 'light' | 'dark'
export function savedTheme(): Theme {
  try {
    return (localStorage.getItem('kinora-theme') as Theme) ?? 'system'
  } catch {
    return 'system'
  }
}
export function applyTheme(theme: Theme) {
  try {
    if (theme === 'system') localStorage.removeItem('kinora-theme')
    else localStorage.setItem('kinora-theme', theme)
  } catch {
    // Private browsing: the choice lasts until the page closes.
  }
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.querySelector<HTMLMetaElement>('meta[name=theme-color]')!.content = dark ? '#0E1622' : '#F7F8FA'
}

export function useMedia(query: string) {
  const [match, setMatch] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const m = matchMedia(query)
    const on = () => setMatch(m.matches)
    on()
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [query])
  return match
}
export const useWide = () => useMedia('(min-width: 768px)')

/* ---------- Installing ---------- */
type InstallEvent = Event & { prompt(): Promise<void> }
let installEvent: InstallEvent | null = null
const waiting = new Set<() => void>()
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  installEvent = e as InstallEvent
  for (const w of waiting) w()
})
export function useInstall() {
  const [, tick] = useState(0)
  useEffect(() => {
    const w = () => tick((n) => n + 1)
    waiting.add(w)
    return () => void waiting.delete(w)
  }, [])
  const installed = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Mac') && navigator.maxTouchPoints > 1)
  return { installed, ios, prompt: installEvent && (async () => { await installEvent?.prompt(); installEvent = null; tick((n) => n + 1) }) }
}

/* ---------- Push notifications ---------- */
export type PushState = 'unsupported' | 'needs-install' | 'blocked' | 'off' | 'on'
export async function pushState(): Promise<PushState> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    // iPhones only offer push to apps added to the Home Screen.
    return /iPhone|iPad|iPod/.test(navigator.userAgent) ? 'needs-install' : 'unsupported'
  }
  if (Notification.permission === 'denied') return 'blocked'
  const reg = await navigator.serviceWorker.getRegistration()
  return Notification.permission === 'granted' && (await reg?.pushManager.getSubscription()) ? 'on' : 'off'
}
export async function enablePush(key: string): Promise<PushState> {
  if ((await Notification.requestPermission()) !== 'granted') return pushState()
  const reg = await navigator.serviceWorker.ready
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  await api('POST', '/push', { endpoint: sub.endpoint })
  return 'on'
}
export async function disablePush() {
  if (!('serviceWorker' in navigator)) return
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager?.getSubscription()
  if (!sub) return
  await api('DELETE', '/push', { endpoint: sub.endpoint }).catch(() => undefined)
  await sub.unsubscribe()
}
