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

const { habit } = defineProps<{ habit: Habit }>()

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
    class="relative grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-4 rounded-3xl border-2 p-4 transition-colors duration-500 sm:p-5"
    :class="summary.today ? 'card-done border-habit bg-habit/12' : 'border-line bg-surface'"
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
      <TrackButton
        class="z-10"
        :color="habit.color"
        :label="`Log ${habit.title}`"
        @track="track(habit)"
      />
    </div>

    <div class="flex min-h-11 items-center justify-between gap-3">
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
      :values="fortnight"
      :label="`Entries over the last 14 days: ${fortnight.join(', ')}`"
    />
  </article>
</template>
