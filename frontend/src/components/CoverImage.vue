<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'

const props = defineProps({
  src: { type: String, default: '' },
  alt: { type: String, default: '' },
  fallback: { type: String, default: '/fallback-cover.svg' },
  eager: { type: Boolean, default: false },
  rootMargin: { type: String, default: '240px' },
  imgClass: { type: String, default: '' },
  wrapperClass: { type: String, default: '' },
})

const wrapperRef = ref(null)
const shouldLoad = ref(Boolean(props.eager))
const loaded = ref(false)
const revealed = ref(false)
const useFallback = ref(false)
const shimmerDuration = ref('1.2s')
const revealDelayMs = ref(200)
let observer = null
let revealTimer = null
const gradientIdSeed = Math.random().toString(36).slice(2, 10)
const baseGradientId = `af-cover-base-${gradientIdSeed}`
const shimmerGradientId = `af-cover-shimmer-${gradientIdSeed}`

const normalizedSrc = computed(() => {
  const cover = String(props.src || '').trim()
  if (cover) return cover
  return props.fallback
})

const renderSrc = computed(() => {
  if (useFallback.value) return props.fallback
  return normalizedSrc.value
})

function stopObserve() {
  if (observer) {
    observer.disconnect()
    observer = null
  }
}

function clearRevealTimer() {
  if (!revealTimer) return
  clearTimeout(revealTimer)
  revealTimer = null
}

function parseDurationToMs(value, fallbackMs) {
  const text = String(value || '').trim()
  if (!text) return fallbackMs

  if (text.endsWith('ms')) {
    const parsed = Number.parseFloat(text)
    return Number.isFinite(parsed) ? Math.max(0, parsed) : fallbackMs
  }

  if (text.endsWith('s')) {
    const parsed = Number.parseFloat(text)
    return Number.isFinite(parsed) ? Math.max(0, parsed * 1000) : fallbackMs
  }

  const parsed = Number.parseFloat(text)
  return Number.isFinite(parsed) ? Math.max(0, parsed) : fallbackMs
}

function startObserve() {
  stopObserve()

  if (shouldLoad.value || props.eager) {
    shouldLoad.value = true
    return
  }

  if (typeof window === 'undefined' || !('IntersectionObserver' in window)) {
    shouldLoad.value = true
    return
  }

  observer = new IntersectionObserver(
    ([entry]) => {
      if (!entry?.isIntersecting) return
      shouldLoad.value = true
      stopObserve()
    },
    { rootMargin: props.rootMargin }
  )

  if (wrapperRef.value) {
    observer.observe(wrapperRef.value)
  }
}

function resetState() {
  clearRevealTimer()
  loaded.value = false
  revealed.value = false
  useFallback.value = false
  shouldLoad.value = Boolean(props.eager)
  startObserve()
}

function syncShimmerDuration() {
  if (typeof window === 'undefined') return
  const value = window
    .getComputedStyle(document.documentElement)
    .getPropertyValue('--af-cover-shimmer-duration')
    .trim()
  shimmerDuration.value = value || '1.2s'

  const revealDelay = window
    .getComputedStyle(document.documentElement)
    .getPropertyValue('--af-cover-fade-delay')
    .trim()
  revealDelayMs.value = parseDurationToMs(revealDelay, 200)
}

function scheduleReveal() {
  clearRevealTimer()
  revealTimer = setTimeout(() => {
    revealed.value = true
  }, revealDelayMs.value)
}

function handleLoad() {
  loaded.value = true
  scheduleReveal()
}

function handleError() {
  if (!useFallback.value && renderSrc.value !== props.fallback) {
    useFallback.value = true
    loaded.value = false
    revealed.value = false
    return
  }

  loaded.value = true
  scheduleReveal()
}

watch(
  () => [props.src, props.fallback, props.eager, props.rootMargin],
  () => {
    resetState()
  }
)

onMounted(() => {
  syncShimmerDuration()
  startObserve()
})

onUnmounted(() => {
  stopObserve()
  clearRevealTimer()
})
</script>

<template>
  <div ref="wrapperRef" class="relative overflow-hidden bg-[var(--af-cover-skeleton-base)]" :class="wrapperClass">
    <div
      aria-hidden="true"
      class="pointer-events-none absolute inset-0 overflow-hidden transition-opacity ease-out [transition-duration:var(--af-cover-fade-duration)]"
      :class="revealed ? 'opacity-0' : 'opacity-100'"
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" class="h-full w-full block">
        <defs>
          <linearGradient :id="baseGradientId" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" style="stop-color: var(--af-cover-skeleton-base)" />
            <stop offset="100%" style="stop-color: var(--af-cover-skeleton-base)" />
          </linearGradient>
          <linearGradient :id="shimmerGradientId" x1="-100%" y1="0%" x2="0%" y2="0%">
            <stop offset="0%" stop-color="rgba(255,255,255,0)" />
            <stop offset="50%" style="stop-color: var(--af-cover-skeleton-highlight)" />
            <stop offset="100%" stop-color="rgba(255,255,255,0)" />
            <animateTransform
              attributeName="gradientTransform"
              type="translate"
              from="-1 0"
              to="1 0"
              :dur="shimmerDuration"
              repeatCount="indefinite"
            />
          </linearGradient>
        </defs>
        <rect x="0" y="0" width="100" height="100" :fill="`url(#${baseGradientId})`" />
        <rect x="0" y="0" width="100" height="100" :fill="`url(#${shimmerGradientId})`" />
      </svg>
    </div>

    <img
      v-if="shouldLoad"
      :src="renderSrc"
      :alt="alt"
      :loading="eager ? 'eager' : 'lazy'"
      decoding="async"
      :class="[imgClass, 'transition-opacity ease-out [transition-duration:var(--af-cover-fade-duration)]', revealed ? 'opacity-100' : 'opacity-0']"
      @load="handleLoad"
      @error="handleError"
    />
  </div>
</template>
