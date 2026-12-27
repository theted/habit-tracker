import { describe, expect, it } from 'vitest'
import { makeHabit } from '../test/utils'
import { reviewDefault, reviewYear, together, trend, weekly, yearsWithEntries } from './year'

// Tests run in UTC
const NOW = new Date('2026-12-27T15:00:00Z')

const habit = (dates: string[], createdAt = dates[0] ?? '2026-01-01T00:00:00.000Z') =>
  makeHabit({ createdAt, tracks: dates.map((date, id) => ({ id, date })) })

const at = (day: string, time = '12:00') => `${day}T${time}:00.000Z`
// n days in a row from a day
const run = (from: string, n: number, time?: string) =>
  Array.from({ length: n }, (_, i) =>
    at(new Date(Date.parse(from) + i * 86_400_000).toISOString().slice(0, 10), time)
  )

describe('reviewYear', () => {
  it('counts only the year asked for', () => {
    const habits = [habit([at('2025-12-31', '23:59'), at('2026-01-01', '00:01'), at('2027-01-01')])]

    expect(yearsWithEntries(habits)).toEqual([2027, 2026, 2025])
    expect(reviewYear(habits, 2026, new Date('2027-01-02T12:00:00Z'))).toMatchObject({
      total: 1,
      activeDays: 1,
      complete: true,
      span: 365
    })
  })

  it('leaves months before a habit began, and still to come, empty rather than zero', () => {
    const habits = [habit([at('2026-03-10'), at('2026-05-01')])]

    const [first] = reviewYear(habits, 2026, new Date('2026-06-15T12:00:00Z')).habits

    expect(first!.months).toEqual([null, null, 1, 0, 1, 0, null, null, null, null, null, null])
  })

  it('claims little from little', () => {
    const review = reviewYear([habit([at('2026-12-27', '09:00')])], 2026, NOW)

    expect(review).toMatchObject({ total: 1, activeDays: 1, span: 1 })
    expect(review.busiestMonth).toBeUndefined()
    expect(review.longestStreak).toBeUndefined()
  })

  it('finds the ends of a day that runs past midnight', () => {
    const habits = [habit([at('2026-05-01', '01:30'), at('2026-05-02', '05:00'), at('2026-05-03')])]

    const review = reviewYear(habits, 2026, NOW)

    expect(review.earliest!.date.getHours()).toBe(5)
    expect(review.latest!.date.getHours()).toBe(1)
  })

  it('is empty for a year without entries', () => {
    expect(reviewYear([habit([])], 2026, NOW)).toMatchObject({ total: 0, habits: [] })
  })
})

describe('reviewDefault', () => {
  const habits = [habit([at('2026-12-30'), at('2027-01-02')])]

  it('looks back on last year in January, and at this year after', () => {
    expect(reviewDefault(habits, new Date('2027-01-03T12:00:00Z'))).toBe(2026)
    expect(reviewDefault(habits, new Date('2027-02-03T12:00:00Z'))).toBe(2027)
  })
})

describe('weekly', () => {
  it('counts Monday weeks across the new year, from the week the habit began', () => {
    const dates = [at('2026-12-27'), at('2026-12-28'), at('2027-01-03')].map((d) => new Date(d))

    const weeks = weekly(dates, new Date(at('2026-12-21')), new Date(at('2027-01-05')))

    expect(weeks.map((week) => [week.start.getDate(), week.count, week.current])).toEqual([
      [21, 1, false],
      [28, 2, false],
      [4, 0, true]
    ])
  })

  it('keeps the unfinished week and a half first week out of the averages', () => {
    const dates = run('2026-12-02', 26).map((d) => new Date(d))

    const weeks = weekly(dates, dates[0]!, NOW)

    expect(weeks[0]!.partial).toBe(true)
    expect(weeks[0]!.average).toBeUndefined()
    expect(weeks.at(-1)!.current).toBe(true)
    expect(weeks.at(-1)!.average).toBeUndefined()
    expect(weeks[1]!.average).toBe(7)
  })

  it('compares only once there are eight whole weeks', () => {
    const began = new Date(at('2026-10-05'))
    const dates = [...run('2026-10-05', 28), ...run('2026-11-02', 56)].map((d) => new Date(d))

    expect(trend(weekly(dates, new Date(at('2026-11-30')), NOW))).toBeUndefined()
    expect(trend(weekly(dates, began, NOW))).toEqual({ recent: 7, before: 7 })
  })
})

describe('together', () => {
  it('compares days with one habit against days without it', () => {
    const run10 = habit(run('2026-03-01', 10, '07:00'), at('2026-03-01'))
    // Stretches on all ten running days, and on 2 of the 20 after
    const stretch = habit(
      [...run('2026-03-01', 10), at('2026-03-15'), at('2026-03-20')],
      at('2026-03-01')
    )

    const { pairs } = together([stretch, run10], 2026, new Date(at('2026-03-31')))

    expect(pairs).toHaveLength(1)
    expect(pairs[0]).toMatchObject({ daysWith: 10, daysWithout: 20, withIt: 1, withoutIt: 0.1 })
    expect(pairs[0]!.given.id).toBe(run10.id)
  })

  it('says nothing without enough days on both sides', () => {
    const habits = [habit(run('2026-12-20', 7)), habit(run('2026-12-20', 7))]

    expect(together(habits, 2026, NOW)).toEqual({ compared: 0, pairs: [] })
  })
})
