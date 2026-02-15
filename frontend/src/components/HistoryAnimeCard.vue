<script setup>
import { computed } from 'vue'
import CoverImage from './CoverImage.vue'

const props = defineProps({
  item: { type: Object, required: true },
})

const displayTitle = computed(() => {
  const title = String(props.item?.title || '').trim()
  return title || '未知番剧'
})

const episodeInfo = computed(() => {
  const text = String(props.item?.episodeTitle || '').trim()
  return text || '剧集信息暂不可用'
})

const watchedEpisodeNumber = computed(() => {
  const value = Number(props.item?.lastEpisodeNumber)
  if (Number.isInteger(value) && value > 0) return value

  const episodeIndex = Number(props.item?.episodeIndex)
  if (Number.isInteger(episodeIndex) && episodeIndex >= 0) return episodeIndex + 1
  return 1
})

const updatedAtText = computed(() => {
  const timestamp = Number(props.item?.updatedAt || 0)
  if (!Number.isFinite(timestamp) || timestamp <= 0) return ''

  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return ''

  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)
})
</script>

<template>
  <article
    class="grid grid-cols-[108px_minmax(0,1fr)] gap-3 p-3 rounded-[14px] border border-[var(--af-border-soft-24)] bg-[var(--af-bg-layer-2)] [background-image:var(--af-card-gradient)] shadow-[inset_0_0_0_1px_var(--af-card-shadow-inset)] text-[var(--af-text-main)] h-[176px]"
  >
    <CoverImage
      :src="item.cover"
      :alt="displayTitle"
      wrapper-class="w-full h-full rounded-[10px] overflow-hidden bg-[var(--af-bg-elevated)]"
      img-class="w-full h-full object-cover block"
    />

    <div class="min-w-0 flex flex-col gap-2">
      <h3 class="m-0 text-15px font-700 leading-[1.25] text-[var(--af-header-text)] line-clamp-2" :title="displayTitle">
        {{ displayTitle }}
      </h3>

      <p class="m-0 text-12px leading-[1.45] text-[var(--af-text-sub)] line-clamp-2" :title="episodeInfo">
        {{ episodeInfo }}
      </p>

      <p class="m-0 text-12px font-600 text-[var(--af-brand)]">
        上次观看至{{ watchedEpisodeNumber }}集
      </p>

      <div class="mt-auto flex items-center justify-between gap-2 text-11px text-[var(--af-text-faint)]">
        <span class="truncate">线路：{{ item.provider || '--' }}</span>
        <span class="truncate">{{ updatedAtText }}</span>
      </div>
    </div>
  </article>
</template>
