import { createSharedComposable, tryOnScopeDispose, useEventListener } from '@vueuse/core'
import { shallowRef } from 'vue'

const MINUTE = 60_000

const useSharedClock = createSharedComposable(() => {
  const now = shallowRef(new Date())
  let timer: ReturnType<typeof setTimeout> | undefined

  const tick = () => {
    now.value = new Date()
    clearTimeout(timer)
    timer = setTimeout(tick, MINUTE - (Date.now() % MINUTE))
  }
  tick()

  // Timers stand still while a laptop sleeps, and run late in a tab nobody is looking at
  const catchUp = () => {
    if (Date.now() - now.value.getTime() >= MINUTE) tick()
  }
  useEventListener(document, 'visibilitychange', catchUp)
  useEventListener(window, ['focus', 'pointerdown'], catchUp, { passive: true })

  tryOnScopeDispose(() => clearTimeout(timer))
  return { now, catchUp }
})

// The current time, to the minute: enough for "today" to roll over on a page left open, without
// re-rendering every frame. One clock for the whole page, which ticks as the minute turns, so
// everything on it moves on to a new day together and at midnight.
export const useMinuteClock = () => {
  const { now, catchUp } = useSharedClock()
  catchUp()
  return now
}
