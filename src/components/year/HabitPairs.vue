<script setup lang="ts">
import { habitStyle } from '../../lib/colors'
import { MIN_DAYS, type Together } from '../../lib/year'

// Which habits turn up on the same days: how often one happens on days with the other, against
// days without it
const { together } = defineProps<{ together: Together }>()

const percent = (share: number) => `${Math.round(share * 100)}%`
</script>

<template>
  <p v-if="!together.compared" class="text-sm text-muted">
    Not enough days to say yet. It takes two habits and at least {{ MIN_DAYS }} days both with and
    without one of them.
  </p>
  <p v-else-if="!together.pairs.length" class="text-sm text-muted">
    No two habits lean on each other: each happens about as often whether or not you did the others.
  </p>
  <div v-else class="grid gap-6">
    <ul class="grid gap-6">
      <li
        v-for="pair in together.pairs"
        :key="`${pair.given.id}-${pair.other.id}`"
        class="min-w-0"
        :style="habitStyle(pair.other.color)"
        data-pair
      >
        <p class="mb-2">
          On days with {{ pair.given.emoji }} <strong>{{ pair.given.title }}</strong>, you
          {{ pair.withIt > pair.withoutIt ? 'more' : 'less' }} often log {{ pair.other.emoji }}
          <strong>{{ pair.other.title }}</strong>.
        </p>
        <div
          v-for="row in [
            { label: 'With it', share: pair.withIt, days: pair.daysWith, tone: 'bg-habit' },
            {
              label: 'Without',
              share: pair.withoutIt,
              days: pair.daysWithout,
              tone: 'bg-muted/45'
            }
          ]"
          :key="row.label"
          class="grid grid-cols-[4.5rem_1fr_2.75rem] items-center gap-3 text-sm"
          :title="`${row.days} days`"
        >
          <span class="text-muted">{{ row.label }}</span>
          <span class="h-3" aria-hidden="true">
            <span
              class="block h-full rounded-r-[4px]"
              :class="row.tone"
              :style="{ width: `max(2px, ${row.share * 100}%)` }"
            />
          </span>
          <span class="text-right font-semibold tabular-nums">{{ percent(row.share) }}</span>
        </div>
      </li>
    </ul>
    <p class="text-xs text-muted">
      The share of days with the second habit. Going together isn't the same as one causing the
      other.
    </p>
  </div>
</template>
