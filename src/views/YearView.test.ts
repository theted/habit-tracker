import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useHabitsStore } from '../stores/habits'
import { flushPromises, json, makeHabit, mockFetch, mountWithApp } from '../test/utils'
import type { Habit } from '../types'
import YearView from './YearView.vue'

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-27T15:00:00Z'), toFake: ['Date'] })
})

const habit = (title: string, dates: string[]) =>
  makeHabit({
    title,
    createdAt: dates[0] ?? '2026-12-27T08:00:00.000Z',
    tracks: dates.map((date, id) => ({ id, date }))
  })

const mountYear = async (habits: Habit[]) => {
  mockFetch(() => json(habits))
  const result = await mountWithApp(YearView)
  await useHabitsStore().load()
  await flushPromises()
  return result.wrapper
}

describe('YearView', () => {
  it('adds up the year and draws each day and habit', async () => {
    const wrapper = await mountYear([
      habit('Read', ['2026-03-01T21:00:00.000Z', '2026-03-02T22:00:00.000Z']),
      habit('Run', ['2026-03-02T07:00:00.000Z', '2026-12-27T07:00:00.000Z'])
    ])

    expect(wrapper.get('h1').text()).toBe('Your 2026 so far')
    expect(wrapper.get('#taps').text()).toContain('4')
    expect(wrapper.findAll('[data-day]')).toHaveLength(365)
    expect(wrapper.findAll('[data-habit]')).toHaveLength(2)
    expect(wrapper.text()).toContain('2 days in a row')
    expect(wrapper.text()).toContain('Monday 2 March')
  })

  it('keeps quiet about records when there is one entry', async () => {
    const wrapper = await mountYear([habit('Read', ['2026-12-27T09:00:00.000Z'])])

    expect(wrapper.find('[data-early]').exists()).toBe(true)
    expect(wrapper.find('dl').exists()).toBe(false)
  })

  it('has something to say before the first tap', async () => {
    const wrapper = await mountYear([habit('Read', [])])

    expect(wrapper.find('[data-empty]').exists()).toBe(true)
  })
})
