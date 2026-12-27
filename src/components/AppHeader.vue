<script setup lang="ts">
import { Check, Moon, Sun } from '@lucide/vue'
import { useTheme } from '../composables/useTheme'
import { useSessionStore } from '../stores/session'

const theme = useTheme()
const session = useSessionStore()
</script>

<template>
  <header class="sticky top-0 z-40 border-b border-line bg-bg/75 backdrop-blur-xl">
    <div class="mx-auto flex h-16 max-w-5xl items-center gap-4 px-4 sm:px-6">
      <RouterLink to="/" class="flex items-center gap-2.5 font-semibold tracking-tight">
        <span
          class="grid size-8 place-items-center rounded-lg bg-linear-to-br from-violet-500 to-fuchsia-500 text-white shadow-card"
        >
          <Check class="size-4" :stroke-width="3" aria-hidden="true" />
        </span>
        Habits
      </RouterLink>
      <nav class="ml-auto flex items-center gap-1 text-sm" aria-label="Main">
        <RouterLink
          :to="{ name: 'home' }"
          class="rounded-lg px-3 py-1.5 font-medium text-muted transition hover:bg-surface-2 hover:text-fg"
          exact-active-class="bg-surface-2 text-fg"
        >
          Habits
        </RouterLink>
        <RouterLink
          :to="{ name: 'year' }"
          class="rounded-lg px-3 py-1.5 font-medium text-muted transition hover:bg-surface-2 hover:text-fg"
          active-class="bg-surface-2 text-fg"
        >
          Year
        </RouterLink>
        <RouterLink
          :to="{ name: 'agents' }"
          class="rounded-lg px-3 py-1.5 font-medium text-muted transition hover:bg-surface-2 hover:text-fg"
          active-class="bg-surface-2 text-fg"
        >
          Agents
        </RouterLink>
        <button
          type="button"
          class="ml-1 grid size-9 place-items-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-fg"
          :aria-label="
            theme.resolved.value === 'dark' ? 'Use the light theme' : 'Use the dark theme'
          "
          @click="theme.toggle"
        >
          <Transition
            mode="out-in"
            enter-from-class="opacity-0 rotate-45 scale-75"
            leave-to-class="opacity-0 -rotate-45 scale-75"
            enter-active-class="transition duration-200"
            leave-active-class="transition duration-150"
          >
            <Sun v-if="theme.resolved.value === 'dark'" class="size-4" aria-hidden="true" />
            <Moon v-else class="size-4" aria-hidden="true" />
          </Transition>
        </button>
        <RouterLink
          v-if="session.user"
          :to="{ name: 'settings' }"
          class="ml-1 flex items-center gap-2 rounded-full py-1 pr-1 pl-1 font-medium text-muted transition hover:bg-surface-2 hover:text-fg sm:pr-3"
          exact-active-class="bg-surface-2 text-fg"
          :aria-label="`Settings for ${session.user.username}`"
        >
          <span
            class="grid size-7 place-items-center rounded-full bg-linear-to-br from-violet-500 to-fuchsia-500 text-xs font-semibold text-white uppercase"
            aria-hidden="true"
          >
            {{ session.user.username.charAt(0) }}
          </span>
          <span class="hidden max-w-32 truncate sm:inline">{{ session.user.username }}</span>
        </RouterLink>
      </nav>
    </div>
  </header>
</template>
