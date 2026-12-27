import { useDocumentVisibility } from '@vueuse/core'
import { watch } from 'vue'
import { useHabitsStore } from '../stores/habits'

// Entries also arrive from elsewhere (another device, a hook using a key), and a tab or a home
// screen app can stay open for days: fetch again whenever it comes back into view
export const useHabitsRefresh = () => {
  const store = useHabitsStore()
  const visibility = useDocumentVisibility()
  watch(visibility, (state) => {
    // A quiet refresh: if it fails, what's on screen stays
    if (state === 'visible' && store.status === 'ready') store.refresh().catch(() => {})
  })
}
