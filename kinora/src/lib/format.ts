import { addDays, diffDays, today, zoned } from '@shared/dates'

const LOCALE = 'en-GB'
export const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
export const localToday = () => today(zone)

const cache = new Map<string, Intl.DateTimeFormat>()
function fmt(options: Intl.DateTimeFormatOptions) {
  const key = JSON.stringify(options)
  let f = cache.get(key)
  if (!f) cache.set(key, (f = new Intl.DateTimeFormat(LOCALE, options)))
  return f
}
/** Formats a calendar date without shifting it between zones. */
export const day = (date: string, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) => fmt({ ...options, timeZone: 'UTC' }).format(Date.parse(`${date}T00:00:00Z`))
export const clock = (ms: number) => fmt({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms)

export function dayName(date: string) {
  const gap = diffDays(localToday(), date)
  if (gap === 0) return 'Today'
  if (gap === 1) return 'Tomorrow'
  if (gap === -1) return 'Yesterday'
  if (gap > 1 && gap < 7) return day(date, { weekday: 'long' })
  const sameYear = date.slice(0, 4) === localToday().slice(0, 4)
  return day(date, { weekday: 'short', day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })
}
export function dayRange(from: string, to: string | null) {
  const full: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }
  if (!to || from === to) return day(from, full)
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8))}–${day(to, full)}`
  return `${day(from, from.slice(0, 4) === to.slice(0, 4) ? undefined : full)} – ${day(to, full)}`
}
export function ago(ms: number) {
  const s = Math.max(0, (Date.now() - ms) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`
  return dayName(zoned(ms, zone).date)
}
export function untilDay(date: string) {
  const n = diffDays(localToday(), date)
  return n <= 0 ? 'Home now' : n === 1 ? 'Tomorrow' : `In ${n} days`
}
export const money = (minor: number, currency: string) =>
  new Intl.NumberFormat(LOCALE, { style: 'currency', currency, minimumFractionDigits: minor % 100 ? 2 : 0 }).format(minor / 100)
/** Reads "12", "12.5" or "12,50" as cents. Null when it is not an amount. */
export function parseMoney(text: string) {
  const t = text.trim().replace(',', '.')
  return /^\d{1,6}(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : null
}
export const fileSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
export const first = (name: string) => name.split(/\s+/)[0] ?? name
export const list = (names: string[]) => new Intl.ListFormat('en').format(names)
export const nextWeek = () => addDays(localToday(), 7)
