<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { endOfWeek, format, max, startOfDay, subYears } from 'date-fns'
import { computed, ref, useTemplateRef } from 'vue'
import type { DayCounts } from '../lib/stats'
import {
  currentStretch,
  daysOff,
  threadOf,
  threadRows,
  type Mark,
  type Stretch,
  type Unit
} from '../lib/thread'
import { count, WEEKDAYS } from '../lib/words'
import StitchIcon from './StitchIcon.vue'

// Days off: the habit as a thread, whole over days in a row, stitched over a single day off, and cut
// where there were two or more. With what usually happens after a day off, over the past year.
const { days, began, now, unit } = defineProps<{
  days: DayCounts
  began: Date
  now: Date
  unit: Unit
}>()

const from = computed(() => max([began, subYears(startOfDay(now), 1)]))
const thread = computed(() => threadOf(days, from.value, now, unit))
const summary = computed(() => daysOff(thread.value))
const current = computed(() => currentStretch(days, began, now, unit))

const units = (n: number) => count(n, unit)
// '5 August', with the year when it isn't this one
const day = (date: Date) =>
  format(date, date.getFullYear() === now.getFullYear() ? 'd MMMM' : 'd MMMM yyyy')
const period = computed(() => (from.value > began ? 'in the past year' : `since ${day(began)}`))

// Under this many times off, "usually" would be saying too much
const FEW = 4

const insight = computed(() => {
  const { total, off, breaks, single } = summary.value
  if (total < 7 && unit === 'day') return 'A few more days, and this starts to say something'
  if (total < 4) return 'A few more weeks, and this starts to say something'
  if (!off) return `Not one ${unit} off ${period.value}`
  const back = unit === 'day' ? 'back the next day' : 'back the week after'
  if (breaks < FEW) {
    // Not when the last one is yesterday's: whether that's a single one remains to be seen
    const each = off > 1 && off === single ? `, ${back} each time` : ''
    return `${units(off)} off out of ${total} ${period.value}${each}`
  }
  const times = `${single} of ${breaks} times ${period.value}`
  return single * 2 >= breaks
    ? `After a ${unit} off you're usually ${back}: ${times}`
    : `Time off tends to last: ${back} ${times}`
})

const outOf = ({ done, span }: Stretch) =>
  done === span ? units(done) : `${done} of ${units(span)}`
// A week may start before the habit did
const startOf = ({ start }: Stretch) => max([start, began])

const facts = computed(() => {
  const { total, off, longest, weekday } = summary.value
  const going = current.value
  // A stretch that's still going and the longest there was are one and the same
  const record = !longest || (going && +going.end === +longest.end)
  const list = [
    going
      ? {
          term: 'This stretch',
          value: outOf(going),
          detail: `Since ${day(startOf(going))}${record && off ? ', the longest yet' : ''}`
        }
      : { term: 'This stretch', value: 'Not begun', detail: 'The next entry starts it' }
  ]
  if (longest && !record) {
    const end = unit === 'week' ? endOfWeek(longest.end, { weekStartsOn: 1 }) : longest.end
    list.push({
      term: 'Longest stretch',
      value: outOf(longest),
      detail: `${day(startOf(longest))} to ${day(end)}`
    })
  }
  if (off)
    list.push({ term: 'Off in all', value: units(off), detail: `Of ${total} ${period.value}` })
  if (weekday) {
    list.push({
      term: 'Most often off',
      value: `${WEEKDAYS[(weekday.day + 6) % 7]}s`,
      detail: `${weekday.off} of ${weekday.of}, well above other days`
    })
  }
  return list
})

// The drawing: rows of whole weeks, as long as fit, or of half a year and a year of weeks
const box = useTemplateRef<HTMLDivElement>('box')
const { width: measured } = useElementSize(box)
// Before it's measured (and in tests), draw at a typical width
const width = computed(() => measured.value || 640)
const wide = computed(() => width.value >= 560)

const HEIGHT = 42
const LINE = 27
const PAD = 7
const rows = computed(() => {
  // A new habit gets the shorter rows on a wide screen too, or most of its row would be empty
  const half = unit === 'day' ? 28 : 26
  const long = wide.value && thread.value.marks.length > half
  const length = long ? half * 2 : half
  const most = unit === 'day' ? (long ? 3 : 6) : long ? 1 : 2
  // Weeks of days stand a little apart
  const apart = unit === 'day' ? (wide.value ? 5 : 3) : 0
  const step =
    (width.value - 2 * PAD - apart * (length / 7 - 1) * (unit === 'day' ? 1 : 0)) / length
  const x = (i: number) => PAD + (i + 0.5) * step + (unit === 'day' ? Math.floor(i / 7) * apart : 0)

  const all = threadRows(thread.value, length, most)
  const flat = all.flat()
  return all.map((marks, row) => {
    const at = (i: number): Mark['state'] => flat[row * length + i]?.state ?? 'none'
    const whole: string[] = []
    const stitches: string[] = []
    const dots: number[] = []
    let open: number | undefined

    marks.forEach(({ state }, i) => {
      if (state === 'done') {
        // On from the day before, or its own dot; to the edge when it goes on in the next row
        const start = at(i - 1) === 'done' ? (i ? x(i - 1) : 0) : x(i)
        whole.push(
          `M${start} ${LINE}H${i === length - 1 && at(i + 1) === 'done' ? width.value : x(i)}`
        )
      }
      if (state === 'mended') {
        const [left, right] = [i ? x(i - 1) : 0, i < length - 1 ? x(i + 1) : width.value]
        stitches.push(
          `M${left} ${LINE + 4}Q${(left + right) / 2} ${LINE + 15} ${right} ${LINE + 4}`
        )
      }
      // Yesterday off, today open: the loose end runs through there
      const loose = current.value && at(i + 1) === 'open'
      if (state === 'off' && !loose) dots.push(x(i))
      if (state === 'open') open = x(i)
    })
    // The mended day itself is in the row before or after when the stitch runs over the edge
    if (at(-1) === 'mended' && marks[0]!.state === 'done') stitches.push(`M0 ${LINE + 4}H${x(0)}`)
    if (at(length) === 'mended' && marks.at(-1)!.state === 'done') {
      stitches.push(`M${x(length - 1)} ${LINE + 4}H${width.value}`)
    }
    return { marks, x, step, whole, stitches, dots, open }
  })
})

const thickness = computed(() => Math.min(9, (rows.value[0]?.step ?? 12) * 0.62))

// The loose end, held out to today while it's open: from the last entry, at most one day back
const looseEnd = computed(() => {
  const row = rows.value.at(-1)
  if (!row || row.open === undefined || !current.value) return undefined
  const today = row.marks.findIndex((mark) => mark.state === 'open')
  const last = [today - 1, today - 2].find((i) => row.marks[i]?.state === 'done')
  return `M${last === undefined ? 0 : row.x(last)} ${LINE}H${row.x(today) - 5}`
})

const pointed = ref<{ row: number; index: number }>()
const point = (event: PointerEvent, row: number) => {
  const { marks, x } = rows.value[row]!
  let index = 0
  marks.forEach((_, i) => {
    if (Math.abs(x(i) - event.offsetX) < Math.abs(x(index) - event.offsetX)) index = i
  })
  pointed.value = marks[index]!.state === 'none' ? undefined : { row, index }
}
const mark = computed(() => {
  const { row, index } = pointed.value ?? {}
  return row === undefined ? undefined : rows.value[row]?.marks[index!]
})
const caption = computed(() => {
  if (!mark.value) return `Hover over or tap a ${unit}`
  const { date, state } = mark.value
  const name = unit === 'day' ? format(date, 'EEEE d MMMM') : `Week of ${format(date, 'd MMMM')}`
  const told = {
    done: 'done',
    mended: `a ${unit} off, and back`,
    off: `a ${unit} off`,
    open: unit === 'day' ? 'still open' : 'still going',
    none: ''
  }
  return `${name}: ${told[state]}`
})

const label = computed(() => {
  const shown = rows.value.flatMap((row) => row.marks)
  const tally = (state: Mark['state']) => shown.filter((other) => other.state === state).length
  const longer = rows.value.length ? tally('off') : 0
  return (
    `The last ${units(shown.filter((other) => other.state !== 'none').length)}: ` +
    `${units(tally('done'))} with an entry, ${units(tally('mended'))} off with an entry on both sides, ` +
    `${units(longer)} in longer times off`
  )
})
</script>

<template>
  <section class="rounded-3xl border border-line bg-surface p-5 shadow-card sm:p-6">
    <header class="mb-4">
      <h2 class="font-semibold">{{ unit === 'day' ? 'Days off' : 'Weeks off' }}</h2>
      <p class="text-sm text-muted" data-insight>{{ insight }}</p>
    </header>

    <figure class="grid gap-3">
      <div
        ref="box"
        class="grid"
        role="img"
        :aria-label="label"
        @pointerleave="pointed = undefined"
      >
        <svg
          v-for="(row, r) in rows"
          :key="row.marks[0]!.date.getTime()"
          :width
          :height="HEIGHT"
          class="thread-row block w-full touch-pan-y"
          :style="{ '--i': r }"
          @pointermove="point($event, r)"
          @pointerdown="point($event, r)"
        >
          <text :x="PAD" y="11" class="fill-muted text-[11px]">
            {{ format(row.marks[0]!.date, 'd MMM') }}
          </text>
          <circle
            v-for="cx in row.dots"
            :key="cx"
            :cx
            :cy="LINE"
            r="1.75"
            class="fill-muted/60"
            data-off
          />
          <g class="fill-none stroke-habit" stroke-linecap="round">
            <path
              v-for="d in row.stitches"
              :key="d"
              :d
              stroke-width="2.25"
              stroke-dasharray="3.5 4"
              data-stitch
            />
            <path :d="row.whole.join('')" :stroke-width="thickness" data-whole />
            <template v-if="row.open !== undefined">
              <path v-if="looseEnd" :d="looseEnd" stroke-width="2.25" stroke-dasharray="3.5 4" />
              <circle :cx="row.open" :cy="LINE" r="4.5" stroke-width="2.25" data-open />
            </template>
          </g>
          <circle
            v-if="pointed?.row === r"
            :cx="row.x(pointed.index)"
            :cy="LINE"
            r="8"
            class="fill-none stroke-fg"
            stroke-width="2"
          />
        </svg>
      </div>
      <figcaption class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span aria-live="polite">{{ caption }}</span>
        <span class="flex flex-wrap items-center gap-x-4 gap-y-1" aria-hidden="true">
          <span class="flex items-center gap-1.5">
            <StitchIcon class="h-3.5 w-5" /> One {{ unit }} off is mended
          </span>
          <span class="flex items-center gap-1.5">
            <span class="flex gap-1">
              <span class="size-1 rounded-full bg-muted/60" />
              <span class="size-1 rounded-full bg-muted/60" />
            </span>
            Two in a row start a new stretch
          </span>
        </span>
      </figcaption>
    </figure>

    <!-- On a phone each fact is a line, with its value at the end -->
    <dl class="mt-6 grid gap-2 sm:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] sm:gap-3">
      <div
        v-for="fact in facts"
        :key="fact.term"
        class="grid grid-cols-[1fr_auto] items-center gap-x-3 rounded-2xl bg-surface-2 px-4 py-3 sm:block"
      >
        <dt class="text-xs font-medium text-muted">{{ fact.term }}</dt>
        <dd
          class="row-span-2 text-lg font-semibold tracking-tight whitespace-nowrap sm:mt-1 sm:text-xl"
        >
          {{ fact.value }}
        </dd>
        <dd class="text-xs text-muted">{{ fact.detail }}</dd>
      </div>
    </dl>
  </section>
</template>
