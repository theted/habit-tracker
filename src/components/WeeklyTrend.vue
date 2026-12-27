<script setup lang="ts">
import { format } from 'date-fns'
import { computed, ref } from 'vue'
import { trend, weekly } from '../lib/year'

// Is it happening more or less than it used to? Entries per week, with a four-week average that
// smooths over one odd week. The week we're in is drawn open: it isn't over.
const { dates, began, now } = defineProps<{ dates: Date[]; began: Date; now: Date }>()

const weeks = computed(() => weekly(dates, began, now))
const max = computed(() => Math.max(1, ...weeks.value.map((week) => week.count)))

const figure = (value: number) => String(Math.round(value * 10) / 10)
const insight = computed(() => {
  const change = trend(weeks.value)
  if (!change) return 'Comparing takes eight whole weeks. This habit is still new'
  const { recent, before } = change
  const versus = `${figure(recent)} a week over the last four, ${figure(before)} the four before`
  // Within a tenth, or half an entry a week, is the same
  if (Math.abs(recent - before) < Math.max(0.5, before / 10)) return `Holding steady: ${versus}`
  return `${recent > before ? 'Up' : 'Down'}: ${versus}`
})

// The average line, across the middle of each column that has one, in a 0–100 box
const line = computed(() =>
  weeks.value
    .map((week, i) =>
      week.average === undefined
        ? undefined
        : `${((i + 0.5) / weeks.value.length) * 100},${100 - (week.average / max.value) * 100}`
    )
    .filter(Boolean)
    .join(' ')
)

// A month's name under the first week that starts in it
const labels = computed(() =>
  weeks.value.map((week, i) =>
    i > 0 && week.start.getMonth() !== weeks.value[i - 1]!.start.getMonth()
      ? format(week.start, 'MMM')
      : ''
  )
)

const active = ref<number>()
const caption = computed(() => {
  const week = active.value === undefined ? undefined : weeks.value[active.value]
  if (!week) return 'Hover over or tap a week'
  const count = week.count === 1 ? '1 entry' : `${week.count} entries`
  const average = week.average === undefined ? '' : `, four-week average ${figure(week.average)}`
  return `Week of ${format(week.start, 'd MMM')}: ${count}${week.current ? ' so far' : average}`
})
</script>

<template>
  <section class="rounded-3xl border border-line bg-surface p-5 shadow-card sm:p-6">
    <header class="mb-5">
      <h2 class="font-semibold">Week by week</h2>
      <p class="text-sm text-muted" data-insight>{{ insight }}</p>
    </header>

    <figure class="grid gap-2">
      <div class="flex gap-2" aria-hidden="true">
        <span class="-mt-1.5 w-6 text-right text-[11px] text-muted tabular-nums">{{ max }}</span>
        <div class="relative h-40 flex-1 border-t border-line" @mouseleave="active = undefined">
          <div class="flex h-full items-end gap-0.5">
            <span
              v-for="(week, i) in weeks"
              :key="week.start.getTime()"
              class="flex h-full max-w-9 flex-1 items-end"
              data-week
              @mouseenter="active = i"
              @click="active = i"
            >
              <span
                class="w-full rounded-t-[4px] transition-[height] duration-500 ease-spring"
                :class="[
                  week.current ? 'border-2 border-b-0 border-habit' : 'bg-habit',
                  active === i ? 'opacity-100' : 'opacity-55'
                ]"
                :style="{ height: week.count ? `${(week.count / max) * 100}%` : '2px' }"
              />
            </span>
          </div>
          <!-- The same width as the columns: with few weeks they stop growing, and so must this -->
          <svg
            class="pointer-events-none absolute inset-y-0 left-0 h-full overflow-visible"
            :style="{ width: `min(100%, ${weeks.length * 2.25 + (weeks.length - 1) * 0.125}rem)` }"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
          >
            <polyline
              :points="line"
              class="fill-none stroke-fg"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              vector-effect="non-scaling-stroke"
            />
          </svg>
        </div>
      </div>
      <div class="flex gap-0.5 pl-8 text-[11px] text-muted" aria-hidden="true">
        <span v-for="(label, i) in labels" :key="i" class="w-0 max-w-9 flex-1 whitespace-nowrap">
          {{ label }}
        </span>
      </div>
      <figcaption class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span aria-live="polite">{{ caption }}</span>
        <span class="flex items-center gap-3" aria-hidden="true">
          <span class="flex items-center gap-1.5">
            <span class="h-0.5 w-4 rounded-full bg-fg" /> Four-week average
          </span>
          <span class="flex items-center gap-1.5">
            <span class="size-2.5 rounded-t-[3px] border-2 border-b-0 border-habit" /> This week
          </span>
        </span>
      </figcaption>
      <!-- A table ignores a 1px width, so the wrapper is what hides it -->
      <div class="sr-only">
        <table>
          <caption>
            Entries per week
          </caption>
          <thead>
            <tr>
              <th scope="col">Week of</th>
              <th scope="col">Entries</th>
              <th scope="col">Four-week average</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="week in weeks" :key="week.start.getTime()">
              <th scope="row">{{ format(week.start, 'd MMMM yyyy') }}</th>
              <td>{{ week.count }}{{ week.current ? ' so far' : '' }}</td>
              <td>{{ week.average === undefined ? '' : figure(week.average) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </figure>
  </section>
</template>
