<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import HistoryAnimeCard from '../components/HistoryAnimeCard.vue'
import { listPlayerProgressAsync, clearPlayerProgressAsync } from '../common/playerProgress'
import { fetchDetail } from '../services/api'

const PAGE_SIZE = 20

const route = useRoute()
const router = useRouter()
const histories = ref([])
const page = ref(1)
const total = ref(0)
const pageCount = ref(1)
const loading = ref(false)

function needsHydration(item) {
  if (!item || typeof item !== 'object') return false
  return !String(item.title || '').trim() || !String(item.episodeTitle || '').trim() || !String(item.cover || '').trim()
}

async function hydrateHistories(items) {
  const hydrated = await Promise.all(
    items.map(async (item) => {
      if (!needsHydration(item)) return item

      try {
        const data = await fetchDetail(item.id, item.provider)
        const detail = data?.detail || {}
        const sourceIndex = Number(item?.sourceIndex)
        const episodeIndex = Number(item?.episodeIndex)
        const sourceEpisodes = Array.isArray(detail.sources?.[sourceIndex]?.episodes)
          ? detail.sources[sourceIndex].episodes
          : []
        const episodeTitle = sourceEpisodes[episodeIndex]?.title || detail.remarks || ''

        return {
          ...item,
          title: String(item.title || '').trim() || String(detail.title || '').trim(),
          cover: String(item.cover || '').trim() || String(detail.cover || '').trim(),
          episodeTitle: String(item.episodeTitle || '').trim() || String(episodeTitle || '').trim(),
        }
      } catch (_error) {
        return item
      }
    })
  )

  histories.value = hydrated
}

async function loadHistories() {
  loading.value = true
  try {
    const data = await listPlayerProgressAsync({ page: page.value, pageSize: PAGE_SIZE })
    histories.value = data.items
    total.value = data.total
    pageCount.value = data.pageCount

    if (data.items.some(needsHydration)) {
      await hydrateHistories(data.items)
    }
  } catch (_error) {
    // fallback already handled inside listPlayerProgressAsync
  } finally {
    loading.value = false
  }
}

function openPlayer(item) {
  const itemId = String(item?.id || '').trim()
  if (!itemId) return
  const playerId = itemId.startsWith('bgm-') ? itemId : `bgm-${itemId}`

  const fallbackProvider = typeof route.query.provider === 'string' ? route.query.provider : 'feifan'
  const targetProvider = String(item?.provider || '').trim() || fallbackProvider
  const sourceIndex = Number(item?.sourceIndex)
  const episodeIndex = Number(item?.episodeIndex)

  router.push({
    name: 'player',
    params: { id: playerId },
    query: {
      provider: targetProvider,
      sourceIndex: String(Number.isInteger(sourceIndex) && sourceIndex >= 0 ? sourceIndex : 0),
      episodeIndex: String(Number.isInteger(episodeIndex) && episodeIndex >= 0 ? episodeIndex : 0),
    },
  })
}

async function clearHistory() {
  if (!histories.value.length) return

  if (typeof window !== 'undefined') {
    const confirmed = window.confirm('确认清空全部历史观看记录吗？')
    if (!confirmed) return
  }

  await clearPlayerProgressAsync()
  page.value = 1
  await loadHistories()
}

function changePage(p) {
  page.value = p
  loadHistories()
}

onMounted(() => {
  void loadHistories()
})
</script>

<template>
  <div class="container-base py-5">
    <div class="flex items-center justify-between gap-3 mb-4">
      <h1 class="m-0 text-20px font-700 pl-2.5 border-l-4 border-[var(--af-brand)] text-[var(--af-header-text)]">
        历史观看
      </h1>
      <button
        type="button"
        class="shrink-0 px-3 py-1.5 rounded-full text-12px border border-[var(--af-border-soft-24)] text-[var(--af-text-sub)] transition-colors hover:(text-[var(--af-danger)] border-[var(--af-danger)]) disabled:(opacity-45 cursor-not-allowed)"
        :disabled="!histories.length"
        @click="clearHistory"
      >
        清空历史
      </button>
    </div>

    <p class="text-[var(--af-text-sub)] mb-4" v-if="total">
      共 {{ total }} 条观看记录
    </p>

    <p v-if="loading" class="text-[var(--af-text-sub)] text-center py-10">加载中...</p>

    <p v-else-if="!histories.length" class="text-[var(--af-text-sub)] text-center py-10">
      暂无历史观看记录
    </p>

    <div v-else class="grid grid-cols-1 md:grid-cols-3 gap-5">
      <button
        v-for="item in histories"
        :key="`${item.provider}::${item.id}`"
        type="button"
        class="p-0 m-0 border-none bg-transparent text-left cursor-pointer [perspective:1000px]"
        @click="openPlayer(item)"
      >
        <HistoryAnimeCard :item="item" />
      </button>
    </div>

    <!-- Pagination -->
    <div v-if="pageCount > 1" class="mt-6 flex items-center justify-center gap-3">
      <button
        type="button"
        class="px-3 py-1.5 rounded-full text-13px border border-[var(--af-border-soft-24)] text-[var(--af-text-sub)] transition-colors hover:(text-[var(--af-header-text)] border-[var(--af-border-soft-34)]) disabled:(opacity-45 cursor-not-allowed)"
        :disabled="page <= 1"
        @click="changePage(page - 1)"
      >上一页</button>
      <span class="text-13px text-[var(--af-text-sub)]">{{ page }} / {{ pageCount }}</span>
      <button
        type="button"
        class="px-3 py-1.5 rounded-full text-13px border border-[var(--af-border-soft-24)] text-[var(--af-text-sub)] transition-colors hover:(text-[var(--af-header-text)] border-[var(--af-border-soft-34)]) disabled:(opacity-45 cursor-not-allowed)"
        :disabled="page >= pageCount"
        @click="changePage(page + 1)"
      >下一页</button>
    </div>
  </div>
</template>
