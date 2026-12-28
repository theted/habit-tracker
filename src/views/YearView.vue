<script setup lang="ts">
import { RotateCw } from '@lucide/vue'
import { format } from 'date-fns'
import { computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppButton from '../components/ui/AppButton.vue'
import { buttonClass } from '../components/ui/button'
import SegmentedControl from '../components/ui/SegmentedControl.vue'
import HabitPairs from '../components/year/HabitPairs.vue'
import MonthStrips from '../components/year/MonthStrips.vue'
import YearField from '../components/year/YearField.vue'
import { useHistory } from '../composables/useHistory'
import { useMinuteClock } from '../composables/useMinuteClock'
import { usePageTitle } from '../composables/usePageTitle'
import { countByDay } from '../lib/stats'
import { dayOrder, minuteOfDay } from '../lib/timing'
import { count, entries } from '../lib/words'
import { reviewDefault, reviewYear, together, yearsWithEntries } from '../lib/year'
import { listedSince, useHabitsStore } from '../stores/habits'
import { useToastStore } from '../stores/toasts'

// Under this many entries there's nothing to draw conclusions from
const FEW = 20

const store = useHabitsStore()
const toasts = useToastStore()
const route = useRoute()
const router = useRouter()
const now = useMinuteClock()

const load = () => store.load().catch((err) => toasts.error(err, "Couldn't load your habits"))
onMounted(() => {
  if (store.status === 'idle') load()
})

// Which years there are takes the whole history. This year is in the list already, so only an
// older one has to wait for it.
const history = useHistory(() => store.habits)
const waiting = computed(() => {
  if (store.status === 'idle' || store.status === 'loading') return true
  if (!history.missing.value || history.failed.value) return false
  const asked = Number(route.query.y) || year.value
  return new Date(asked, 0, 1) < listedSince(now.value)
})

const years = computed(() => yearsWithEntries(store.habits))
// ?y=2025 picks a year with entries; anything else gets the default
const year = computed({
  get: () => {
    const asked = Number(route.query.y)
    return years.value.includes(asked) ? asked : reviewDefault(store.habits, now.value)
  },
  set: (value) => router.replace({ query: { y: String(value) } })
})
usePageTitle(() => `Your ${year.value}`)
const choice = computed({
  get: () => String(year.value),
  set: (value) => (year.value = Number(value))
})

const review = computed(() => reviewYear(store.habits, year.value, now.value))
const pairs = computed(() => together(store.habits, year.value, now.value))
const days = computed(() =>
  countByDay(store.habits.flatMap((habit) => habit.tracks.map((track) => new Date(track.date))))
)

const headline = computed(() => {
  const { activeDays, span, first, complete } = review.value
  if (!first) return ''
  const since = format(first, 'd MMMM')
  if (span === 1) return `All on ${since}. A start!`
  return activeDays === span
    ? `Every single day ${complete ? `from ${since} to the end of the year` : `since ${since}`}.`
    : `On ${activeDays} of the ${count(span, 'day')} ${complete ? `from ${since} to the end of the year` : `since ${since}`}.`
})

// The year's small records, each only when there's enough for it to mean something
const records = computed(() => {
  const { busiestDay, longestStreak, busiestMonth, earliest, latest, total } = review.value
  const list: { term: string; value: string; detail: string }[] = []
  if (busiestDay && busiestDay.count > 1) {
    list.push({
      term: 'Biggest day',
      value: format(busiestDay.date, 'EEEE d MMMM'),
      detail: `${entries(busiestDay.count)} in one day`
    })
  }
  if (longestStreak) {
    list.push({
      term: 'Longest run',
      value: `${longestStreak.days} days in a row`,
      detail: `${longestStreak.habit.emoji} ${longestStreak.habit.title}`
    })
  }
  if (busiestMonth !== undefined) {
    list.push({
      term: 'Busiest month',
      value: format(new Date(year.value, busiestMonth), 'MMMM'),
      detail: 'More entries than any other'
    })
  }
  // Two ends of the day need more than a couple of entries to be worth naming
  const apart =
    earliest && latest
      ? dayOrder(minuteOfDay(latest.date)) - dayOrder(minuteOfDay(earliest.date))
      : 0
  if (total >= 3 && earliest && latest && apart >= 60) {
    for (const [term, entry] of [
      ['Earliest in the day', earliest],
      ['Latest in the day', latest]
    ] as const) {
      list.push({
        term,
        value: format(entry.date, 'HH:mm'),
        detail: `${entry.habit.emoji} ${entry.habit.title}, ${format(entry.date, 'd MMMM')}`
      })
    }
  }
  return list
})
</script>

<template>
  <div class="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <h1 class="text-2xl font-semibold tracking-tight">
        Your {{ year }}{{ !review.complete && review.total ? ' so far' : '' }}
      </h1>
      <SegmentedControl
        v-if="years.length > 1"
        v-model="choice"
        :options="
          years
            .slice(0, 4)
            .reverse()
            .map((value) => ({ value: String(value), label: String(value) }))
        "
        label="Year"
      />
    </div>

    <div v-if="waiting" class="mt-8 h-96 animate-pulse rounded-3xl bg-surface-2" aria-busy="true" />

    <div v-else-if="store.status === 'error' && !store.habits.length" class="mt-10 grid gap-4">
      <p class="text-muted">Your habits couldn't be loaded.</p>
      <AppButton class="w-fit" @click="load"> <RotateCw aria-hidden="true" /> Try again </AppButton>
    </div>

    <div v-else-if="!review.total" class="mt-10 grid gap-4" data-empty>
      <p class="max-w-md text-muted">
        Nothing to look back on yet. Tap + on a habit and this page starts filling in.
      </p>
      <RouterLink to="/" :class="[buttonClass('primary'), 'w-fit']">Go to your habits</RouterLink>
    </div>

    <template v-else>
      <div v-if="history.failed.value" class="mt-6 flex flex-wrap items-center gap-3" role="alert">
        <p class="text-sm text-muted">Older entries couldn't be loaded.</p>
        <AppButton size="sm" @click="history.load">
          <RotateCw aria-hidden="true" /> Try again
        </AppButton>
      </div>
      <section class="mt-8" aria-labelledby="taps">
        <h2 id="taps" class="leading-none">
          <span class="block text-7xl font-extrabold tracking-tighter tabular-nums sm:text-9xl">
            {{ review.total.toLocaleString('en-GB') }}
          </span>
          <span class="mt-2 block text-2xl font-semibold tracking-tight sm:text-3xl">
            {{ review.total === 1 ? 'entry' : 'entries' }} logged
          </span>
        </h2>
        <p class="mt-3 text-lg text-muted">{{ headline }}</p>
        <p v-if="review.total < FEW" class="mt-2 text-muted" data-early>
          It's early days, so there isn't much to compare yet. This page fills up as you go.
        </p>
        <YearField class="mt-8" :days :year :now />
      </section>

      <section v-if="records.length" class="mt-14" aria-label="Records">
        <dl class="divide-y divide-line border-y border-line">
          <div
            v-for="record in records"
            :key="record.term"
            class="grid gap-x-6 py-4 sm:grid-cols-[10rem_1fr]"
          >
            <dt class="text-muted">{{ record.term }}</dt>
            <dd class="min-w-0">
              <span class="block text-xl font-semibold tracking-tight">{{ record.value }}</span>
              <span class="text-sm text-muted">{{ record.detail }}</span>
            </dd>
          </div>
        </dl>
      </section>

      <section class="mt-14" aria-labelledby="by-habit">
        <h2 id="by-habit" class="mb-1 text-xl font-semibold tracking-tight">Habit by habit</h2>
        <p class="mb-6 text-sm text-muted">
          Entries per month. Each habit has its own scale; a dot is a month it wasn't tracked.
        </p>
        <MonthStrips :habits="review.habits" :year />
      </section>

      <section v-if="store.habits.length > 1" class="mt-14" aria-labelledby="together">
        <h2 id="together" class="mb-4 text-xl font-semibold tracking-tight">What goes together</h2>
        <HabitPairs :together="pairs" />
      </section>
    </template>
  </div>
</template>
