<script setup>
import { computed, ref } from 'vue'
import { isBangumiMovieEntry, matchBangumiRegion, matchBangumiStatus } from '../common/bangumiFilter'
import CoverImage from './CoverImage.vue'

const props = defineProps({
  timeline: { type: Array, default: () => [] },
  isJikan: { type: Boolean, default: false },
  regionFilter: { type: String, default: 'all' },
  statusFilter: { type: String, default: 'all' },
})

const emit = defineEmits(['select'])

const weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
const today = new Date().getDay()
const todayIndex = today === 0 ? 6 : today - 1
const activeTab = ref(todayIndex)

function mapTabToBackendDay(tabIndex) {
  return tabIndex === 6 ? 0 : tabIndex + 1
}

function parseTimeLabel(item) {
  const source = String(
    item.broadcast?.time
    || item.broadcast?.string
    || item.updateTime
    || item.remarks
    || ''
  )
  const matched = source.match(/(\d{1,2}):(\d{2})/)
  if (matched) {
    return `${matched[1].padStart(2, '0')}:${matched[2]}`
  }

  const dateMatched = String(item.updateTime || '').match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (dateMatched) {
    return `${dateMatched[2]}-${dateMatched[3]}`
  }

  return '周更'
}

function parseTimeSortValue(timeLabel) {
  const matched = timeLabel.match(/^(\d{2}):(\d{2})$/)
  if (matched) return Number(matched[1]) * 60 + Number(matched[2])

  const dateMatched = timeLabel.match(/^(\d{2})-(\d{2})$/)
  if (dateMatched) {
    return Number(dateMatched[1]) * 100 + Number(dateMatched[2]) + 3000
  }

  return Number.MAX_SAFE_INTEGER
}

function normalizeTags(item) {
  const tagSet = new Set()
  const typeTokens = String(item.typeName || item.type || '')
    .split(/[\/|,，\s]+/)
    .map((token) => token.trim())
    .filter(Boolean)

  const genreTokens = Array.isArray(item.genres) ? item.genres : []

  ;[...typeTokens, ...genreTokens, item.area, item.year].forEach((token) => {
    if (!token) return
    if (tagSet.size >= 3) return
    tagSet.add(String(token))
  })

  return [...tagSet]
}

function normalizeEpisodeLabel(item) {
  if (item.remarks) return String(item.remarks)
  if (item.episodes) {
    const prefix = item.isFinished ? '全' : '第'
    return `${prefix}${item.episodes}话`
  }
  return item.status || ''
}

function normalizeScore(score) {
  const parsed = Number(score)
  if (!Number.isFinite(parsed) || parsed <= 0) return ''
  return parsed.toFixed(1).replace(/\.0$/, '')
}

const currentItems = computed(() => {
  if (!props.timeline.length) return []
  const backendDay = mapTabToBackendDay(activeTab.value)
  const dayData = props.timeline.find((day) => day.day === backendDay)
  if (!dayData) return []
  const sourceItems = Array.isArray(dayData.items) ? dayData.items : []
  const effectiveStatusFilter = props.statusFilter === 'all' ? 'ongoing' : props.statusFilter
  return sourceItems.filter((item) =>
    matchBangumiRegion(item, props.regionFilter)
    && matchBangumiStatus(item, effectiveStatusFilter)
    && !isBangumiMovieEntry(item)
  )
})

const timelineRows = computed(() => {
  const grouped = new Map()

  currentItems.value.forEach((item, index) => {
    const time = parseTimeLabel(item)
    const normalized = {
      key: item.malId || item.id || `${item.title}-${index}`,
      raw: item,
      title: item.title || '未知标题',
      cover: item.cover || '/fallback-cover.svg',
      time,
      timeSort: parseTimeSortValue(time),
      hasResource: item.hasResource !== false,
      scoreText: normalizeScore(item.score),
      episodeText: normalizeEpisodeLabel(item),
      tags: normalizeTags(item),
    }

    if (!grouped.has(time)) grouped.set(time, [])
    grouped.get(time).push(normalized)
  })

  return [...grouped.entries()]
    .map(([time, items]) => ({
      time,
      sort: items[0]?.timeSort || Number.MAX_SAFE_INTEGER,
      items,
    }))
    .sort((a, b) => a.sort - b.sort)
})

function handleSelect(item) {
  if (item.hasResource === false) return
  emit('select', item)
}
</script>

<template>
  <div class="card-base [border-width:0] bg-transparent [background-image:none] shadow-none">
    <div class="flex items-center justify-between p-3.5 border-b border-[var(--af-border-soft-20)] text-16px font-700">
      📅 新番放送时间表
      <span
        v-if="isJikan"
        class="text-10px bg-gradient-to-br from-[var(--af-brand)] to-[var(--af-brand-dark)] text-[var(--af-header-text)] px-1.5 py-0.5 rounded-sm ml-1.5 align-middle font-600"
      >
        Jikan
      </span>
    </div>

    <div class="flex border-b border-[var(--af-border-soft-20)]">
      <button
        v-for="(label, i) in weekdays"
        :key="i"
        class="flex-1 py-2 px-1 text-center text-13px cursor-pointer border-b-2 transition-all"
        :class="activeTab === i
          ? 'text-[var(--af-schedule-tab-active)] border-[var(--af-schedule-tab-active)] font-600'
          : 'text-[var(--af-text-sub)] border-transparent hover:text-[var(--af-text-main)]'"
        @click="activeTab = i"
      >
        {{ label }}
      </button>
    </div>

    <div class="pt-3.5 pb-3.5 pr-3.5 pl-1.5">
      <div v-if="timelineRows.length" class="relative">
        <div class="absolute left-[54px] top-0 bottom-0 w-[1px] bg-[var(--af-border-soft-20)]" />

        <div v-for="row in timelineRows" :key="row.time" class="flex gap-2">
          <div class="w-[44px] shrink-0 pt-2 text-right text-12px text-[var(--af-text-sub)] whitespace-nowrap">
            {{ row.time }}
          </div>

          <div class="w-[5px] shrink-0 flex justify-center">
            <span class="mt-3 block w-[9px] h-[9px] rounded-full border border-[var(--af-card-border)] bg-[var(--af-brand)]" />
          </div>

          <div class="min-w-0 flex-1 space-y-2.5 pb-4">
            <div
              v-for="item in row.items"
              :key="item.key"
              class="flex gap-2.5 rounded-[10px] p-2.5 transition-colors"
              :class="item.hasResource
                ? 'cursor-pointer hover:bg-[var(--af-hover-white-soft)]'
                : 'cursor-default opacity-55'"
              @click="handleSelect(item.raw)"
            >
              <CoverImage
                :src="item.cover"
                :alt="item.title"
                wrapper-class="h-[78px] w-[58px] shrink-0 rounded-[8px] bg-[var(--af-bg-elevated)]"
                img-class="w-full h-full object-cover block"
              />

              <div class="min-w-0 flex-1">
                <div class="flex items-start gap-1.5">
                  <p
                    class="m-0 min-w-0 flex-1 text-13px leading-relaxed text-[var(--af-text-main)] line-clamp-2"
                    :class="{ 'hover:text-[var(--af-brand)]': item.hasResource }"
                  >
                    {{ item.title }}
                  </p>
                  <span v-if="item.scoreText" class="shrink-0 text-11px text-[var(--af-brand)]">★{{ item.scoreText }}</span>
                </div>

                <div class="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span v-if="item.episodeText" class="text-11px text-[var(--af-text-sub)]">{{ item.episodeText }}</span>
                  <span
                    v-if="item.hasResource"
                    class="text-10px px-1.5 py-0.5 rounded-sm bg-[var(--af-success-soft)] text-[var(--af-success)]"
                  >
                    有资源
                  </span>
                  <span
                    v-else
                    class="text-10px px-1.5 py-0.5 rounded-sm bg-[var(--af-muted-soft)] text-[var(--af-muted)]"
                  >
                    暂无
                  </span>
                </div>

                <div v-if="item.tags.length" class="mt-1.5 flex flex-wrap gap-1">
                  <span
                    v-for="tag in item.tags"
                    :key="`${item.key}-${tag}`"
                    class="text-10px px-1.5 py-0.5 rounded-sm border border-[var(--af-border-soft-20)] text-[var(--af-text-sub)] bg-[var(--af-bg-layer-2)]"
                  >
                    {{ tag }}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div v-else class="py-3 text-[var(--af-text-dim)] text-13px">
        暂无更新
      </div>
    </div>
  </div>
</template>
