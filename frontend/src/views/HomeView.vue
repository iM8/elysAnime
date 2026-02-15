<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { fetchCatalog, fetchHome, fetchHomeColumns } from '../services/api'
import AnimeCard from '../components/AnimeCard.vue'
import HeroCarousel from '../components/HeroCarousel.vue'
import DailySchedule from '../components/DailySchedule.vue'
import {
  bangumiRegionTabs,
  bangumiStatusTabs,
  matchBangumiRegion,
  matchBangumiStatus,
} from '../common/bangumiFilter'

const INITIAL_RECENT_LIMIT = 24
const INITIAL_RECENT_SOURCE_LIMIT = 60

const route = useRoute()
const router = useRouter()
const loading = ref(true)
const loadingMore = ref(false)
const catalogBootstrapping = ref(false)
const error = ref('')
const activeRegionFilter = ref('all')
const activeStatusFilter = ref('all')
const initialRecentItems = ref([])
const recentItems = ref([])
const catalogPage = ref(1)
const catalogPageCount = ref(1)
const initialCatalogPage = ref(1)
const initialCatalogPageCount = ref(1)
const sentinel = ref(null)
let observer = null
let loadVersion = 0
const selectedProvider = computed(() => {
  const queryProvider = typeof route.query.provider === 'string' ? route.query.provider : ''
  return queryProvider || 'feifan'
})

const homeData = ref({
  hot: [],
  latest: [],
  timeline: [],
})
const customColumns = ref([])

const hasMoreRecent = computed(() => {
  return !catalogBootstrapping.value && catalogPage.value < catalogPageCount.value
})

const filteredLatest = computed(() => {
  return recentItems.value.filter((item) =>
    matchBangumiRegion(item, activeRegionFilter.value)
    && matchBangumiStatus(item, activeStatusFilter.value)
  )
})

function mergeUniqueById(primary, secondary) {
  const map = new Map()
  const merged = []

  ;[...(Array.isArray(primary) ? primary : []), ...(Array.isArray(secondary) ? secondary : [])].forEach((item) => {
    const id = String(item?.id || '').trim()
    if (!id || map.has(id)) return
    map.set(id, true)
    merged.push(item)
  })

  return merged
}

function resetRecentFeedToInitial() {
  recentItems.value = initialRecentItems.value.slice(0, INITIAL_RECENT_LIMIT)
  catalogPage.value = initialCatalogPage.value
  catalogPageCount.value = initialCatalogPageCount.value
}

async function bootstrapCatalogData(version, latestItems) {
  catalogBootstrapping.value = true
  try {
    const firstPage = await fetchCatalog(1, { by: 'time' })
    if (version !== loadVersion) return

    const mergedInitial = mergeUniqueById(latestItems, firstPage?.items || [])
    initialRecentItems.value = mergedInitial.slice(0, INITIAL_RECENT_SOURCE_LIMIT)
    initialCatalogPage.value = Number(firstPage?.page || 1)
    initialCatalogPageCount.value = Number(firstPage?.pageCount || 1)
    resetRecentFeedToInitial()
  } catch (e) {
    if (version !== loadVersion) return
    console.error('加载首页目录补充失败', e)
  } finally {
    if (version === loadVersion) {
      catalogBootstrapping.value = false
    }
  }
}

async function loadData() {
  const version = loadVersion + 1
  loadVersion = version
  loading.value = true
  catalogBootstrapping.value = false
  error.value = ''
  try {
    const data = await fetchHome(selectedProvider.value)
    if (version !== loadVersion) return

    homeData.value = {
      hot: data.hot || [],
      latest: data.latest || [],
      timeline: data.timeline || [],
    }

    const columns = await fetchHomeColumns(12)
    customColumns.value = columns || []

    initialRecentItems.value = (data.latest || []).slice(0, INITIAL_RECENT_SOURCE_LIMIT)
    initialCatalogPage.value = 1
    initialCatalogPageCount.value = 1
    resetRecentFeedToInitial()
    void bootstrapCatalogData(version, data.latest || [])
  } catch (e) {
    if (version !== loadVersion) return
    error.value = e.message || '加载失败'
    console.error(e)
  } finally {
    if (version === loadVersion) {
      loading.value = false
    }
  }
}

async function loadMoreRecent() {
  if (loading.value || loadingMore.value || catalogBootstrapping.value || !hasMoreRecent.value) return

  loadingMore.value = true
  try {
    const nextPage = catalogPage.value + 1
    const data = await fetchCatalog(nextPage, { by: 'time' })
    const newItems = Array.isArray(data?.items) ? data.items : []

    recentItems.value = mergeUniqueById(recentItems.value, newItems)
    catalogPage.value = Number(data?.page || nextPage)
    catalogPageCount.value = Number(data?.pageCount || catalogPageCount.value)
  } catch (e) {
    console.error('加载更多最近更新失败', e)
  } finally {
    loadingMore.value = false
  }
}

function openPlayer(item) {
  const itemId = String(item?.id || '')
  const playerId = itemId.startsWith('bgm-') ? itemId : `bgm-${itemId}`
  router.push({
    name: 'player',
    params: { id: playerId },
    query: { provider: selectedProvider.value },
  })
}

function selectRegionFilter(key) {
  if (activeRegionFilter.value === key) return
  activeRegionFilter.value = key
  resetRecentFeedToInitial()
}

function selectStatusFilter(key) {
  if (activeStatusFilter.value === key) return
  activeStatusFilter.value = key
  resetRecentFeedToInitial()
}

watch(() => route.query.provider, () => {
  loadData()
}, { immediate: true })

onMounted(() => {
  observer = new IntersectionObserver(
    ([entry]) => {
      if (entry.isIntersecting) {
        loadMoreRecent()
      }
    },
    { rootMargin: '220px' }
  )
})

watch(sentinel, (el) => {
  if (el && observer) observer.observe(el)
})

onUnmounted(() => {
  if (observer) observer.disconnect()
})
</script>

<template>
  <div class="container-base">
    <!-- Hero Carousel -->
    <HeroCarousel :items="homeData.hot" @select="openPlayer" />

    <!-- Loading / Error -->
    <div v-if="loading" class="text-center p-10 text-[var(--af-text-sub)]">加载中...</div>
    <div v-else-if="error" class="text-center p-5 text-[var(--af-danger)]">{{ error }}</div>

    <!-- Main + Sidebar -->
    <div v-else class="grid grid-cols-1 lg:grid-cols-[1fr_300px] gap-5 mt-5">
      <div class="min-w-0">
        <!-- Custom Columns -->
        <div v-for="col in customColumns" :key="col.column.id" class="mb-8">
          <div class="flex flex-wrap items-center gap-3 mb-3.5 border-l-4 border-[var(--af-brand)] pl-2.5">
            <h2 class="m-0 text-20px font-700">{{ col.column.name }}</h2>
            <span v-if="col.column.description" class="text-12px text-[var(--af-text-dim)] hidden sm:inline-block">
              {{ col.column.description }}
            </span>
            <router-link
              :to="{ name: 'category', params: { type: col.column.slug } }"
              class="ml-auto text-12px text-[var(--af-text-sub)] hover:text-[var(--af-brand)] flex items-center gap-0.5"
            >
              更多 <div class="i-carbon-chevron-right text-10px"></div>
            </router-link>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5">
            <div v-for="item in col.items" :key="`col-${col.column.id}-${item.id}`" @click="openPlayer(item)"
              class="cursor-pointer [perspective:1100px]">
              <AnimeCard :item="item" interactive-motion />
            </div>
          </div>
        </div>

        <!-- Recent Updates -->
        <div class="mb-6">
          <div class="flex flex-wrap items-center justify-between gap-3 mb-3.5 border-l-4 border-[var(--af-brand)] pl-2.5">
              <h2 class="m-0 text-20px font-700">🔥 最近更新 <span
                class="text-12px text-[var(--af-accent-update)] font-500 align-middle ml-2">· Bangumi</span>
            </h2>
            <div class="flex flex-wrap items-center gap-2 max-sm:(w-full)">
              <div
                class="inline-flex items-center gap-1 rounded-full border border-[var(--af-border-soft-24)] bg-[var(--af-glass-chip)] p-1 max-sm:(w-full justify-between)"
              >
                <button
                  v-for="tab in bangumiRegionTabs"
                  :key="tab.key"
                  type="button"
                  class="px-4 py-1.5 rounded-full text-13px font-600 transition-colors"
                  :class="activeRegionFilter === tab.key
                    ? 'bg-[var(--af-bg-layer-2)] !text-[var(--af-header-text)]'
                    : 'text-[var(--af-text-sub)] hover:text-[var(--af-text-main)]'"
                  @click="selectRegionFilter(tab.key)"
                >
                  {{ tab.label }}
                </button>
              </div>

              <div
                class="inline-flex items-center gap-1 rounded-full border border-[var(--af-border-soft-24)] bg-[var(--af-glass-chip)] p-1"
              >
                <button
                  v-for="tab in bangumiStatusTabs"
                  :key="`status-${tab.key}`"
                  type="button"
                  class="px-4 py-1.5 rounded-full text-13px font-600 transition-colors"
                  :class="activeStatusFilter === tab.key
                    ? 'bg-[var(--af-bg-layer-2)] !text-[var(--af-header-text)]'
                    : 'text-[var(--af-text-sub)] hover:text-[var(--af-text-main)]'"
                  @click="selectStatusFilter(tab.key)"
                >
                  {{ tab.label }}
                </button>
              </div>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5">
            <div v-for="item in filteredLatest" :key="`latest-${item.id}`" @click="openPlayer(item)"
              class="cursor-pointer [perspective:1100px]">
              <AnimeCard :item="item" interactive-motion />
            </div>
          </div>

          <div v-if="!filteredLatest.length" class="py-6 text-center text-13px text-[var(--af-text-dim)]">
            当前筛选暂无更新
          </div>

          <div ref="sentinel" class="h-56px flex items-center justify-center text-13px text-[var(--af-text-dim)] mt-4">
            <span v-if="loadingMore">加载更多中...</span>
            <span v-else-if="catalogBootstrapping">正在补充更多目录...</span>
            <span v-else-if="hasMoreRecent">下滑加载后续内容</span>
            <span v-else-if="recentItems.length">没有更多内容了</span>
          </div>
        </div>
      </div>

      <!-- Sidebar -->
      <aside class="flex flex-col gap-5 max-lg:(flex-row flex-wrap)">
        <!-- Timeline (Update Time) -->
        <div class="flex-1 min-w-280px">
          <DailySchedule
            :timeline="homeData.timeline"
            :isJikan="false"
            :region-filter="activeRegionFilter"
            status-filter="all"
            @select="openPlayer"
          />
        </div>
      </aside>
    </div>
  </div>
</template>
