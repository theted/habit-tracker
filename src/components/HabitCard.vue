<script setup lang="ts">
import { Check, Flame } from '@lucide/vue'
import { subDays } from 'date-fns'
import { computed, watch } from 'vue'
import { useHabitStats } from '../composables/useHabitStats'
import { useTracking } from '../composables/useTracking'
import { habitStyle } from '../lib/colors'
import { lastDays } from '../lib/stats'
import { describeStretch } from '../lib/thread'
import { useHabitsStore } from '../stores/habits'
import type { Habit } from '../types'
import MiniBars from './MiniBars.vue'
import StitchIcon from './StitchIcon.vue'
import TallyMarks from './TallyMarks.vue'
import TrackButton from './TrackButton.vue'
import AnimatedNumber from './ui/AnimatedNumber.vue'

// Compact is a single row, for when there are many
const { habit, compact = false } = defineProps<{ habit: Habit; compact?: boolean }>()

const { summary, days, now, unit, stretch } = useHabitStats(() => habit)
const { track } = useTracking()

// "13 days in a row", or "26 of 28 days": one day off doesn't throw it away
const going = computed(() => {
  const text = describeStretch(stretch.value, unit.value)
  if (text) return { text, mended: stretch.value!.done < stretch.value!.span }
  // A few days in a row are worth a mention for a weekly habit too
  const { currentStreak } = summary.value
  return currentStreak > 1 ? { text: `${currentStreak} days in a row`, mended: false } : undefined
})

// A stretch as long as the list goes back may well go on before it
const store = useHabitsStore()
const cutOff = computed(() => {
  const oldest = habit.tracks[0]
  return (
    habit.earlier &&
    oldest &&
    stretch.value &&
    subDays(stretch.value.start, 2) <= new Date(oldest.date)
  )
})
watch(
  () => (cutOff.value ? habit : undefined),
  (unfinished) => unfinished && store.loadHistory(unfinished.id).catch(() => {}),
  { immediate: true }
)

const fortnight = computed(() => lastDays(days.value, 14, now.value).map((day) => day.count))
</script>

<template>
  <!-- Done and not yet done have to differ at a glance: the whole card takes the habit's colour -->
  <article
    class="relative grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 rounded-3xl border-2 transition-colors duration-500"
    :class="[
      summary.today ? 'card-done border-habit bg-habit/12' : 'border-line bg-surface',
      compact ? 'content-center px-4 py-3' : 'content-start p-4 sm:p-5'
    ]"
    :style="habitStyle(habit.color)"
  >
    <RouterLink
      :to="{ name: 'habit', params: { id: habit.id } }"
      class="absolute inset-0 rounded-3xl"
      :aria-label="`${habit.title}: statistics and history`"
    />
    <div class="flex items-center gap-3">
      <span class="relative shrink-0 text-3xl" aria-hidden="true">
        {{ habit.emoji }}
        <Transition name="pop">
          <span
            v-if="summary.today"
            class="absolute -right-1.5 -bottom-1 grid size-4.5 place-items-center rounded-full bg-fg text-bg"
            title="Done today"
          >
            <Check class="size-3" :stroke-width="3.5" />
          </span>
        </Transition>
      </span>
      <div class="min-w-0 flex-1">
        <h2 class="line-clamp-2 text-lg leading-tight font-semibold break-words">
          {{ habit.title }}
        </h2>
        <p class="mt-0.5 flex items-center gap-1 text-sm text-muted">
          <template v-if="going">
            <StitchIcon v-if="going.mended" class="h-3.5 w-5 shrink-0" />
            <Flame v-else class="size-3.5 shrink-0 text-orange-500" aria-hidden="true" />
            {{ going.text }}
          </template>
          <template v-else>{{ summary.total ? `${summary.total} in all` : 'Brand new' }}</template>
        </p>
      </div>
      <!-- Once is what the tick says already -->
      <p v-if="compact && summary.today" class="shrink-0" :class="summary.today === 1 && 'sr-only'">
        <AnimatedNumber class="text-2xl font-extrabold tracking-tight" :value="summary.today" />
        <span class="sr-only"> today</span>
      </p>
      <TrackButton
        class="z-10"
        :color="habit.color"
        :label="`Log ${habit.title}`"
        @track="track(habit)"
      />
    </div>

    <div v-if="!compact" class="flex min-h-11 items-center justify-between gap-3">
      <TallyMarks :count="summary.today" />
      <p class="text-sm whitespace-nowrap text-muted" :class="{ 'ml-auto': summary.today }">
        <span v-if="summary.today">
          <AnimatedNumber
            class="text-4xl font-extrabold tracking-tight text-fg"
            :value="summary.today"
          />
          today
        </span>
        <span v-else>Not yet today</span>
      </p>
    </div>

    <MiniBars
      v-if="!compact"
      :values="fortnight"
      :label="`Entries over the last 14 days: ${fortnight.join(', ')}`"
    />
  </article>
</template>
