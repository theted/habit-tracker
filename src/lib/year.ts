// A calendar year in review, weekly trends, and which habits happen on the same days. Like the
// rest of the stats it works in the viewer's local time and takes `now` as an argument.
import {
  addDays,
  addWeeks,
  differenceInCalendarDays,
  startOfDay,
  startOfWeek,
  subDays
} from 'date-fns'
import type { Habit } from '../types'
import { bestStreak, countByDay, dayKey, peak } from './stats'
import { dayOrder, minuteOfDay } from './timing'

const habitDates = (habit: Habit) => habit.tracks.map((track) => new Date(track.date))

// The day a habit began: when it was created, or its first entry if that was backdated
export const startOfHabit = (habit: Habit) => {
  const created = new Date(habit.createdAt)
  const first = habit.earlier?.first ?? habit.tracks[0]?.date
  return startOfDay(first && new Date(first) < created ? new Date(first) : created)
}

// Every year with an entry in it, newest first, as far as they have been loaded
export const yearsWithEntries = (habits: Habit[]) => {
  const years = new Set<number>()
  for (const habit of habits) {
    if (habit.earlier) years.add(new Date(habit.earlier.first).getFullYear())
    for (const date of habitDates(habit)) years.add(date.getFullYear())
  }
  return [...years].sort((a, b) => b - a)
}

// The year to open on. In January the one just ended is the one to look back on.
export const reviewDefault = (habits: Habit[], now: Date) => {
  const years = yearsWithEntries(habits)
  const last = now.getFullYear() - 1
  if (now.getMonth() === 0 && years.includes(last)) return last
  return years.includes(now.getFullYear()) ? now.getFullYear() : (years[0] ?? now.getFullYear())
}

export interface HabitYear {
  habit: Habit
  total: number
  activeDays: number
  // January first; null for months before the habit began or still to come
  months: (number | null)[]
  bestStreak: number
}

export interface YearReview {
  year: number
  // Whether the year is over
  complete: boolean
  total: number
  activeDays: number
  // Days from the first entry of the year to its end (or today): what activeDays is out of
  span: number
  first?: Date
  busiestDay?: { date: Date; count: number }
  // Only once entries reach into two months: with one, it says nothing
  busiestMonth?: number
  longestStreak?: { habit: Habit; days: number }
  // Entries at the two ends of a day that starts at 04:00
  earliest?: { habit: Habit; date: Date }
  latest?: { habit: Habit; date: Date }
  // Busiest habit first; only those with an entry this year
  habits: HabitYear[]
}

export const reviewYear = (habits: Habit[], year: number, now: Date): YearReview => {
  const complete = year < now.getFullYear()
  const all: { habit: Habit; date: Date }[] = []
  const perHabit: HabitYear[] = []

  for (const habit of habits) {
    const dates = habitDates(habit).filter((date) => date.getFullYear() === year)
    if (!dates.length) continue
    all.push(...dates.map((date) => ({ habit, date })))
    const days = countByDay(dates)
    const start = startOfHabit(habit)
    const months = Array.from({ length: 12 }, (_, month) => {
      const begun = start < new Date(year, month + 1, 1)
      const reached = new Date(year, month, 1) <= now
      return begun && reached ? dates.filter((date) => date.getMonth() === month).length : null
    })
    perHabit.push({
      habit,
      total: dates.length,
      activeDays: days.size,
      months,
      bestStreak: bestStreak(days)
    })
  }
  perHabit.sort((a, b) => b.total - a.total)
  all.sort((a, b) => +a.date - +b.date)

  const days = countByDay(all.map((entry) => entry.date))
  const review: YearReview = {
    year,
    complete,
    total: all.length,
    activeDays: days.size,
    span: 0,
    habits: perHabit
  }
  const first = all[0]?.date
  if (!first) return review

  const end = complete ? new Date(year, 11, 31) : now
  review.first = first
  review.span = differenceInCalendarDays(end, first) + 1

  const [key, count] = [...days].sort((a, b) => b[1] - a[1])[0]!
  const busiest = all.find((entry) => dayKey(entry.date) === key)!
  review.busiestDay = { date: startOfDay(busiest.date), count }

  const byMonth = Array.from({ length: 12 }, () => 0)
  for (const { date } of all) byMonth[date.getMonth()]!++
  if (byMonth.filter(Boolean).length > 1) review.busiestMonth = peak(byMonth)

  const streaks = [...perHabit].sort((a, b) => b.bestStreak - a.bestStreak)[0]!
  if (streaks.bestStreak > 1) {
    review.longestStreak = { habit: streaks.habit, days: streaks.bestStreak }
  }

  const byClock = [...all].sort(
    (a, b) => dayOrder(minuteOfDay(a.date)) - dayOrder(minuteOfDay(b.date))
  )
  review.earliest = byClock[0]
  review.latest = byClock.at(-1)
  return review
}

export interface Week {
  start: Date
  count: number
  // The week we're in, which isn't over
  current: boolean
  // The habit began partway through this week
  partial: boolean
  // Mean of this week and up to three before it, over whole weeks only
  average?: number
}

const WEEK_STARTS = { weekStartsOn: 1 } as const
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length

// Entries per week (from Monday), oldest first, from the week the habit began
export const weekly = (dates: Date[], began: Date, now: Date, weeks = 26): Week[] => {
  const thisWeek = startOfWeek(now, WEEK_STARTS)
  const firstWeek = startOfWeek(began, WEEK_STARTS)
  const counts = new Map<string, number>()
  for (const date of dates) {
    const key = dayKey(startOfWeek(date, WEEK_STARTS))
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }

  const result: Week[] = []
  for (let ago = weeks - 1; ago >= 0; ago--) {
    const start = addWeeks(thisWeek, -ago)
    if (start < firstWeek) continue
    const week: Week = {
      start,
      count: counts.get(dayKey(start)) ?? 0,
      current: ago === 0,
      partial: start < startOfDay(began)
    }
    if (!week.current && !week.partial) {
      const before = result.filter((other) => !other.partial).slice(-3)
      week.average = mean([...before, week].map((other) => other.count))
    }
    result.push(week)
  }
  return result
}

// The last four whole weeks against the four before them; undefined until there are eight
export const trend = (weeks: Week[]) => {
  const whole = weeks.filter((week) => !week.current && !week.partial)
  if (whole.length < 8) return undefined
  return {
    recent: mean(whole.slice(-4).map((week) => week.count)),
    before: mean(whole.slice(-8, -4).map((week) => week.count))
  }
}

// How many days each side of a comparison needs before it's worth making
export const MIN_DAYS = 10
// A difference smaller than this is noise
const MIN_DIFFERENCE = 0.15

export interface Pairing {
  // The habit whose days are picked out, and the one looked for on them
  given: Habit
  other: Habit
  // Share of days with `other`: those with `given`, and those without
  withIt: number
  withoutIt: number
  daysWith: number
  daysWithout: number
}

export interface Together {
  // Pairs with enough days to compare, whether or not they differ
  compared: number
  pairs: Pairing[]
}

// Which habits show up on the same days more (or less) often than on others. Only whole days of the
// year since both habits began are counted; today isn't over yet.
export const together = (habits: Habit[], year: number, now: Date, limit = 4): Together => {
  const from = new Date(year, 0, 1)
  const yesterday = subDays(startOfDay(now), 1)
  const end = year < now.getFullYear() ? new Date(year, 11, 31) : yesterday
  const tracked = habits.map((habit) => ({
    habit,
    start: startOfHabit(habit),
    days: countByDay(habitDates(habit))
  }))

  // Formatted once, not once per pair. Counted from the first day rather than stepped to the last:
  // where the clocks change at midnight, some days don't start at 00:00.
  const keys = Array.from({ length: differenceInCalendarDays(end, from) + 1 }, (_, i) =>
    dayKey(addDays(from, i))
  )

  let compared = 0
  const found: Pairing[] = []
  for (let i = 0; i < tracked.length; i++) {
    for (let j = i + 1; j < tracked.length; j++) {
      // The rarer habit picks the days: "on days you run" says more than "on days you drink water"
      const [given, other] = [tracked[i]!, tracked[j]!].sort((a, b) => a.days.size - b.days.size)
      const start = new Date(Math.max(+from, +given!.start, +other!.start))
      const counts = { with: 0, without: 0, bothWith: 0, bothWithout: 0 }
      for (const key of keys.slice(differenceInCalendarDays(start, from))) {
        const has = other!.days.has(key)
        if (given!.days.has(key)) {
          counts.with++
          if (has) counts.bothWith++
        } else {
          counts.without++
          if (has) counts.bothWithout++
        }
      }
      if (counts.with < MIN_DAYS || counts.without < MIN_DAYS) continue
      compared++
      const withIt = counts.bothWith / counts.with
      const withoutIt = counts.bothWithout / counts.without
      if (Math.abs(withIt - withoutIt) < MIN_DIFFERENCE) continue
      found.push({
        given: given!.habit,
        other: other!.habit,
        withIt,
        withoutIt,
        daysWith: counts.with,
        daysWithout: counts.without
      })
    }
  }
  found.sort((a, b) => Math.abs(b.withIt - b.withoutIt) - Math.abs(a.withIt - a.withoutIt))
  return { compared, pairs: found.slice(0, limit) }
}
