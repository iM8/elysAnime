<script setup>
import { computed, ref } from 'vue'
import { formatEpisodeInfo, inferEpisodeStatus } from '../common/episodeInfo'
import CoverImage from './CoverImage.vue'

const props = defineProps({
  item: { type: Object, required: true },
  interactiveMotion: { type: Boolean, default: false },
})

const pointerActive = ref(false)
const motionX = ref(0)
const motionY = ref(0)
const glowX = ref(50)
const glowY = ref(50)

const MAX_ROTATE = 4.5

const isMotionEnabled = computed(() => {
  if (!props.interactiveMotion) return false
  if (typeof window === 'undefined') return false
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches
})

const motionStyle = computed(() => {
  if (!isMotionEnabled.value) return null

  return {
    '--af-card-rotate-x': `${(-motionY.value * MAX_ROTATE).toFixed(2)}deg`,
    '--af-card-rotate-y': `${(motionX.value * MAX_ROTATE).toFixed(2)}deg`,
    '--af-card-glow-x': `${glowX.value.toFixed(2)}%`,
    '--af-card-glow-y': `${glowY.value.toFixed(2)}%`,
  }
})

function resetMotion() {
  pointerActive.value = false
  motionX.value = 0
  motionY.value = 0
  glowX.value = 50
  glowY.value = 50
}

function handlePointerEnter() {
  if (!isMotionEnabled.value) return
  pointerActive.value = true
}

function handlePointerMove(event) {
  if (!isMotionEnabled.value) return
  const target = event.currentTarget
  if (!(target instanceof HTMLElement)) return
  const rect = target.getBoundingClientRect()
  if (!rect.width || !rect.height) return

  const x = (event.clientX - rect.left) / rect.width
  const y = (event.clientY - rect.top) / rect.height

  motionX.value = Math.max(-1, Math.min(1, (x - 0.5) * 2))
  motionY.value = Math.max(-1, Math.min(1, (y - 0.5) * 2))
  glowX.value = Math.max(0, Math.min(100, x * 100))
  glowY.value = Math.max(0, Math.min(100, y * 100))
}

const episodeInfoText = computed(() => {
  return formatEpisodeInfo(props.item)
})

const statusClass = computed(() => {
  return inferEpisodeStatus(props.item) === 'finished'
    ? 'text-[var(--af-card-status-done)]'
    : 'text-[var(--af-card-status-airing-text)]'
})

const scoreText = computed(() => {
  const score = Number(props.item.score || 0)
  return score > 0 ? score.toFixed(1).replace(/\.0$/, '') : '--'
})

const rankingText = computed(() => {
  if (props.item.rank) return `#${props.item.rank}`
  return '#--'
})

const usersText = computed(() => {
  if (props.item.views) return `${props.item.views} users`
  return '-- users'
})

const tags = computed(() => {
  if (Array.isArray(props.item.genres) && props.item.genres.length) {
    return props.item.genres.slice(0, 2)
  }

  if (props.item.typeName) {
    const fromType = String(props.item.typeName)
      .split(/[\/|,，\s]+/)
      .map((v) => v.trim())
      .filter(Boolean)
      .slice(0, 2)
    if (fromType.length) return fromType
  }

  const fallback = [props.item.area, props.item.year].filter(Boolean).slice(0, 2)
  return fallback.length ? fallback : ['Anime']
})

const resourceBadge = computed(() => {
  if (props.item.hasResource === false) {
    return {
      icon: '●',
      text: '无',
      className: 'text-[var(--af-text-sub)]',
    }
  }

  return {
    icon: '●',
    text: '有资源',
    className: 'text-[var(--af-success)]',
  }
})
</script>

<template>
  <article
    class="anime-card-shell grid grid-cols-[118px_minmax(0,1fr)] gap-3 h-[197px] p-[10px] rounded-[16px] border border-[var(--af-card-border)] bg-[var(--af-bg-layer-2)] [background-image:var(--af-card-gradient)] [background-repeat:no-repeat] [background-size:cover] shadow-[inset_0_0_0_1px_var(--af-card-shadow-inset)] text-[var(--af-card-metric-strong)] overflow-hidden max-sm:(grid-cols-[120px_minmax(0,1fr)] h-[200px])"
    :class="{
      'opacity-[0.66]': item.hasResource === false,
      'anime-card-motion': isMotionEnabled,
      'is-active': pointerActive,
    }"
    :style="motionStyle"
    @pointerenter="handlePointerEnter"
    @pointermove="handlePointerMove"
    @pointerleave="resetMotion"
    @pointercancel="resetMotion"
  >
    <div class="relative w-full self-start aspect-[2/3] rounded-[12px] overflow-hidden bg-[var(--af-bg-elevated)]">
      <CoverImage
        :src="item.cover"
        :alt="item.title"
        wrapper-class="w-full h-full"
        img-class="w-full h-full object-cover block"
      />
      <div class="absolute left-0 right-0 bottom-0 h-[56px] bg-gradient-to-t from-black/72 to-transparent"></div>
      <span
        class="absolute left-[4px] bottom-[8px] inline-flex items-center gap-[3px] text-[10px] leading-none font-[600]"
        :class="resourceBadge.className"
      >
        <span class="text-[8px] leading-none">{{ resourceBadge.icon }}</span>
        <span>{{ resourceBadge.text }}</span>
      </span>

      <div v-if="item.hasResource === false" class="absolute inset-0 bg-black/58 flex items-center justify-center">
        <span class="border border-[var(--af-card-mask-text-border)] rounded-[9px] px-[12px] py-[6px] text-white text-[12px]">暂无资源</span>
      </div>
    </div>

    <div class="flex flex-col gap-[8px] min-w-0 self-start h-[177px] max-sm:h-[180px]">
      <h3 class="m-0 text-[var(--af-card-title)] text-[16px] leading-[1.2] font-[700] line-clamp-2 max-sm:text-[14px]" :title="item.title">
        {{ item.title }}
      </h3>

      <div class="m-0">
        <span class="inline-block max-w-full text-[12px] font-[600] whitespace-nowrap overflow-hidden text-ellipsis" :class="statusClass">
          {{ episodeInfoText }}
        </span>
      </div>

      <div class="mt-auto grid gap-[8px]">
        <div class="grid grid-cols-2 gap-y-[6px] gap-x-[10px]">
          <div class="flex flex-col text-[var(--af-card-metric)] text-[11px] min-w-0">
            <div class="flex items-baseline gap-[4px] min-w-0">
              <span class="text-[15px] leading-none text-[var(--af-card-star)]">☆</span>
              <span class="text-[var(--af-card-metric-strong)] text-[14px] font-[700] leading-none min-w-0 truncate">{{ scoreText }}</span>
            </div>
            <small class="mt-[2px] text-[10px] text-[var(--af-card-metric-sub)] truncate">{{ usersText }}</small>
          </div>

          <div class="flex flex-col text-[var(--af-card-metric)] text-[11px] min-w-0">
            <div class="flex items-baseline gap-[4px] min-w-0">
              <span class="text-[var(--af-card-metric-strong)] text-[14px] font-[700] leading-none min-w-0 truncate">{{ rankingText }}</span>
            </div>
            <small class="mt-[2px] text-[10px] text-[var(--af-card-metric-sub)] truncate">Ranking</small>
          </div>
        </div>

        <div class="flex flex-nowrap gap-[6px] min-w-0">
          <span v-for="tag in tags" :key="tag" class="bg-[var(--af-card-tag-bg)] text-[var(--af-card-tag-text)] rounded-full px-[8px] py-[4px] text-[10px] border border-[var(--af-card-tag-border)] truncate">{{ tag }}</span>
        </div>
      </div>
    </div>
  </article>
</template>

<style scoped>
.anime-card-motion {
  transform: rotateX(var(--af-card-rotate-x, 0deg)) rotateY(var(--af-card-rotate-y, 0deg));
  transform-origin: center center;
  transform-style: preserve-3d;
  transition:
    transform 240ms cubic-bezier(0.22, 1, 0.36, 1),
    border-color 220ms ease;
  will-change: transform;
}

.anime-card-motion::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  opacity: 0;
  transition: opacity 200ms ease;
  background: radial-gradient(
    280px circle at var(--af-card-glow-x, 50%) var(--af-card-glow-y, 50%),
    var(--af-card-motion-glow) 0%,
    transparent 70%
  );
}

.anime-card-motion.is-active {
  border-color: var(--af-card-motion-border);
  box-shadow:
    0 12px 26px var(--af-card-motion-shadow),
    inset 0 0 0 1px var(--af-card-shadow-inset);
}

.anime-card-motion.is-active::before {
  opacity: 1;
}
</style>
