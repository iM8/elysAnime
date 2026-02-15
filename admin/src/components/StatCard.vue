<script setup>
defineProps({
  title: {
    type: String,
    required: true,
  },
  value: {
    type: [String, Number],
    default: '-',
  },
  variant: {
    type: String,
    default: 'default',
    validator: (v) => ['default', 'success', 'warning', 'danger', 'muted'].includes(v),
  },
})

const valueClasses = {
  default: 'text-ink',
  success: 'text-green-600',
  warning: 'text-amber-600',
  danger: 'text-danger',
  muted: 'text-muted',
}
</script>

<template>
  <article class="af-card p-4">
    <p class="m-0 text-xs text-muted">{{ title }}</p>
    <p class="mb-0 mt-2 text-2xl font-700" :class="valueClasses[variant] || valueClasses.default">{{ value }}</p>
  </article>
</template>
