import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useHabitsStore } from '../stores/habits'
import { flushPromises, json, makeHabit, mockFetch, mountWithApp } from '../test/utils'
import HabitView from './HabitView.vue'

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-28T15:00:00Z'), toFake: ['Date'] })
})

const habit = makeHabit({
  id: 7,
  tracks: [{ id: 3, date: '2026-12-27T08:00:00.000Z' }],
  earlier: { count: 2, first: '2024-03-01T08:00:00.000Z' }
})
const older = [
  { id: 1, date: '2024-03-01T08:00:00.000Z' },
  { id: 2, date: '2024-03-02T08:00:00.000Z' }
]

const mountHabit = async (history: () => Response, id = '7') => {
  mockFetch((_method, url) => (url.includes('/tracks') ? history() : json([habit])))
  const { wrapper } = await mountWithApp(HabitView, { id })
  await flushPromises()
  return wrapper
}

describe('HabitView', () => {
  it('waits for the whole history before it names records', async () => {
    const wrapper = await mountHabit(() => json({ tracks: older, earlier: null }))

    expect(wrapper.get('h1').text()).toBe('Read')
    expect(wrapper.text()).toContain('Since 1 March 2024')
    expect(wrapper.get('[aria-label="Statistics"]').text()).toMatch(/Best streak\s*2/)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('shows what it has when the rest fails, says so, and tries again', async () => {
    let up = false
    const wrapper = await mountHabit(() =>
      up ? json({ tracks: older, earlier: null }) : json({ error: 'Internal Server Error' }, 500)
    )
    expect(wrapper.get('h1').text()).toBe('Read')
    expect(wrapper.get('[role="alert"]').text()).toContain('27 December 2026')
    // The total is known all the same
    expect(wrapper.get('[aria-label="Statistics"]').text()).toMatch(/All time\s*3/)

    up = true
    await wrapper.get('[role="alert"] button').trigger('click')
    await flushPromises()

    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(useHabitsStore().byId(7)!.tracks).toHaveLength(3)
  })

  it('says when there is no such habit', async () => {
    const wrapper = await mountHabit(() => json({}, 404), '8')
    expect(wrapper.get('h1').text()).toBe('Habit not found')
  })
})
