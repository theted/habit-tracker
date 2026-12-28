<script setup lang="ts">
import { ArrowRight, Plus, RotateCw, Sprout } from '@lucide/vue'
import { format } from 'date-fns'
import { computed, onMounted, ref } from 'vue'
import CatchUp from '../components/CatchUp.vue'
import HabitCard from '../components/HabitCard.vue'
import HabitFormDialog from '../components/HabitFormDialog.vue'
import TypicalDay from '../components/TypicalDay.vue'
import AppButton from '../components/ui/AppButton.vue'
import { useMinuteClock } from '../composables/useMinuteClock'
import { usePageFocus } from '../composables/usePageFocus'
import { usePageTitle } from '../composables/usePageTitle'
import { habitStyle } from '../lib/colors'
import { dayKey } from '../lib/stats'
import { entries } from '../lib/words'
import { reviewDefault, yearsWithEntries } from '../lib/year'
import { useHabitsStore } from '../stores/habits'
import { useSessionStore } from '../stores/session'
import { useToastStore } from '../stores/toasts'

const store = useHabitsStore()
const session = useSessionStore()
const toasts = useToastStore()
const creating = ref(false)
// From here on the cards are a row each, so that a day's worth of taps isn't a day's scrolling
const MANY = 12
const { focusPage } = usePageFocus()
usePageTitle(undefined)

const load = () => store.load().catch((err) => toasts.error(err, "Couldn't load your habits"))
onMounted(() => {
  if (store.status === 'idle') load()
})

const now = useMinuteClock()
const greeting = computed(() => {
  const hour = now.value.getHours()
  const time =
    hour < 5
      ? 'Good night'
      : hour < 12
        ? 'Good morning'
        : hour < 18
          ? 'Good afternoon'
          : 'Good evening'
  const name = session.user?.username
  return name ? `${time}, ${name.charAt(0).toUpperCase()}${name.slice(1)}` : time
})

const today = computed(() => {
  const key = dayKey(now.value)
  const habits = store.habits.map((habit) => ({
    habit,
    count: habit.tracks.filter((track) => dayKey(new Date(track.date)) === key).length
  }))
  return {
    habits,
    done: habits.filter((entry) => entry.count).length,
    entries: habits.reduce((sum, entry) => sum + entry.count, 0)
  }
})

const headline = computed(() => {
  const { done, habits } = today.value
  if (!habits.length) return 'Today'
  if (!done) return 'Nothing yet today'
  if (done < habits.length) return `${done} of ${habits.length} done today`
  return habits.length === 1 ? 'Done for today' : `All ${habits.length} done today`
})

// The year in review is worth pointing at around the turn of the year
const review = computed(() => {
  const month = now.value.getMonth()
  if (month !== 11 && month !== 0) return undefined
  const year = reviewDefault(store.habits, now.value)
  return yearsWithEntries(store.habits).includes(year) ? year : undefined
})
</script>

<template>
  <div class="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
    <p class="text-sm text-muted">{{ greeting }}. It's {{ format(now, 'EEEE d MMMM') }}.</p>
    <div class="flex items-end justify-between gap-4">
      <div class="min-w-0">
        <h1 class="mt-1 text-3xl font-extrabold tracking-tight sm:text-5xl">{{ headline }}</h1>
        <p v-if="today.entries" class="mt-1 text-muted">{{ entries(today.entries) }} so far</p>
      </div>
      <!-- Just the plus on a phone, beside the headline rather than on a line of its own -->
      <AppButton
        v-if="store.habits.length"
        class="shrink-0 max-sm:w-11 max-sm:px-0"
        @click="creating = true"
      >
        <Plus aria-hidden="true" /> <span class="max-sm:sr-only">New habit</span>
      </AppButton>
    </div>

    <!-- One mark per habit: filled once it's done -->
    <div
      v-if="store.habits.length"
      class="mt-5 flex flex-wrap gap-2"
      role="progressbar"
      :aria-valuenow="today.done"
      aria-valuemin="0"
      :aria-valuemax="store.habits.length"
      :aria-valuetext="`${today.done} of ${store.habits.length}`"
      aria-label="Habits checked off today"
    >
      <span
        v-for="entry in today.habits"
        :key="entry.habit.id"
        class="grid size-10 place-items-center rounded-full border-2 text-lg transition-colors duration-500"
        :class="entry.count ? 'border-habit bg-habit/25' : 'border-dashed border-muted/40'"
        :style="habitStyle(entry.habit.color)"
        :title="`${entry.habit.title}: ${entry.count ? 'done' : 'not yet'}`"
        aria-hidden="true"
      >
        <span :class="!entry.count && 'opacity-45 grayscale'">{{ entry.habit.emoji }}</span>
      </span>
    </div>

    <CatchUp
      v-if="session.user"
      class="mt-8"
      :habits="store.habits"
      :now
      :user-id="session.user.id"
      @done="focusPage"
    />

    <div
      v-if="store.status === 'idle' || store.status === 'loading'"
      class="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
      aria-busy="true"
    >
      <div v-for="i in 3" :key="i" class="h-44 animate-pulse rounded-2xl bg-surface-2" />
    </div>

    <div
      v-else-if="store.status === 'error' && !store.habits.length"
      class="mt-10 grid justify-items-center gap-4 rounded-3xl border border-dashed border-line px-6 py-14 text-center"
    >
      <p class="text-muted">Your habits couldn't be loaded.</p>
      <AppButton @click="load"><RotateCw aria-hidden="true" /> Try again</AppButton>
    </div>

    <div
      v-else-if="!store.habits.length"
      class="mt-10 grid justify-items-center gap-4 rounded-3xl border border-dashed border-line px-6 py-16 text-center"
    >
      <span class="grid size-16 place-items-center rounded-2xl bg-surface-2 text-fg">
        <Sprout class="size-8" aria-hidden="true" />
      </span>
      <div>
        <h2 class="text-lg font-semibold">Start your first habit</h2>
        <p class="mt-1 max-w-sm text-muted">
          Pick something small: a glass of water, ten pages, a walk. Then tap + every time you do
          it.
        </p>
      </div>
      <AppButton variant="primary" @click="creating = true">
        <Plus aria-hidden="true" /> New habit
      </AppButton>
    </div>

    <TransitionGroup
      v-else
      name="list"
      tag="div"
      appear
      class="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
    >
      <!-- One after another, but the last of forty shouldn't take seconds -->
      <HabitCard
        v-for="(habit, i) in store.habits"
        :key="habit.id"
        :habit
        :compact="store.habits.length > MANY"
        :style="{ '--i': Math.min(i, 8) }"
      />
    </TransitionGroup>

    <TypicalDay v-if="store.habits.length" class="mt-8" :habits="store.habits" :now />

    <RouterLink
      v-if="review"
      :to="{ name: 'year' }"
      class="mt-8 flex items-center justify-between gap-4 rounded-3xl bg-fg px-6 py-5 text-bg transition hover:bg-fg/85"
    >
      <span>
        <span class="block text-xl font-bold tracking-tight">Your {{ review }} in review</span>
        <span class="text-sm opacity-80">Every day of it, your records and what goes together</span>
      </span>
      <ArrowRight class="size-6 shrink-0" aria-hidden="true" />
    </RouterLink>

    <HabitFormDialog v-model:open="creating" />
  </div>
</template>
