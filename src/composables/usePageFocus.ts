import { createSharedComposable } from '@vueuse/core'
import { ref, shallowRef } from 'vue'

// Where the keyboard and a screen reader go on from when what they were on has gone: the start of
// the page's content. App.vue owns the element.
export const usePageFocus = createSharedComposable(() => {
  const main = shallowRef<HTMLElement | null>(null)
  const announced = ref('')
  return {
    main,
    // For a live region
    announced,
    focusPage: () => main.value?.focus({ preventScroll: true })
  }
})
