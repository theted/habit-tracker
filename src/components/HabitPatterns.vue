<script setup lang="ts">
import { format } from 'date-fns'
import { computed, ref } from 'vue'
import { byHour, byMonth, byWeekday, lastDays, peak, type DayCounts } from '../lib/stats'
import { entries, hh, MONTHS, WEEKDAYS } from '../lib/words'
import BarChart from './BarChart.vue'
import SegmentedControl from './ui/SegmentedControl.vue'

// Entries over the last month, or added up by hour, weekday or month of the year
const { dates, days, now } = defineProps<{ dates: Date[]; days: DayCounts; now: Date }>()

type Mode = 'days' | 'hour' | 'weekday' | 'month'
const mode = ref<Mode>('days')
const modes: { value: Mode; label: string }[] = [
  { value: 'days', label: '30 days' },
  { value: 'hour', label: 'Hour' },
  { value: 'weekday', label: 'Weekday' },
  { value: 'month', label: 'Month' }
]

const chart = computed(() => {
  switch (mode.value) {
    case 'days': {
      const month = lastDays(days, 30, now)
      const values = month.map((day) => day.count)
      const active = values.filter(Boolean).length
      const most = Math.max(...values)
      const total = values.reduce((sum, value) => sum + value, 0)
      return {
        values,
        // Counted back from today, so today always has its label
        labels: month.map((day, i) =>
          i === month.length - 1
            ? 'Today'
            : (month.length - 1 - i) % 7 === 0
              ? format(day.date, 'd MMM')
              : ''
        ),
        tooltips: month.map((day) => format(day.date, 'EEE d MMM')),
        highlight: values.length - 1,
        tickEvery: 1,
        insight: active
          ? `On ${active} of the last 30 days · ${entries(total)}` +
            (most > 1 ? `, up to ${most} a day` : '')
          : 'Nothing logged in the last 30 days'
      }
    }
    case 'hour': {
      const values = byHour(dates)
      const top = peak(values)
      return {
        values,
        labels: values.map((_, hour) => hh(hour)),
        tooltips: values.map((_, hour) => `${hh(hour)}:00–${hh(hour)}:59`),
        highlight: top,
        tickEvery: 3,
        insight:
          top === undefined
            ? 'No entries yet'
            : `Most often between ${hh(top)}:00 and ${hh(top + 1)}:00`
      }
    }
    case 'weekday': {
      const values = byWeekday(dates)
      const top = peak(values)
      return {
        values,
        labels: WEEKDAYS.map((day) => day.slice(0, 3)),
        tooltips: WEEKDAYS,
        highlight: top,
        tickEvery: 1,
        insight: top === undefined ? 'No entries yet' : `Busiest on ${WEEKDAYS[top]}s`
      }
    }
    case 'month': {
      const values = byMonth(dates)
      const top = peak(values)
      return {
        values,
        labels: MONTHS.map((month) => month.slice(0, 3)),
        tooltips: MONTHS,
        highlight: top,
        tickEvery: 1,
        insight: top === undefined ? 'No entries yet' : `Busiest in ${MONTHS[top]}`
      }
    }
  }
  throw new Error(`Unknown chart mode ${mode.value satisfies never}`)
})
</script>

<template>
  <section class="rounded-3xl border border-line bg-surface p-5 shadow-card sm:p-6">
    <header class="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div>
        <h2 class="font-semibold">Patterns</h2>
        <Transition mode="out-in" name="page">
          <p :key="chart.insight" class="text-sm text-muted">{{ chart.insight }}</p>
        </Transition>
      </div>
      <SegmentedControl v-model="mode" :options="modes" label="Chart" />
    </header>
    <BarChart
      :key="mode"
      :values="chart.values"
      :labels="chart.labels"
      :tooltips="chart.tooltips"
      :highlight="chart.highlight"
      :tick-every="chart.tickEvery"
      :label="`${modes.find((m) => m.value === mode)!.label}: ${chart.insight}`"
    />
  </section>
</template>
