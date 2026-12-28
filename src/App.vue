<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router'
import AppHeader from './components/AppHeader.vue'
import ToastHost from './components/ToastHost.vue'
import { useHabitsRefresh } from './composables/useHabitsRefresh'
import { usePageFocus } from './composables/usePageFocus'

const route = useRoute()
useHabitsRefresh()

const { main, announced, focusPage } = usePageFocus()

// A new page: say which, and go on from its start rather than from a link that's gone. Not for the
// first one, which the browser announces itself, nor when only the query changes.
let moved = false
useRouter().afterEach((to, from, failure) => {
  moved = !failure && from.matched.length > 0 && to.path !== from.path
})
const onEnter = () => {
  if (!moved) return
  moved = false
  focusPage()
  announced.value = document.title
}
</script>

<template>
  <button
    type="button"
    class="sr-only rounded-xl bg-fg font-medium text-bg focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2"
    @click="focusPage"
  >
    Skip to content
  </button>
  <AppHeader v-if="route.name && route.name !== 'login'" />
  <main ref="main" tabindex="-1" class="outline-none">
    <RouterView v-slot="{ Component, route: current }">
      <Transition name="page" mode="out-in" @enter="onEnter">
        <component :is="Component" :key="current.path" />
      </Transition>
    </RouterView>
  </main>
  <p class="sr-only" aria-live="polite">{{ announced }}</p>
  <ToastHost />
</template>
