import { toValue, watchEffect, type MaybeRefOrGetter } from 'vue'

// The page's own title, for tabs, history and screen readers (App.vue reads it out on arrival)
export const usePageTitle = (title: MaybeRefOrGetter<string | undefined>) => {
  watchEffect(() => {
    const own = toValue(title)
    document.title = own ? `${own} · Habits` : 'Habits'
  })
}
