import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import WeeklyTrend from './WeeklyTrend.vue'

// A Sunday, the last day of a week
const NOW = new Date('2026-12-27T15:00:00Z')
const daily = (from: string, days: number) =>
  Array.from({ length: days }, (_, i) => new Date(Date.parse(from) + i * 86_400_000))

describe('WeeklyTrend', () => {
  it('draws a column per week and says which way it is going', () => {
    const early = daily('2026-10-26T08:00:00Z', 28).filter((_, i) => i % 7 === 0)
    const dates = [...early, ...daily('2026-11-23T08:00:00Z', 35)]
    const wrapper = mount(WeeklyTrend, { props: { dates, began: dates[0]!, now: NOW } })

    expect(wrapper.findAll('[data-week]')).toHaveLength(9)
    expect(wrapper.get('[data-insight]').text()).toBe(
      'Up: 7 a week over the last four, 1 the four before'
    )
  })

  it('says a new habit is too new to compare', () => {
    const dates = daily('2026-12-20T08:00:00Z', 3)
    const wrapper = mount(WeeklyTrend, { props: { dates, began: dates[0]!, now: NOW } })

    expect(wrapper.get('[data-insight]').text()).toContain('still new')
  })
})
