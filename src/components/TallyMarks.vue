<script setup lang="ts">
import { computed, ref, watch } from 'vue'

// Today's count the way it's kept by hand: four strokes, then one across them. The stroke a tap
// adds draws itself in. Decorative: the number is always written next to it.
const { count } = defineProps<{ count: number }>()

// Past this the marks stop and the number carries on
const MOST = 25

const drawn = ref<number>()
watch(
  () => count,
  (next, before) => (drawn.value = next > before ? next : undefined)
)

const groups = computed(() => {
  const shown = Math.min(count, MOST)
  return Array.from({ length: Math.ceil(shown / 5) }, (_, group) =>
    Array.from({ length: Math.min(5, shown - group * 5) }, (_, i) => ({
      nth: group * 5 + i + 1,
      path: i === 4 ? 'M1 18 L31 6' : `M${5 + i * 7.3} 3 l-1.2 18`
    }))
  )
})
</script>

<template>
  <span class="flex flex-wrap items-center gap-x-2.5 gap-y-1" aria-hidden="true" data-tally>
    <svg
      v-for="(group, i) in groups"
      :key="i"
      viewBox="0 0 32 24"
      class="h-8 w-10 fill-none stroke-current"
      stroke-width="2.75"
      stroke-linecap="round"
    >
      <path
        v-for="stroke in group"
        :key="stroke.nth"
        :d="stroke.path"
        pathLength="1"
        :class="stroke.nth === drawn && 'tally-draw'"
        data-stroke
      />
    </svg>
    <span v-if="count > MOST" class="text-sm font-semibold">and more</span>
  </span>
</template>
