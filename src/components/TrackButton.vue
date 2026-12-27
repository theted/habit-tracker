<script setup lang="ts">
import { Plus } from '@lucide/vue'
import { usePreferredReducedMotion } from '@vueuse/core'
import { ref } from 'vue'
import { inkClass } from '../lib/colors'

const {
  label,
  color,
  size = 'md'
} = defineProps<{
  label: string
  color: string
  size?: 'md' | 'lg'
}>()
const emit = defineEmits<{ track: [] }>()

const motion = usePreferredReducedMotion()

// Each press throws off its own "+1" and ring, so rapid taps each get one
const presses = ref<number[]>([])
let next = 0

const onClick = () => {
  emit('track')
  // A short tick under the finger, where the device has one
  navigator.vibrate?.(12)
  if (motion.value !== 'reduce') presses.value.push(next++)
}

const done = (press: number) => (presses.value = presses.value.filter((other) => other !== press))
</script>

<template>
  <span class="relative inline-grid shrink-0 place-items-center">
    <span
      v-for="press in presses"
      :key="press"
      class="pointer-events-none absolute inset-0"
      aria-hidden="true"
    >
      <span class="tap-ring absolute inset-0 rounded-2xl border-2 border-habit" />
      <span
        class="tap-float absolute inset-x-0 -top-2 text-center text-lg font-extrabold text-fg"
        @animationend="done(press)"
      >
        +1
      </span>
    </span>
    <!-- A key with some travel: it sits on its own edge and goes down onto it -->
    <button
      type="button"
      :aria-label="label"
      class="tap-key grid touch-manipulation place-items-center rounded-2xl bg-habit select-none"
      :class="[inkClass(color), size === 'lg' ? 'size-16' : 'size-14']"
      @click="onClick"
    >
      <Plus :class="size === 'lg' ? 'size-8' : 'size-7'" :stroke-width="3" aria-hidden="true" />
    </button>
  </span>
</template>
