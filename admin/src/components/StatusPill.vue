<script setup>
import { computed } from 'vue'
import { getStatusText } from '@/utils/status'

const props = defineProps({
  value: {
    type: String,
    default: '',
  },
})

const normalizedValue = computed(() => String(props.value || '').trim().toUpperCase())

const className = computed(() => {
  if (['READY', 'PUBLISHED', 'SUCCESS', 'COMPLETED', 'DONE', 'CREATED', 'UPDATED', 'ACTIVE'].includes(normalizedValue.value)) return 'success'
  if (['PENDING_REVIEW', 'NEEDS_REVIEW', 'PROCESSING', 'RUNNING', 'PENDING', 'INGESTING', 'RETRIED'].includes(normalizedValue.value)) return 'warning'
  if (['BLOCKED', 'FAILED', 'ERROR', 'NONE', 'NO_MATCH', 'DISABLED'].includes(normalizedValue.value)) return 'danger'
  return 'info'
})

const label = computed(() => getStatusText(props.value))
</script>

<template>
  <span class="af-tag" :class="className">{{ label }}</span>
</template>
