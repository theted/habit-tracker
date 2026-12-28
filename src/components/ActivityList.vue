<script setup lang="ts">
import { X } from '@lucide/vue'
import { format, isSameDay, isSameYear, subDays } from 'date-fns'
import { computed, ref } from 'vue'
import { useMinuteClock } from '../composables/useMinuteClock'
import { useTracking } from '../composables/useTracking'
import { dayKey } from '../lib/stats'
import { entries } from '../lib/words'
import type { Habit, Track } from '../types'
import AppButton from './ui/AppButton.vue'

// The most recent entries, newest first, grouped by day
const { habit } = defineProps<{ habit: Habit }>()
const { untrack } = useTracking()

const PAGE = 25
const limit = ref(PAGE)

// Ticks, so "Today" moves on at midnight on a page left open
const now = useMinuteClock()

const dayLabel = (date: Date) =>
  isSameDay(date, now.value)
    ? 'Today'
    : isSameDay(date, subDays(now.value, 1))
      ? 'Yesterday'
      : format(date, isSameYear(date, now.value) ? 'EEEE d MMMM' : 'EEEE d MMMM yyyy')

const groups = computed(() => {
  const result: { key: string; label: string; entries: (Track & { time: string })[] }[] = []
  for (const track of habit.tracks.slice(-limit.value).reverse()) {
    const date = new Date(track.date)
    const key = dayKey(date)
    let group = result.at(-1)
    if (group?.key !== key) result.push((group = { key, label: dayLabel(date), entries: [] }))
    group.entries.push({ ...track, time: format(date, 'HH:mm') })
  }
  return result
})
</script>

<template>
  <div>
    <p v-if="!habit.tracks.length" class="py-6 text-center text-sm text-muted">
      No entries yet. Press + whenever you do it.
    </p>
    <TransitionGroup v-else name="list" tag="div" class="grid divide-y divide-line">
      <!-- A day a row: its name, then its times -->
      <section
        v-for="group in groups"
        :key="group.key"
        class="flex items-start justify-between gap-4 py-2 sm:grid sm:grid-cols-[14rem_1fr]"
      >
        <h3 class="py-1 text-sm font-medium">
          {{ group.label }}
          <span v-if="group.entries.length > 1" class="block text-xs font-normal text-muted">
            {{ entries(group.entries.length) }}
          </span>
        </h3>
        <TransitionGroup
          name="list"
          tag="ul"
          class="flex flex-wrap justify-end gap-1 sm:justify-start"
        >
          <li
            v-for="entry in group.entries"
            :key="entry.id"
            class="flex items-center rounded-lg bg-habit/12 pl-2.5"
          >
            <span class="text-sm tabular-nums">{{ entry.time }}</span>
            <button
              type="button"
              class="grid size-7 place-items-center rounded-lg text-muted transition hover:text-rose-600 disabled:invisible"
              :aria-label="`Remove the entry at ${entry.time}, ${group.label}`"
              :disabled="entry.id < 0"
              @click="untrack(habit, entry.id)"
            >
              <X class="size-4" aria-hidden="true" />
            </button>
          </li>
        </TransitionGroup>
      </section>
    </TransitionGroup>
    <div v-if="habit.tracks.length > limit" class="mt-4 flex justify-center">
      <AppButton size="sm" @click="limit += PAGE">Show older entries</AppButton>
    </div>
  </div>
</template>
