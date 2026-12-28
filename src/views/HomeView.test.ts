import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useHabitsStore } from '../stores/habits'
import { flushPromises, json, makeHabit, mockFetch, mountWithApp } from '../test/utils'
import type { Habit } from '../types'
import HomeView from './HomeView.vue'

const mountHome = async (habits: Habit[]) => {
  mockFetch((method) =>
    method === 'POST'
      ? json({ id: 99, habitId: habits[0]!.id, date: new Date().toISOString() }, 201)
      : json(habits)
  )
  const { wrapper } = await mountWithApp(HomeView)
  await useHabitsStore().ensureLoaded()
  await flushPromises()
  return wrapper
}

describe('HomeView around midnight', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      now: new Date('2026-12-27T23:59:40Z'),
      toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval']
    })
  })

  const read = (tracks = [{ id: 1, date: '2026-12-27T21:00:00.000Z' }]) => makeHabit({ tracks })

  it('moves on to the new day on the stroke of twelve', async () => {
    const wrapper = await mountHome([read()])
    expect(wrapper.get('h1').text()).toBe('Done for today')
    expect(wrapper.text()).toContain('Sunday 27 December')

    await vi.advanceTimersByTimeAsync(20_500)

    expect(wrapper.text()).toContain('Monday 28 December')
    expect(wrapper.get('h1').text()).toBe('Nothing yet today')
  })

  it('counts a tap just after midnight, in the headline as on the card', async () => {
    const wrapper = await mountHome([read([])])
    await vi.advanceTimersByTimeAsync(25_000)

    await wrapper.get('button[aria-label="Log Read"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('article').text()).toContain('1 today')
    expect(wrapper.get('h1').text()).toBe('Done for today')
  })

  it('knows the day at once when a sleeping laptop wakes up', async () => {
    const wrapper = await mountHome([read()])

    // Timers stand still while it sleeps
    vi.setSystemTime(new Date('2026-12-28T07:00:00Z'))
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()

    expect(wrapper.text()).toContain('Monday 28 December')
  })
})
