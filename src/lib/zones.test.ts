import { addDays, addHours } from 'date-fns'
import { afterEach, describe, expect, it } from 'vitest'
import { makeHabit } from '../test/utils'
import { countByDay, currentStreak, dayKey, heatmap, lastDays, summarize } from './stats'
import { together, weekly } from './year'

// Where days go wrong: clocks that change at midnight (so that a day starts at 01:00), at 02:00 or
// by half an hour, zones at both ends of the date line, and one with a quarter of an hour in it
const ZONES = [
  'UTC',
  'Europe/Stockholm',
  'America/New_York',
  'America/Santiago',
  'Africa/Cairo',
  'Australia/Lord_Howe',
  'Pacific/Kiritimati',
  'Pacific/Pago_Pago',
  'Asia/Katmandu'
]

const home = process.env.TZ
afterEach(() => {
  process.env.TZ = home
})

const inZone = (zone: string) => {
  process.env.TZ = zone
  expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone)
}

// An entry just after midnight and one just before the next, every day of 2026
const wholeYear = () =>
  Array.from({ length: 365 }, (_, i) => new Date(2026, 0, 1 + i)).flatMap((day) => [
    new Date(day.getFullYear(), day.getMonth(), day.getDate(), 1, 5),
    new Date(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59, 59)
  ])

describe.each(ZONES)('days in %s', (zone) => {
  it('has each day of the year once, whatever the clocks do', () => {
    inZone(zone)
    const dates = wholeYear()
    const now = new Date(2026, 11, 31, 23, 59, 59)
    const days = countByDay(dates)

    expect(days.size).toBe(365)
    expect(currentStreak(days, now)).toBe(365)
    expect(new Set(lastDays(days, 365, now).map((day) => day.count))).toEqual(new Set([2]))
    const cells = heatmap(days, 53, now).flat()
    expect(new Set(cells.map((cell) => dayKey(cell.date))).size).toBe(53 * 7)
    expect(cells.filter((cell) => cell.count).every((cell) => !cell.future)).toBe(true)
    expect(summarize(dates, dates[0]!, now)).toMatchObject({ dailyAverage: 2, last7: 14 })
  })

  it('counts whole weeks, also the two with a change of clocks', () => {
    inZone(zone)
    const weeks = weekly(wholeYear(), new Date(2026, 0, 1), new Date(2026, 11, 31, 20), 52)
    expect(new Set(weeks.slice(0, -1).map((week) => week.count))).toEqual(new Set([14]))
  })

  it('compares habits over every day up to yesterday', () => {
    inZone(zone)
    const started = new Date(2026, 0, 1, 1)
    const on = (n: number) =>
      Array.from({ length: 364 }, (_, i) => addHours(addDays(started, i), 11))
        .filter((_, i) => i % n === 0)
        .map((date, id) => ({ id, date: date.toISOString() }))
    // The first every other day, the second then too and on half of the days between
    const habits = [on(2), on(1).filter((_, i) => i % 4 !== 3)].map((tracks) =>
      makeHabit({ createdAt: started.toISOString(), tracks })
    )

    const [pair] = together(habits, 2026, new Date(2026, 11, 31, 12)).pairs

    expect(pair!.daysWith + pair!.daysWithout).toBe(364)
  })
})
