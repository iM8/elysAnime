<script setup>
import { computed } from 'vue'

const props = defineProps({
  name: {
    type: String,
    default: 'spinner',
  },
  size: {
    type: [Number, String],
    default: 16,
  },
  title: {
    type: String,
    default: '',
  },
})

const normalizedName = computed(() => String(props.name || '').trim().toLowerCase())
const resolvedSize = computed(() => {
  const value = Number(props.size)
  if (!Number.isFinite(value) || value <= 0) return 16
  return Math.floor(value)
})
</script>

<template>
  <svg
    v-if="normalizedName === 'spinner'"
    :width="resolvedSize"
    :height="resolvedSize"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    role="img"
    :aria-label="title || 'loading'"
  >
    <title v-if="title">{{ title }}</title>
    <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2" opacity="0.28" />
    <path
      d="M12 3C13.95 3 15.85 3.61 17.45 4.74C19.05 5.86 20.26 7.44 20.9 9.26"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
    >
      <animateTransform
        attributeName="transform"
        type="rotate"
        from="0 12 12"
        to="360 12 12"
        dur="0.8s"
        repeatCount="indefinite"
      />
    </path>
  </svg>

  <svg
    v-else-if="normalizedName === 'pulse-dots'"
    :width="resolvedSize"
    :height="resolvedSize"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    role="img"
    :aria-label="title || 'loading'"
  >
    <title v-if="title">{{ title }}</title>
    <circle cx="5" cy="12" r="2.1" fill="currentColor">
      <animate attributeName="opacity" values="0.3;1;0.3" dur="1s" repeatCount="indefinite" begin="0s" />
    </circle>
    <circle cx="12" cy="12" r="2.1" fill="currentColor">
      <animate attributeName="opacity" values="0.3;1;0.3" dur="1s" repeatCount="indefinite" begin="0.18s" />
    </circle>
    <circle cx="19" cy="12" r="2.1" fill="currentColor">
      <animate attributeName="opacity" values="0.3;1;0.3" dur="1s" repeatCount="indefinite" begin="0.36s" />
    </circle>
  </svg>

  <svg
    v-else-if="normalizedName === 'drag-handle'"
    :width="resolvedSize"
    :height="resolvedSize"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    role="img"
    :aria-label="title || 'drag handle'"
  >
    <title v-if="title">{{ title }}</title>
    <line x1="4" y1="7" x2="20" y2="7" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
    <line x1="4" y1="12" x2="20" y2="12" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
    <line x1="4" y1="17" x2="20" y2="17" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
  </svg>

  <svg
    v-else
    :width="resolvedSize"
    :height="resolvedSize"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    role="img"
    :aria-label="title || 'icon'"
  >
    <title v-if="title">{{ title }}</title>
    <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2" />
  </svg>
</template>
