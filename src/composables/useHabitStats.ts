import { useMinuteClock } from './useMinuteClock'
import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { countByDay, summarize } from '../lib/stats'
import { currentStretch, paceOf } from '../lib/thread'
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
  const began = computed(() => startOfHabit(toValue(habit)))
  const summary = computed(() =>
    summarize(dates.value, began.value, now.value, toValue(habit).earlier?.count)
  )
  // The stretch that's going on, by the day or by the week, whichever the habit goes by
  const unit = computed(() => paceOf(days.value, now.value))
  const stretch = computed(() => currentStretch(days.value, began.value, now.value, unit.value))
  return { now, dates, days, began, summary, unit, stretch }
}
