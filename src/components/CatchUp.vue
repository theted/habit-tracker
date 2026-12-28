<script setup lang="ts">
import { useLocalStorage } from '@vueuse/core'
import { format, subDays } from 'date-fns'
import { computed, nextTick, ref, useTemplateRef } from 'vue'
import { useTracking } from '../composables/useTracking'
import { habitStyle } from '../lib/colors'
import { dayKey } from '../lib/stats'
import { maybeForgotten, type Forgotten } from '../lib/thread'
import type { Habit } from '../types'
import AppButton from './ui/AppButton.vue'

// The morning after: habits that usually have an entry on that weekday and didn't get one. One tap
// adds it, at the usual time; one tap says it was a day off, and that's the end of it.
const { habits, now, userId } = defineProps<{ habits: Habit[]; now: Date; userId: number }>()
const emit = defineEmits<{ done: [] }>()

const { track } = useTracking()

// More than this is a list to work through rather than a question
const MOST = 6

const yesterday = computed(() => subDays(now, 1))
// Answered for this day, by this account, in this browser
const answered = useLocalStorage('habits-day-off', '')
const answer = computed(() => `${userId}:${dayKey(yesterday.value)}`)

const forgotten = computed(() =>
  answered.value === answer.value ? [] : maybeForgotten(habits, now)
)
const shown = computed(() => forgotten.value.slice(0, MOST))
// One or two fit beside the question
const beside = computed(() => shown.value.length < 3)
const more = computed(() => forgotten.value.length - shown.value.length)

const list = useTemplateRef<HTMLElement>('list')
// The button that was pressed goes away; whoever got there by keyboard shouldn't fall off the page
const keepFocus = async () => {
  await nextTick()
  const next = list.value?.querySelector<HTMLElement>('button')
  if (next) next.focus()
  else emit('done')
}

const adding = ref(false)
const add = async ({ habit, at }: Forgotten) => {
  if (adding.value) return
  adding.value = true
  await track(habit, at)
  adding.value = false
  await keepFocus()
}

const dayOff = () => {
  answered.value = answer.value
  keepFocus()
}
</script>

<template>
  <section
    v-if="shown.length"
    ref="list"
    class="grid grid-cols-[minmax(0,1fr)] items-center gap-3 rounded-3xl border-2 border-dashed border-muted/40 p-4 sm:p-5"
    :class="beside && 'sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-8'"
    aria-labelledby="catch-up"
  >
    <div>
      <h2 id="catch-up" class="font-semibold">Forgot to tap on {{ format(yesterday, 'EEEE') }}?</h2>
      <p class="mt-0.5 text-sm text-muted">Tap what you did, and it's added at its usual time.</p>
    </div>
    <div class="flex flex-wrap items-center gap-2" :class="beside && 'sm:justify-end'">
      <button
        v-for="entry in shown"
        :key="entry.habit.id"
        type="button"
        class="flex h-11 max-w-full items-center gap-2 rounded-xl border border-line bg-surface px-3.5 text-sm font-medium shadow-card transition hover:border-habit hover:bg-habit/12"
        :style="habitStyle(entry.habit.color)"
        :aria-label="`Add ${entry.habit.title} on ${format(entry.at, 'EEEE')} at ${format(entry.at, 'HH:mm')}`"
        data-forgotten
        @click="add(entry)"
      >
        <span aria-hidden="true">{{ entry.habit.emoji }}</span>
        <span class="truncate">{{ entry.habit.title }}</span>
        <span class="text-muted tabular-nums">{{ format(entry.at, 'HH:mm') }}</span>
      </button>
      <span v-if="more" class="px-1 text-sm text-muted">and {{ more }} more</span>
      <AppButton variant="ghost" data-day-off @click="dayOff">No, a day off</AppButton>
    </div>
  </section>
</template>
