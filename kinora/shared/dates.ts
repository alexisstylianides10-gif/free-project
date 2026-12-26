/** Calendar maths shared by the server and the app. Dates are 'YYYY-MM-DD', times are 'HH:MM'. */
export type Repeat = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly'

const DAY = 86_400_000
const pad = (n: number, w = 2) => String(n).padStart(w, '0')
const toUtc = (date: string) => Date.parse(`${date}T00:00:00Z`)
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10)

export function isDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(toUtc(value)) && fromUtc(toUtc(value)) === value
}
export function isTimezone(value: string) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value })
    return true
  } catch {
    return false
  }
}

export const addDays = (date: string, days: number) => fromUtc(toUtc(date) + days * DAY)
export const diffDays = (from: string, to: string) => Math.round((toUtc(to) - toUtc(from)) / DAY)
/** 0 = Sunday. */
export const weekday = (date: string) => new Date(toUtc(date)).getUTCDay()

/** Adds months and clamps to the last day, so 31 January + 1 month is 28 or 29 February. */
export function addMonths(date: string, months: number) {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const total = y * 12 + (m - 1) + months
  const year = Math.floor(total / 12)
  const month = total - year * 12
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return `${pad(year, 4)}-${pad(month + 1)}-${pad(Math.min(d, last))}`
}
export function startOfWeek(date: string, weekStart: number) {
  return addDays(date, -((weekday(date) - weekStart + 7) % 7))
}

const formatters = new Map<string, Intl.DateTimeFormat>()
function formatter(timeZone: string) {
  let f = formatters.get(timeZone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    })
    formatters.set(timeZone, f)
  }
  return f
}

export function zoned(ms: number, timeZone: string) {
  const p: Record<string, string> = {}
  for (const part of formatter(timeZone).formatToParts(ms)) p[part.type] = part.value
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }
}
export const today = (timeZone: string, at = Date.now()) => zoned(at, timeZone).date

/** The instant at which a clock in `timeZone` shows this date and time. */
export function zonedToUtc(date: string, time: string, timeZone: string) {
  const wall = Date.parse(`${date}T${time}:00Z`)
  const offset = (ms: number) => {
    const z = zoned(ms, timeZone)
    return Date.parse(`${z.date}T${z.time}:00Z`) - Math.floor(ms / 60_000) * 60_000
  }
  const first = wall - offset(wall)
  return wall - offset(first)
}

export function nextDate(start: string, repeat: Repeat, interval: number, n: number) {
  switch (repeat) {
    case 'none': return start
    case 'daily': return addDays(start, n * interval)
    case 'weekly': return addDays(start, n * interval * 7)
    case 'monthly': return addMonths(start, n * interval)
    case 'yearly': return addMonths(start, n * interval * 12)
  }
}

export interface Recurring {
  allDay: boolean
  startAt: number | null
  endAt: number | null
  startDate: string | null
  endDate: string | null
  timezone: string
  repeat: Repeat
  repeatInterval: number
  repeatUntil: string | null
  skipped: string[]
}
export interface Occurrence {
  /** Local start date in the event's own zone. Identifies the occurrence within its series. */
  key: string
  startAt: number | null
  endAt: number | null
  startDate: string | null
  endDate: string | null
}

/** Every occurrence that overlaps the days `from`..`to` (inclusive), as seen in `viewerZone`. */
export function occurrences(e: Recurring, from: string, to: string, viewerZone: string): Occurrence[] {
  const fromMs = zonedToUtc(from, '00:00', viewerZone)
  const toMs = zonedToUtc(addDays(to, 1), '00:00', viewerZone)
  const start = e.allDay ? { date: e.startDate!, time: '00:00' } : zoned(e.startAt!, e.timezone)
  const span = e.allDay ? diffDays(e.startDate!, e.endDate!) : 0
  const duration = e.allDay ? 0 : e.endAt! - e.startAt!
  const reach = e.allDay ? span : Math.ceil(duration / DAY)

  // Jump close to the window instead of walking from the first occurrence.
  let n = 0
  if (e.repeat !== 'none') {
    const gap = diffDays(start.date, from) - reach - 2
    const step = { daily: 1, weekly: 7, monthly: 31, yearly: 366 }[e.repeat] * e.repeatInterval
    n = Math.max(0, Math.floor(gap / step))
  }
  const out: Occurrence[] = []
  for (; out.length < 750; n++) {
    const key = nextDate(start.date, e.repeat, e.repeatInterval, n)
    if (key > addDays(to, 2) || (e.repeatUntil && key > e.repeatUntil)) break
    if (!e.skipped.includes(key)) {
      if (e.allDay) {
        const endDate = addDays(key, span)
        if (key <= to && endDate >= from) out.push({ key, startDate: key, endDate, startAt: null, endAt: null })
      } else {
        const startAt = n === 0 ? e.startAt! : zonedToUtc(key, start.time, e.timezone)
        const endAt = startAt + duration
        if (startAt < toMs && (endAt > fromMs || startAt >= fromMs)) out.push({ key, startAt, endAt, startDate: null, endDate: null })
      }
    }
    if (e.repeat === 'none') break
  }
  return out
}

/** The birthday that falls in `year`. 29 February is celebrated on the 28th in other years. */
export const birthdayIn = (birthday: string, year: number) => addMonths(birthday, (year - Number(birthday.slice(0, 4))) * 12)
