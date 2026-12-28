<script setup lang="ts">
import {
  ArrowLeft,
  CalendarDays,
  CalendarRange,
  Flame,
  Gauge,
  Pencil,
  Sigma,
  Trash2,
  Trophy
} from '@lucide/vue'
import { format } from 'date-fns'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useHabitStats } from '../composables/useHabitStats'
import { useTracking } from '../composables/useTracking'
import { habitStyle } from '../lib/colors'
import { entries } from '../lib/words'
import { useHabitsStore } from '../stores/habits'
import { useToastStore } from '../stores/toasts'
import type { Habit } from '../types'
import ActivityList from './ActivityList.vue'
import ConfirmDialog from './ConfirmDialog.vue'
import HabitFormDialog from './HabitFormDialog.vue'
import HabitPatterns from './HabitPatterns.vue'
import HabitRhythm from './HabitRhythm.vue'
import HabitThread from './HabitThread.vue'
import HabitTiming from './HabitTiming.vue'
import HeatmapGrid from './HeatmapGrid.vue'
import LogPastEntry from './LogPastEntry.vue'
import StatTile from './StatTile.vue'
import TrackButton from './TrackButton.vue'
import WeeklyTrend from './WeeklyTrend.vue'
import AppButton from './ui/AppButton.vue'

const { habit } = defineProps<{ habit: Habit }>()

const store = useHabitsStore()
const toasts = useToastStore()
const router = useRouter()
const { summary, dates, days, now, began, unit, stretch } = useHabitStats(() => habit)
const { track } = useTracking()

// "13 days", or "26 of 28 days" when it went on over a day off
const streak = computed(() => {
  const { done, span } = stretch.value ?? { done: 0, span: 0 }
  const word = span === 1 ? unit.value : `${unit.value}s`
  return { value: done, unit: done === span ? word : `of ${span} ${word}` }
})

const editing = ref(false)
const deleting = ref(false)
const deleteBusy = ref(false)

const remove = async () => {
  deleteBusy.value = true
  try {
    await store.remove(habit.id)
    deleting.value = false
    toasts.show(`${habit.emoji} ${habit.title} deleted`)
    await router.push({ name: 'home' })
  } catch (err) {
    toasts.error(err, "Couldn't delete the habit")
  } finally {
    deleteBusy.value = false
  }
}

const deleteMessage = computed(() => {
  const total = summary.value.total
  const what =
    total === 0
      ? 'the habit'
      : total === 1
        ? 'the habit and its one entry'
        : `the habit and all ${total} of its entries`
  return `This removes ${what}. It can't be undone.`
})
</script>

<template>
  <div
    class="mx-auto grid max-w-5xl gap-5 px-4 py-8 sm:px-6 sm:py-10"
    :style="habitStyle(habit.color)"
  >
    <RouterLink
      to="/"
      class="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-muted transition hover:text-fg"
    >
      <ArrowLeft class="size-4" aria-hidden="true" /> All habits
    </RouterLink>

    <header
      class="relative overflow-hidden rounded-3xl border border-line bg-surface p-6 shadow-card sm:p-8"
    >
      <div
        class="pointer-events-none absolute -top-28 -right-20 size-80 rounded-full bg-habit/20 blur-3xl"
        aria-hidden="true"
      />
      <!-- On a phone the actions get a row of their own under the title -->
      <div class="relative grid gap-5 sm:flex sm:items-center">
        <div class="flex min-w-0 flex-1 items-center gap-4 sm:gap-5">
          <span
            class="grid size-14 shrink-0 place-items-center rounded-2xl bg-habit/15 text-3xl sm:size-16 sm:text-4xl"
          >
            {{ habit.emoji }}
          </span>
          <div class="min-w-0">
            <h1 class="text-2xl font-semibold tracking-tight break-words sm:text-3xl">
              {{ habit.title }}
            </h1>
            <p v-if="habit.description" class="mt-1 text-muted">{{ habit.description }}</p>
            <p class="mt-1 text-sm text-muted">Since {{ format(began, 'd MMMM yyyy') }}</p>
          </div>
        </div>
        <div class="flex items-center justify-end gap-1">
          <AppButton variant="ghost" size="icon" aria-label="Edit habit" @click="editing = true">
            <Pencil aria-hidden="true" />
          </AppButton>
          <AppButton
            variant="ghost"
            size="icon"
            aria-label="Delete habit"
            class="hover:text-rose-600"
            @click="deleting = true"
          >
            <Trash2 aria-hidden="true" />
          </AppButton>
          <TrackButton
            class="ml-2"
            size="lg"
            :color="habit.color"
            :label="`Log ${habit.title}`"
            @track="track(habit)"
          />
        </div>
      </div>
    </header>

    <section aria-label="Statistics" class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      <StatTile label="Today" :value="summary.today" :icon="CalendarDays" />
      <StatTile label="Streak" :value="streak.value" :unit="streak.unit" :icon="Flame" />
      <StatTile
        label="Best streak"
        :value="summary.bestStreak"
        :unit="summary.bestStreak === 1 ? 'day' : 'days'"
        :icon="Trophy"
      />
      <StatTile label="Last 7 days" :value="summary.last7" :icon="CalendarRange" />
      <StatTile label="Per day" :value="summary.dailyAverage" :decimals="1" :icon="Gauge" />
      <StatTile label="All time" :value="summary.total" :icon="Sigma" />
    </section>

    <HabitThread :days :began :now :unit />

    <section class="rounded-3xl border border-line bg-surface p-5 shadow-card sm:p-6">
      <header class="mb-4">
        <h2 class="font-semibold">The past year</h2>
        <p class="text-sm text-muted">Every square is a day, darker for more entries.</p>
      </header>
      <HeatmapGrid :days :now />
    </section>

    <HabitPatterns :dates :days :now />
    <WeeklyTrend :dates :began :now />
    <HabitTiming :dates :now />
    <HabitRhythm :dates :now />

    <section class="rounded-3xl border border-line bg-surface p-5 shadow-card sm:p-6">
      <header class="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 class="font-semibold">Entries</h2>
          <p class="text-sm text-muted">{{ entries(summary.total) }} in all</p>
        </div>
        <LogPastEntry :habit />
      </header>
      <ActivityList :habit />
    </section>

    <HabitFormDialog v-model:open="editing" :habit />
    <ConfirmDialog
      v-model:open="deleting"
      :title="`Delete ${habit.title}?`"
      :message="deleteMessage"
      confirm-label="Delete habit"
      :busy="deleteBusy"
      @confirm="remove"
    />
  </div>
</template>
