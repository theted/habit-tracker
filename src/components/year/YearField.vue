<script setup lang="ts">
import { format, getDaysInMonth } from 'date-fns'
import { computed, ref } from 'vue'
import { dayKey, type DayCounts } from '../../lib/stats'

// The whole year on one screen: a row per month, a dot per day, bigger for more entries. Days
// that are still to come are left blank.
const { days, year, now } = defineProps<{ days: DayCounts; year: number; now: Date }>()

const busiest = computed(() => {
  let most = 1
  for (const [key, count] of days) if (key.startsWith(`${year}-`)) most = Math.max(most, count)
  return most
})

const months = computed(() =>
  Array.from({ length: 12 }, (_, month) => {
    const cells = Array.from({ length: getDaysInMonth(new Date(year, month)) }, (_, i) => {
      const date = new Date(year, month, i + 1)
      return { date, count: days.get(dayKey(date)) ?? 0, future: date > now }
    })
    return {
      name: format(new Date(year, month), 'MMM'),
      long: format(new Date(year, month), 'MMMM'),
      cells,
      total: cells.reduce((sum, cell) => sum + cell.count, 0)
    }
  })
)

// The smallest is still a dot you can see; the busiest day fills its square
const size = (count: number) => `${20 + 80 * (count / busiest.value)}%`

const hovered = ref<{ date: Date; count: number }>()
const caption = computed(() => {
  const cell = hovered.value
  if (!cell) return 'A dot for every day, bigger for more entries. Tap one to read it'
  const entries = cell.count === 1 ? '1 entry' : `${cell.count} entries`
  return `${format(cell.date, 'EEEE d MMMM')}: ${entries}`
})
</script>

<template>
  <figure class="grid gap-3">
    <div class="grid gap-y-0.5" aria-hidden="true" @mouseleave="hovered = undefined">
      <div
        v-for="month in months"
        :key="month.name"
        class="grid grid-cols-[2rem_repeat(31,minmax(0,1fr))] items-center"
      >
        <span class="text-[11px] text-muted">{{ month.name }}</span>
        <span
          v-for="cell in month.cells"
          :key="cell.date.getDate()"
          class="grid aspect-square place-items-center"
          data-day
          @mouseenter="hovered = cell"
          @click="hovered = cell"
        >
          <span
            v-if="cell.count"
            class="aspect-square rounded-full bg-fg"
            :style="{ width: size(cell.count) }"
          />
          <span v-else-if="!cell.future" class="size-[2px] rounded-full bg-muted/50" />
        </span>
      </div>
    </div>
    <figcaption class="text-xs text-muted" aria-live="polite">{{ caption }}</figcaption>
    <!-- A table ignores a 1px width, so the wrapper is what hides it -->
    <div class="sr-only">
      <table>
        <caption>
          Entries per month in
          {{
            year
          }}
        </caption>
        <tbody>
          <tr v-for="month in months" :key="month.name">
            <th scope="row">{{ month.long }}</th>
            <td>{{ month.total }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </figure>
</template>
