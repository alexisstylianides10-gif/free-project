import { describe, expect, it } from 'vitest'
import { type Recurring, addMonths, birthdayIn, isDate, occurrences, startOfWeek, zoned, zonedToUtc } from '@shared/dates'

const base: Recurring = { allDay: false, startAt: null, endAt: null, startDate: null, endDate: null, timezone: 'Europe/Nicosia', repeat: 'none', repeatInterval: 1, repeatUntil: null, skipped: [] }

describe('calendar maths', () => {
  it('converts wall-clock time both ways across zones and daylight saving', () => {
    expect(new Date(zonedToUtc('2027-01-10', '19:00', 'Europe/Nicosia')).toISOString()).toBe('2027-01-10T17:00:00.000Z')
    expect(new Date(zonedToUtc('2027-07-10', '19:00', 'Europe/Nicosia')).toISOString()).toBe('2027-07-10T16:00:00.000Z')
    expect(new Date(zonedToUtc('2027-07-10', '09:00', 'America/New_York')).toISOString()).toBe('2027-07-10T13:00:00.000Z')
    for (const zone of ['Asia/Kolkata', 'Pacific/Auckland', 'America/Los_Angeles', 'UTC']) {
      expect(zoned(zonedToUtc('2027-11-05', '23:45', zone), zone)).toEqual({ date: '2027-11-05', time: '23:45' })
    }
  })
  it('keeps a weekly dinner at the same local time after the clocks change', () => {
    const e = { ...base, repeat: 'weekly' as const, startAt: zonedToUtc('2027-03-21', '19:00', base.timezone), endAt: zonedToUtc('2027-03-21', '21:00', base.timezone) }
    const list = occurrences(e, '2027-03-20', '2027-04-05', base.timezone)
    expect(list.map((o) => zoned(o.startAt!, base.timezone))).toEqual(['2027-03-21', '2027-03-28', '2027-04-04'].map((date) => ({ date, time: '19:00' })))
    expect(list[1]!.startAt! - list[0]!.startAt!).toBe(7 * 86_400_000 - 3_600_000)
  })
  it('finds occurrences far from the start, and honours the end date and skips', () => {
    const daily = { ...base, repeat: 'daily' as const, startAt: Date.parse('2015-01-01T10:00:00Z'), endAt: Date.parse('2015-01-01T11:00:00Z'), timezone: 'UTC', skipped: ['2027-06-02'] }
    expect(occurrences(daily, '2027-06-01', '2027-06-03', 'UTC').map((o) => o.key)).toEqual(['2027-06-01', '2027-06-03'])
    expect(occurrences({ ...daily, repeatUntil: '2020-01-01' }, '2027-06-01', '2027-06-03', 'UTC')).toEqual([])
    const monthly = { ...base, allDay: true, repeat: 'monthly' as const, startDate: '2020-01-31', endDate: '2020-01-31' }
    expect(occurrences(monthly, '2027-01-01', '2027-04-30', 'UTC').map((o) => o.key)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'])
  })
  it('includes events that started before the window', () => {
    const e = { ...base, allDay: true, startDate: '2027-05-01', endDate: '2027-05-10' }
    expect(occurrences(e, '2027-05-08', '2027-05-20', 'UTC')).toHaveLength(1)
    expect(occurrences(e, '2027-05-11', '2027-05-20', 'UTC')).toHaveLength(0)
  })
  it('handles month ends, leap days and week starts', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28')
    expect(addMonths('2027-03-31', -1)).toBe('2027-02-28')
    expect(birthdayIn('2004-02-29', 2027)).toBe('2027-02-28')
    expect(birthdayIn('2004-02-29', 2028)).toBe('2028-02-29')
    expect(startOfWeek('2027-03-07', 1)).toBe('2027-03-01')
    expect(isDate('2027-02-30')).toBe(false)
  })
})
