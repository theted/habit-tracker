import { useMinuteClock } from './useMinuteClock'
import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { countByDay, summarize } from '../lib/stats'
import { startOfHabit } from '../lib/year'
import type { Habit } from '../types'

export const useHabitStats = (habit: MaybeRefOrGetter<Habit>) => {
  // Ticks once a minute, so a page left open rolls over to the next day by itself
  const clock = useMinuteClock()
  const dates = computed(() => toValue(habit).tracks.map((track) => new Date(track.date)))
  // Never before the newest entry: one just made is later than the last tick, and the charts
  // would leave it out until the next one (or count it as tomorrow's, around midnight)
  const now = computed(() => {
    const newest = dates.value.at(-1)
    return newest && newest > clock.value ? newest : clock.value
  })
  const days = computed(() => countByDay(dates.value))
  const summary = computed(() =>
    summarize(dates.value, startOfHabit(toValue(habit)), now.value, toValue(habit).earlier?.count)
  )
  return { now, dates, days, summary }
}
