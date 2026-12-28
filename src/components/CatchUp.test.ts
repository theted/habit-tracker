import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useHabitsStore } from '../stores/habits'
import { useToastStore } from '../stores/toasts'
import { flushPromises, json, makeHabit, mockFetch, mountWithApp } from '../test/utils'
import CatchUp from './CatchUp.vue'

// Monday morning
const now = new Date('2026-12-28T08:00:00Z')

beforeEach(() => {
  vi.useFakeTimers({ now, toFake: ['Date'] })
})

// Every evening for a month, but not yesterday
const daily = (title: string, hour: number) =>
  makeHabit({
    title,
    createdAt: '2026-11-20T08:00:00.000Z',
    tracks: Array.from({ length: 30 }, (_, i) => ({
      id: i + 1,
      date: new Date(Date.UTC(2026, 10, 27 + i, hour, 30)).toISOString()
    }))
  })

const mountCatchUp = async (habits = [daily('Read', 21), daily('Run', 7)]) => {
  const result = await mountWithApp(CatchUp, { habits, now, userId: 1 })
  const store = useHabitsStore()
  store.habits = habits
  await result.wrapper.setProps({ habits: store.habits })
  return result.wrapper
}

describe('CatchUp', () => {
  it('asks about yesterday, in the order of the day', async () => {
    const wrapper = await mountCatchUp()

    expect(wrapper.get('h2').text()).toBe('Forgot to tap on Sunday?')
    expect(
      wrapper.findAll('[data-forgotten]').map((button) => button.attributes('aria-label'))
    ).toEqual(['Add Run on Sunday at 07:30', 'Add Read on Sunday at 21:30'])
  })

  it('adds an entry at its usual time, with an undo, and keeps the focus nearby', async () => {
    const wrapper = await mountCatchUp()
    const fetch = mockFetch((method, _url, body) =>
      method === 'POST'
        ? json({ id: 99, habitId: 1, date: (body as { date: string }).date }, 201)
        : json(null, 204)
    )

    await wrapper.get('[data-forgotten]').trigger('click')
    await flushPromises()

    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({
      date: '2026-12-27T07:30:00.000Z'
    })
    expect(wrapper.findAll('[data-forgotten]')).toHaveLength(1)
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Add Read on Sunday at 21:30')

    const toast = useToastStore().toasts[0]!
    expect(toast.message).toBe('📚 Run logged for Sunday, 07:30')
    await toast.action!.run()
    await flushPromises()
    expect(wrapper.findAll('[data-forgotten]')).toHaveLength(2)
  })

  it('takes a day off for an answer, for that day', async () => {
    const wrapper = await mountCatchUp()

    await wrapper.get('[data-day-off]').trigger('click')

    expect(wrapper.find('h2').exists()).toBe(false)
    expect(wrapper.emitted('done')).toHaveLength(1)

    // A day later there may be something to ask again
    const store = useHabitsStore()
    for (const { tracks } of store.habits) {
      const last = new Date(tracks.at(-1)!.date)
      tracks.push({ id: 50, date: new Date(+last + 86_400_000).toISOString() })
    }
    await wrapper.setProps({ now: new Date('2026-12-29T08:00:00Z') })
    expect(wrapper.get('h2').text()).toBe('Forgot to tap on Monday?')
  })

  it('asks about a few at most', async () => {
    const wrapper = await mountCatchUp(Array.from({ length: 9 }, (_, i) => daily(`Habit ${i}`, 9)))

    expect(wrapper.findAll('[data-forgotten]')).toHaveLength(6)
    expect(wrapper.text()).toContain('and 3 more')
  })

  it('has nothing to ask when nothing is missing', async () => {
    const wrapper = await mountCatchUp([])
    expect(wrapper.html()).not.toContain('section')
  })
})
