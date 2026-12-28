import { mount } from '@vue/test-utils'
import { subDays } from 'date-fns'
import { describe, expect, it } from 'vitest'
import { countByDay } from '../lib/stats'
import type { Unit } from '../lib/thread'
import HabitThread from './HabitThread.vue'

const now = new Date('2026-12-28T19:40:00Z')

// x is a day with an entry, . one without; the last is today
const mountThread = (text: string, unit: Unit = 'day') =>
  mount(HabitThread, {
    props: {
      days: countByDay(
        [...text].flatMap((mark, i) => (mark === 'x' ? [subDays(now, text.length - 1 - i)] : []))
      ),
      began: subDays(now, text.length - 1),
      now,
      unit
    }
  })

const facts = (wrapper: ReturnType<typeof mountThread>) =>
  wrapper.findAll('dl > div').map((fact) => fact.findAll('dt, dd').map((part) => part.text()))

describe('HabitThread', () => {
  it('stitches over single days off and leaves longer ones open', () => {
    const wrapper = mountThread('xxx.xxxx..xxx.')

    expect(wrapper.findAll('[data-stitch]')).toHaveLength(1)
    expect(wrapper.findAll('[data-off]')).toHaveLength(2)
    expect(wrapper.findAll('[data-open]')).toHaveLength(1)
    expect(wrapper.get('[role="img"]').attributes('aria-label')).toBe(
      'The last 14 days: 10 days with an entry, 1 day off with an entry on both sides, 2 days in longer times off'
    )
  })

  it('says what usually happens after a day off once there are enough of them', () => {
    expect(mountThread('xx.xx.xx.xx.xx..xx').get('[data-insight]').text()).toBe(
      "After a day off you're usually back the next day: 4 of 5 times since 11 December"
    )
    expect(mountThread('xx..xx..xx..xx.xx').get('[data-insight]').text()).toBe(
      'Time off tends to last: back the next day 1 of 4 times since 12 December'
    )
  })

  it('sticks to counting while there are few', () => {
    expect(mountThread('xxxx.xxx.xx').get('[data-insight]').text()).toBe(
      '2 days off out of 11 since 18 December, back the next day each time'
    )
    // Yesterday was off, and today is still open
    expect(mountThread('xxxx.xxx.xx..').get('[data-insight]').text()).toBe(
      '3 days off out of 12 since 16 December'
    )
    expect(mountThread('xxxxxxxx.').get('[data-insight]').text()).toBe(
      'Not one day off since 20 December'
    )
    expect(mountThread('x.x').get('[data-insight]').text()).toBe(
      'A few more days, and this starts to say something'
    )
  })

  it('tells the stretch that is going on from the longest', () => {
    expect(facts(mountThread('xxxxxx..xxx.x'))).toEqual([
      ['This stretch', '4 of 5 days', 'Since 24 December'],
      ['Longest stretch', '6 days', '16 December to 21 December'],
      ['Off in all', '3 days', 'Of 13 since 16 December']
    ])
    expect(facts(mountThread('xx..xxxxx'))[0]).toEqual([
      'This stretch',
      '5 days',
      'Since 24 December, the longest yet'
    ])
    expect(facts(mountThread('xxxxxxx...'))[0]).toEqual([
      'This stretch',
      'Not begun',
      'The next entry starts it'
    ])
  })

  it('goes by weeks for a habit of a few days a week', () => {
    const wrapper = mountThread('x..x...'.repeat(6), 'week')
    expect(wrapper.get('h2').text()).toBe('Weeks off')
    expect(wrapper.get('[data-insight]').text()).toBe('Not one week off since 17 November')
  })
})
