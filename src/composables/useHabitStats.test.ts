import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { defineComponent, reactive } from 'vue'
import { makeHabit } from '../test/utils'
import { useHabitStats } from './useHabitStats'

const stats = (habit: ReturnType<typeof makeHabit>) => {
  let result!: ReturnType<typeof useHabitStats>
  mount(
    defineComponent({
      setup: () => {
        result = useHabitStats(() => habit)
        return () => null
      }
    })
  )
  return result
}

describe('useHabitStats', () => {
  // The clock only ticks once a minute, so a new entry is often later than it
  it('counts an entry made since the clock last ticked', () => {
    vi.useFakeTimers({ now: new Date('2026-12-27T23:59:40Z'), toFake: ['Date'] })
    const habit = reactive(makeHabit())
    const { now, summary } = stats(habit)

    habit.tracks.push({ id: 1, date: '2026-12-28T00:00:10.000Z' })

    expect(+now.value).toBe(Date.parse('2026-12-28T00:00:10.000Z'))
    expect(summary.value.today).toBe(1)
  })
})
