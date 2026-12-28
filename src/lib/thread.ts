// Days off, taken gently. A habit is a thread through the days: one day off is mended, two in a row
// end the thread and the next entry starts a new one. So a stretch isn't thrown away for one day,
// and nothing is hidden either: it always says how many days of how many.
//
// A habit that isn't meant for every day (a run three times a week) goes by weeks instead. Which of
// the two it is follows from what's been logged. Like the rest of the stats, all of this is in the
// viewer's local time and takes `now` as an argument.
import {
  addDays,
  addWeeks,
  differenceInCalendarDays,
  differenceInCalendarWeeks,
  endOfWeek,
  getDay,
  startOfDay,
  startOfWeek,
  subDays,
  subWeeks
} from 'date-fns'
import type { Habit } from '../types'
import { countByDay, dayKey, type DayCounts } from './stats'
import { DAY_MINUTES, usualTime } from './timing'
import { startOfHabit } from './year'

export type Unit = 'day' | 'week'

const MONDAY = { weekStartsOn: 1 } as const

// What differs between counting days and counting weeks
const UNITS = {
  day: {
    start: startOfDay,
    add: addDays,
    between: (a: Date, b: Date) => differenceInCalendarDays(a, b)
  },
  week: {
    start: (date: Date) => startOfWeek(date, MONDAY),
    add: addWeeks,
    between: (a: Date, b: Date) => differenceInCalendarWeeks(a, b, MONDAY)
  }
}

// How far back to look for whether a habit is a daily one
const PACE_DAYS = 56

// By the day if at least half of the days have an entry, else by the week. That's of the last eight
// weeks, from the first entry in them: picking a habit up again after a pause starts afresh. For one
// that has been left alone for longer, it's the eight weeks up to its last entry.
export const paceOf = (days: DayCounts, now: Date): Unit => {
  const today = startOfDay(now)
  const upTo = (last: Date) => {
    const recent = Array.from({ length: PACE_DAYS }, (_, i) =>
      days.has(dayKey(subDays(last, PACE_DAYS - 1 - i)))
    )
    const first = recent.indexOf(true)
    return first < 0 ? [] : recent.slice(first)
  }
  // Today only counts once there's an entry: it isn't over
  let span = upTo(days.has(dayKey(today)) ? today : subDays(today, 1))
  if (!span.length && days.size) {
    const latest = [...days.keys()].reduce((a, b) => (b > a ? b : a))
    span = upTo(new Date(`${latest}T12:00`))
  }
  return span.filter(Boolean).length * 2 >= span.length ? 'day' : 'week'
}

export interface Stretch {
  // Days (or weeks) with an entry, out of the days it took
  done: number
  span: number
  start: Date
  end: Date
}

export type MarkState =
  // An entry
  | 'done'
  // A single day off with an entry on both sides
  | 'mended'
  | 'off'
  // Today without an entry so far
  | 'open'
  // Not begun yet, or still to come
  | 'none'

export interface Mark {
  date: Date
  state: MarkState
}

export interface Thread {
  unit: Unit
  // Every day (or week), oldest first; the last is today
  marks: Mark[]
  // Oldest first
  stretches: Stretch[]
  // The one still going: at most one day off since its last entry
  current?: Stretch
}

// From the day the habit began, or from a later one to look at only part of it
export const threadOf = (days: DayCounts, from: Date, now: Date, unit: Unit): Thread => {
  const { start, add, between } = UNITS[unit]
  const first = start(from)
  const active =
    unit === 'day'
      ? days
      : new Set([...days.keys()].map((key) => dayKey(start(new Date(`${key}T12:00`)))))

  const marks = Array.from({ length: Math.max(0, between(now, first)) + 1 }, (_, i): Mark => {
    const date = add(first, i)
    return { date, state: active.has(dayKey(date)) ? 'done' : 'off' }
  })
  const today = marks.at(-1)!
  if (today.state === 'off') today.state = 'open'

  const stretches: Stretch[] = []
  let lastDone = -Infinity
  marks.forEach((mark, i) => {
    if (mark.state !== 'done') return
    const stretch = stretches.at(-1)
    if (stretch && i - lastDone <= 2) {
      if (i - lastDone === 2) marks[i - 1]!.state = 'mended'
      stretch.done++
      stretch.span += i - lastDone
      stretch.end = mark.date
    } else {
      stretches.push({ done: 1, span: 1, start: mark.date, end: mark.date })
    }
    lastDone = i
  })

  // Days off since the last entry, today left out while it's still open
  const since = marks.length - 1 - lastDone - (today.state === 'open' ? 1 : 0)
  const latest = stretches.at(-1)
  // One day off so far counts in the total, so that it never sounds better than it is
  const current = latest && since <= 1 ? { ...latest, span: latest.span + since } : undefined
  return { unit, marks, stretches, current }
}

// The stretch that's still going, worked out from today back, without going through years of days:
// a card for every habit asks for it
export const currentStretch = (days: DayCounts, began: Date, now: Date, unit: Unit) => {
  const { between, add, start } = UNITS[unit]
  // Looks back twice as far each time, until the start is in sight
  for (let back = 60; ; back *= 2) {
    const from = add(start(now), -back)
    const whole = between(from, began) <= 0
    const { current } = threadOf(days, whole ? began : from, now, unit)
    if (whole || !current || between(current.start, from) > 2) return current
  }
}

// How a stretch is told in a few words, or undefined when it's too short to be worth it
export const describeStretch = (stretch: Stretch | undefined, unit: Unit) => {
  if (!stretch) return undefined
  const { done, span } = stretch
  if (done === span)
    return done > (unit === 'day' ? 1 : 2) ? `${done} ${unit}s in a row` : undefined
  return done > 4 ? `${done} of ${span} ${unit}s` : undefined
}

export interface DaysOff {
  // Days (or weeks) looked at; today isn't one of them until it has an entry
  total: number
  off: number
  // Times off that ended, and how many of them were a single day
  breaks: number
  single: number
  longest?: Stretch
  // The weekday that's off more often than the others, if one clearly is
  weekday?: { day: number; off: number; of: number }
}

// The chance of at least `hits` out of `n` when each has chance p
const atLeast = (hits: number, n: number, p: number) => {
  let term = (1 - p) ** n
  let below = 0
  for (let k = 0; k < hits; k++) {
    below += term
    term *= ((n - k) / (k + 1)) * (p / (1 - p))
  }
  return 1 - below
}

// Weeks of every weekday needed before one is singled out
const MIN_WEEKS = 8

const offWeekday = (marks: Mark[]) => {
  const tally = Array.from({ length: 7 }, (_, day) => ({ day, off: 0, of: 0 }))
  for (const { date, state } of marks) {
    const entry = tally[getDay(date)]!
    entry.of++
    if (state !== 'done') entry.off++
  }
  if (tally.some((entry) => entry.of < MIN_WEEKS)) return undefined
  const top = tally.reduce((a, b) => (b.off / b.of > a.off / a.of ? b : a))
  const off = tally.reduce((sum, entry) => sum + entry.off, 0)
  const others = (off - top.off) / (marks.length - top.of)
  // Some weekday always comes out on top. It has to be well above the rest, and by more than luck:
  // days off spread at random would put this many on any one weekday less than once in a hundred.
  const luck = 7 * atLeast(top.off, off, top.of / marks.length)
  const clear = top.off / top.of >= others + 0.2 && luck < 0.01
  return clear ? top : undefined
}

export const daysOff = ({ unit, marks, stretches }: Thread): DaysOff => {
  const seen = marks.filter((mark) => mark.state !== 'open')
  const single = seen.filter((mark) => mark.state === 'mended').length
  return {
    total: seen.length,
    off: seen.filter((mark) => mark.state !== 'done').length,
    breaks: single + Math.max(0, stretches.length - 1),
    single,
    longest: stretches.length ? stretches.reduce((a, b) => (b.done > a.done ? b : a)) : undefined,
    weekday: unit === 'day' ? offWeekday(seen) : undefined
  }
}

// The rows a thread is drawn in, each `length` days (or weeks) long and at most `most` of them. Rows
// of days run from Monday to Sunday, so weekdays line up.
export const threadRows = ({ unit, marks }: Thread, length: number, most: number): Mark[][] => {
  const { add, between } = UNITS[unit]
  const today = marks.at(-1)!.date
  const last = unit === 'day' ? startOfDay(endOfWeek(today, MONDAY)) : today
  const needed = Math.ceil((between(last, marks[0]!.date) + 1) / length)
  const rows = Math.min(most, needed)
  const first = add(last, 1 - rows * length)
  const offset = between(first, marks[0]!.date)
  return Array.from({ length: rows }, (_, row) =>
    Array.from({ length }, (_, i): Mark => {
      const index = row * length + i
      return marks[offset + index] ?? { date: add(first, index), state: 'none' }
    })
  )
}

export interface Forgotten {
  habit: Habit
  // Yesterday at the habit's usual time
  at: Date
}

// Habits without an entry yesterday that usually have one on that weekday. Whoever did one and
// didn't log it can still add it; whoever had a day off had a day off.
export const maybeForgotten = (habits: Habit[], now: Date): Forgotten[] => {
  const yesterday = subDays(startOfDay(now), 1)
  return habits
    .flatMap((habit): Forgotten[] => {
      const began = startOfHabit(habit)
      const dates = habit.tracks.map((track) => new Date(track.date))
      const days = countByDay(dates)
      if (days.has(dayKey(yesterday))) return []
      const had = (day: Date) => days.has(dayKey(day))
      // The same weekday over the last four weeks, as far as the habit goes back
      const same = [1, 2, 3, 4]
        .map((weeks) => subWeeks(yesterday, weeks))
        .filter((day) => day >= began)
      const before = differenceInCalendarDays(yesterday, began)
      const recent = Array.from({ length: Math.min(28, before) }, (_, i) =>
        subDays(yesterday, i + 1)
      )
      const share = (list: Date[]) => list.filter(had).length / list.length
      if (!same.length || share(same) < 0.75) return []
      // One or two weeks of a weekday prove little: then most other days have to have it too
      if (same.length < 3 && share(recent) < 0.6) return []
      const usual = usualTime(dates, now)
      if (!usual) return []
      const at = new Date(yesterday)
      // To five minutes, but 23:59 doesn't round to today
      at.setHours(0, Math.min(DAY_MINUTES - 5, Math.round(usual.minute / 5) * 5))
      return [{ habit, at }]
    })
    .sort((a, b) => +a.at - +b.at)
}
