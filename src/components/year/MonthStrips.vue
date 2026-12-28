<script setup lang="ts">
import { format } from 'date-fns'
import { habitStyle } from '../../lib/colors'
import type { HabitYear } from '../../lib/year'

// Each habit's year, month by month. Every row has its own scale (twelve glasses of water and two
// runs would otherwise leave the runs invisible), so each names its biggest month.
const { habits, year } = defineProps<{ habits: HabitYear[]; year: number }>()

const MONTHS = Array.from({ length: 12 }, (_, month) => ({
  initial: format(new Date(2026, month), 'MMMMM'),
  name: format(new Date(2026, month), 'MMMM')
}))

const most = (months: HabitYear['months']) => Math.max(1, ...months.map((count) => count ?? 0))

const summary = ({ months, total, activeDays, bestStreak }: HabitYear) => {
  const top = most(months)
  const streak = bestStreak > 1 ? `, ${bestStreak} days in a row at best` : ''
  const peak = MONTHS[months.indexOf(top)]?.name
  return `${total === 1 ? 'Once' : `${total.toLocaleString('en-GB')} times`} on ${activeDays} ${activeDays === 1 ? 'day' : 'days'}${streak}. Most in ${peak}: ${top}`
}
</script>

<template>
  <ul class="grid gap-x-10 gap-y-7 md:grid-cols-2">
    <li
      v-for="row in habits"
      :key="row.habit.id"
      class="min-w-0"
      :style="habitStyle(row.habit.color)"
      data-habit
    >
      <h3 class="flex items-center gap-2 font-semibold">
        <span aria-hidden="true">{{ row.habit.emoji }}</span>
        <RouterLink
          :to="{ name: 'habit', params: { id: row.habit.id } }"
          class="truncate underline-offset-4 hover:underline"
        >
          {{ row.habit.title }}
        </RouterLink>
      </h3>
      <p class="text-sm text-muted">{{ summary(row) }}</p>
      <div class="mt-2 flex h-14 items-end gap-0.5" aria-hidden="true">
        <span
          v-for="(count, month) in row.months"
          :key="month"
          class="flex h-full flex-1 items-end justify-center"
          :title="count === null ? undefined : `${MONTHS[month]!.name}: ${count}`"
        >
          <span
            v-if="count !== null"
            class="w-full rounded-t-[4px] bg-habit"
            :style="{ height: count ? `${Math.max(6, (count / most(row.months)) * 100)}%` : '2px' }"
          />
          <!-- Before the habit began, or still to come: not the same as none -->
          <span v-else class="mb-0.5 size-1 rounded-full bg-line" />
        </span>
      </div>
      <div class="mt-1 flex gap-0.5 text-[11px] text-muted" aria-hidden="true">
        <span v-for="month in MONTHS" :key="month.name" class="flex-1 text-center">
          {{ month.initial }}
        </span>
      </div>
      <!-- A table ignores a 1px width, so the wrapper is what hides it -->
      <div class="sr-only">
        <table>
          <caption>
            {{
              row.habit.title
            }}
            by month in
            {{
              year
            }}
          </caption>
          <tbody>
            <tr v-for="(count, month) in row.months" :key="month">
              <th scope="row">{{ MONTHS[month]!.name }}</th>
              <td>{{ count ?? 'not tracked' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </li>
  </ul>
</template>
