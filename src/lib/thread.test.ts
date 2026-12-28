import { subDays } from 'date-fns'
import { describe, expect, it } from 'vitest'
import { makeHabit } from '../test/utils'
import { countByDay } from './stats'
import {
  currentStretch,
  daysOff,
  describeStretch,
  maybeForgotten,
  paceOf,
  threadOf,
  threadRows,
  type Unit
} from './thread'

// Monday evening
const now = new Date('2026-12-28T19:40:00Z')

// A habit drawn as text, oldest first and today last: x is a day with an entry, . one without
const drawn = (text: string) => {
  const dates = [...text].flatMap((mark, i) =>
    mark === 'x' ? [subDays(now, text.length - 1 - i)] : []
  )
  return { days: countByDay(dates), began: subDays(now, text.length - 1), dates }
}
const thread = (text: string, unit: Unit = 'day') => {
  const { days, began } = drawn(text)
  return threadOf(days, began, now, unit)
}
const told = (text: string) => {
  const { days, began } = drawn(text)
  return describeStretch(currentStretch(days, began, now, 'day'), 'day')
}

describe('threadOf', () => {
  it('mends one day off and ends at two', () => {
    const { marks, stretches } = thread('xx.xx..x.')

    expect(marks.map((mark) => mark.state)).toEqual([
      'done',
      'done',
      'mended',
      'done',
      'done',
      'off',
      'off',
      'done',
      'open'
    ])
    expect(stretches.map(({ done, span }) => [done, span])).toEqual([
      [4, 5],
      [1, 1]
    ])
  })

  it('goes on while today is open, and through one day off before it', () => {
    expect(thread('xxx.').current).toMatchObject({ done: 3, span: 3 })
    // Yesterday off is in the total: never better than it is
    expect(thread('xxx..').current).toMatchObject({ done: 3, span: 4 })
    expect(thread('xxx.x').current).toMatchObject({ done: 4, span: 5 })
    expect(thread('xxx...').current).toBeUndefined()
    expect(thread('.').current).toBeUndefined()
  })

  it('goes by weeks for a habit of a few days a week', () => {
    // 21 days up to Monday: three weeks with something in them, and this one still open
    const { marks, stretches } = thread('x..x.....x........x..', 'week')
    expect(marks.map((mark) => mark.state)).toEqual(['done', 'done', 'done', 'open'])
    expect(stretches).toHaveLength(1)
  })
})

describe('paceOf', () => {
  it.each([
    ['x', 'day'],
    ['.', 'day'],
    ['xx.x.xx.', 'day'],
    ['x..x..x..x..x..x..x', 'week'],
    // It counts what's been going on lately
    [`${'x'.repeat(100)}${'x......'.repeat(8)}`, 'week'],
    // Picked up again after a pause
    [`${'x..'.repeat(20)}${'.'.repeat(70)}xxx`, 'day'],
    // Left alone for months
    [`${'x..'.repeat(20)}${'.'.repeat(70)}`, 'week']
  ])('of %s is by the %s', (text, unit) => {
    expect(paceOf(drawn(text).days, now)).toBe(unit)
  })
})

describe('describeStretch', () => {
  it.each([
    ['xxxxx', '5 days in a row'],
    ['xxxxxx.', '6 days in a row'],
    ['xxxxxx..', '6 of 7 days'],
    ['xxxx.xxxx.xx', '10 of 12 days'],
    ['x', undefined],
    // Too little to make something of
    ['xx.x', undefined],
    ['xxxxxxxx...', undefined]
  ])('tells %s as %s', (text, words) => expect(told(text)).toBe(words))

  it('tells weeks as weeks', () => {
    const { days, began } = drawn(`${'x..x...'.repeat(12)}`)
    expect(describeStretch(currentStretch(days, began, now, 'week'), 'week')).toBe(
      '12 weeks in a row'
    )
  })

  it('finds the start of a stretch of years', () => {
    expect(told(`..${'x'.repeat(500)}.${'x'.repeat(400)}`)).toBe('900 of 901 days')
  })
})

describe('daysOff', () => {
  it('counts how often one day off stayed one day', () => {
    expect(daysOff(thread('xxx.xx..x.xxxx.xx.'))).toMatchObject({
      total: 17,
      off: 5,
      breaks: 4,
      single: 3,
      longest: { done: 7, span: 9 }
    })
  })

  it('has nothing to say about a habit that begins today', () => {
    expect(daysOff(thread('.'))).toMatchObject({ total: 0, off: 0, breaks: 0 })
  })

  it('names a weekday only when it stands out, over enough weeks', () => {
    // Every text ends on a Monday, so with whole weeks the sixth from last mark of each is a Sunday
    const sundaysOff = 'xxxxx.x'
    expect(daysOff(thread(sundaysOff.repeat(12))).weekday).toEqual({ day: 0, off: 12, of: 12 })
    expect(daysOff(thread(sundaysOff.repeat(5))).weekday).toBeUndefined()
    // Three days off, all of them Sundays: that still happens by chance
    const threeSundays = `${'xxxxxxx'.repeat(3)}${sundaysOff}`.repeat(3)
    expect(daysOff(thread(threeSundays)).weekday).toBeUndefined()
  })
})

describe('threadRows', () => {
  it('ends with the week we are in, and lines the weekdays up', () => {
    const rows = threadRows(thread('x'.repeat(40)), 28, 6)

    expect(rows).toHaveLength(2)
    expect(rows.every((row) => row.length === 28 && row[0]!.date.getDay() === 1)).toBe(true)
    const states = rows.flat().map((mark) => mark.state)
    // Six days still to come, after today
    expect(states.slice(-7)).toEqual(['done', ...Array.from({ length: 6 }, () => 'none')])
    expect(states.filter((state) => state === 'done')).toHaveLength(40)
  })

  it('shows the latest part when it does not all fit', () => {
    const rows = threadRows(thread('x'.repeat(200)), 28, 2)
    expect(rows).toHaveLength(2)
    expect(rows[0]![0]!.state).toBe('done')
  })
})

describe('maybeForgotten', () => {
  // `text` ends yesterday, a Sunday
  const habit = (text: string, hour = 21) =>
    makeHabit({
      createdAt: subDays(now, text.length).toISOString(),
      tracks: [...text].flatMap((mark, i) => {
        const date = subDays(now, text.length - i)
        date.setHours(hour, 43)
        return mark === 'x' ? [{ id: i, date: date.toISOString() }] : []
      })
    })
  const asked = (...habits: ReturnType<typeof habit>[]) => maybeForgotten(habits, now)

  it('asks about a daily habit without an entry yesterday, at its usual time', () => {
    const [read] = asked(habit(`${'x'.repeat(30)}.`))
    expect(read!.at).toEqual(new Date('2026-12-27T21:45:00Z'))
  })

  it("doesn't when there is one, when Sundays are usually off, or when it's too new", () => {
    expect(asked(habit('x'.repeat(30)))).toEqual([])
    expect(asked(habit(`${'xxxxxx.'.repeat(5)}`))).toEqual([])
    expect(asked(habit('xxxxx.'))).toEqual([])
    expect(asked(habit('............'))).toEqual([])
  })

  it('asks about a weekly one on its own day, and puts them in the order of the day', () => {
    const sundays = habit(`${'......x'.repeat(4)}.......`, 9)
    const daily = habit(`${'x'.repeat(30)}.`)
    expect(asked(daily, sundays).map((entry) => entry.habit.id)).toEqual([sundays.id, daily.id])
  })
})
