import { describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { useHabitsStore } from '../stores/habits'
import { flushPromises, json, makeHabit, mockFetch, mountWithApp } from '../test/utils'
import { useHabitsRefresh } from './useHabitsRefresh'

const show = (state: 'visible' | 'hidden') => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)
  document.dispatchEvent(new Event('visibilitychange'))
}

describe('useHabitsRefresh', () => {
  it('fetches the habits again when the page comes back into view', async () => {
    const Host = defineComponent({
      setup: () => {
        useHabitsRefresh()
        return () => null
      }
    })
    const habit = makeHabit()
    const fetch = mockFetch(() => json([habit]))
    const { wrapper } = await mountWithApp(Host)
    await useHabitsStore().load()

    show('hidden')
    show('visible')
    await flushPromises()

    expect(fetch).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })
})
