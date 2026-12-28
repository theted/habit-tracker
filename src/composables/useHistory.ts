import { computed, ref, watch } from 'vue'
import { useHabitsStore } from '../stores/habits'
import type { Habit } from '../types'

// The list of habits comes with the last year or so of entries. A page that adds up everything asks
// for the rest with this: it's fetched whenever some is missing.
export const useHistory = (habits: () => Habit[]) => {
  const store = useHabitsStore()
  const missing = computed(() => habits().some((habit) => habit.earlier))
  const failed = ref(false)

  const load = async () => {
    failed.value = false
    try {
      for (const { id } of habits().filter((habit) => habit.earlier)) await store.loadHistory(id)
    } catch {
      failed.value = true
    }
  }
  watch(missing, (is) => is && load(), { immediate: true })

  return { missing, failed, load }
}
