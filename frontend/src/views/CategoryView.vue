<script setup>
import { ref, watch, onMounted, computed, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { fetchCatalog } from '../services/api'
import AnimeCard from '../components/AnimeCard.vue'

const route = useRoute()
const router = useRouter()
const currentProvider = ref(route.query.provider || 'feifan')

const filters = ref({
  year: '',
  category: '',
  area: '',
  season: '',
  state: '',
  by: 'time',
})

const loading = ref(false)
const loadingMore = ref(false)
const error = ref('')
const items = ref([])
const page = ref(1)
const total = ref(0)
const pageCount = ref(1)
const hasMore = ref(true)

const sentinel = ref(null)
let observer = null

const yearOptions = computed(() => {
  const currentYear = new Date().getFullYear() + 1
  const years = ['全部']
  for (let i = 0; i < 15; i += 1) {
    years.push(String(currentYear - i))
  }
  return years
})

const statusOptions = [
  { label: '全部', value: '' },
  { label: '连载', value: '连载' },
  { label: '完结', value: '完结' },
]

const categoryOptions = [
  { label: '全部', value: '' },
  { label: 'TV', value: 'tv' },
  { label: '剧场版', value: 'movie' },
  { label: 'OVA/OAD', value: 'ova' },
  { label: 'WEB', value: 'web' },
]

const areaOptions = [
  { label: '全部', value: '' },
  { label: '日本', value: '日本' },
  { label: '中国', value: '中国' },
  { label: '欧美', value: '欧美' },
]

const seasonOptions = [
  { label: '全部', value: '' },
  { label: '1月', value: '1' },
  { label: '4月', value: '4' },
  { label: '7月', value: '7' },
  { label: '10月', value: '10' },
]

const sortOptions = [
  { label: '更新时间', value: 'time' },
  { label: '人气/排名', value: 'hits' },
  { label: '口碑/评分', value: 'score' },
]

const hasStrictFilter = computed(() => {
  return Boolean(
    filters.value.year
      || filters.value.category
      || filters.value.area
      || filters.value.season
      || filters.value.state
  )
})

async function loadData(reset = true) {
  if (reset) {
    loading.value = true
    error.value = ''
    page.value = 1
    items.value = []
    hasMore.value = true
  } else {
    if (!hasMore.value || loadingMore.value) return
    loadingMore.value = true
  }

  try {
    const apiFilters = {}
    if (filters.value.year) apiFilters.year = filters.value.year
    if (filters.value.category) apiFilters.category = filters.value.category
    if (filters.value.area) apiFilters.area = filters.value.area
    if (filters.value.season) apiFilters.season = filters.value.season
    if (filters.value.state) apiFilters.state = filters.value.state
    if (filters.value.by) apiFilters.by = filters.value.by

    const data = await fetchCatalog(page.value, apiFilters)
    const newItems = data.items || []

    if (reset) {
      items.value = newItems
    } else {
      const existingIds = new Set(items.value.map((item) => item.id))
      const uniqueNew = newItems.filter((item) => !existingIds.has(item.id))
      items.value = [...items.value, ...uniqueNew]
    }

    pageCount.value = data.pageCount || 1
    total.value = data.total || 0
    hasMore.value = page.value < pageCount.value
  } catch (e) {
    if (reset) error.value = e.message || '加载失败'
  } finally {
    loading.value = false
    loadingMore.value = false
  }
}

function selectFilter(key, value) {
  if (filters.value[key] === value) return
  filters.value[key] = value
  loadData(true)
}

function openPlayer(item) {
  const itemId = String(item?.id || '')
  const playerId = itemId.startsWith('bgm-') ? itemId : `bgm-${itemId}`
  router.push({
    name: 'player',
    params: { id: playerId },
    query: { provider: currentProvider.value },
  })
}

watch(
  () => route.query.provider,
  (val) => {
    currentProvider.value = val || 'feifan'
    loadData(true)
  },
  { immediate: true }
)

onMounted(() => {
  observer = new IntersectionObserver(
    ([entry]) => {
      if (entry.isIntersecting && hasMore.value && !loading.value && !loadingMore.value) {
        page.value += 1
        loadData(false)
      }
    },
    { rootMargin: '200px' }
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
  <div class="container-base py-5">
    <div class="p-5 mb-6">
      <div class="flex mb-3 items-start last:mb-0">
        <div class="flex-1 flex flex-wrap gap-2.5">
          <span
            v-for="y in yearOptions"
            :key="y"
            class="text-14px text-[var(--af-text-main)] px-2.5 py-0.5 rounded cursor-pointer transition-all hover:text-[var(--af-brand)]"
            :class="{ 'bg-[var(--af-brand)] text-[var(--af-header-text)] hover:text-[var(--af-header-text)]': (filters.year || '全部') === y }"
            @click="selectFilter('year', y === '全部' ? '' : y)"
          >
            {{ y }}
          </span>
        </div>
      </div>

      <div class="flex mb-3 items-start last:mb-0">
        <div class="flex-1 flex flex-wrap gap-2.5">
          <span
            v-for="c in categoryOptions"
            :key="`category-${c.value || 'all'}`"
            class="text-14px text-[var(--af-text-main)] px-2.5 py-0.5 rounded cursor-pointer transition-all hover:text-[var(--af-brand)]"
            :class="{ 'bg-[var(--af-brand)] text-[var(--af-header-text)] hover:text-[var(--af-header-text)]': filters.category === c.value }"
            @click="selectFilter('category', c.value)"
          >
            {{ c.label }}
          </span>
        </div>
      </div>

      <div class="flex mb-3 items-start last:mb-0">
        <div class="flex-1 flex flex-wrap gap-2.5">
          <span
            v-for="a in areaOptions"
            :key="`area-${a.value || 'all'}`"
            class="text-14px text-[var(--af-text-main)] px-2.5 py-0.5 rounded cursor-pointer transition-all hover:text-[var(--af-brand)]"
            :class="{ 'bg-[var(--af-brand)] text-[var(--af-header-text)] hover:text-[var(--af-header-text)]': filters.area === a.value }"
            @click="selectFilter('area', a.value)"
          >
            {{ a.label }}
          </span>
        </div>
      </div>

      <div class="flex mb-3 items-start last:mb-0">
        <div class="flex-1 flex flex-wrap gap-2.5">
          <span
            v-for="s in seasonOptions"
            :key="`season-${s.value || 'all'}`"
            class="text-14px text-[var(--af-text-main)] px-2.5 py-0.5 rounded cursor-pointer transition-all hover:text-[var(--af-brand)]"
            :class="{ 'bg-[var(--af-brand)] text-[var(--af-header-text)] hover:text-[var(--af-header-text)]': filters.season === s.value }"
            @click="selectFilter('season', s.value)"
          >
            {{ s.label }}
          </span>
        </div>
      </div>

      <div class="flex mb-3 items-start last:mb-0">
        <div class="flex-1 flex flex-wrap gap-2.5">
          <span
            v-for="s in statusOptions"
            :key="s.value"
            class="text-14px text-[var(--af-text-main)] px-2.5 py-0.5 rounded cursor-pointer transition-all hover:text-[var(--af-brand)]"
            :class="{ 'bg-[var(--af-brand)] text-[var(--af-header-text)] hover:text-[var(--af-header-text)]': filters.state === s.value }"
            @click="selectFilter('state', s.value)"
          >
            {{ s.label }}
          </span>
        </div>
      </div>

      <div class="flex items-start last:mb-0">
        <div class="flex-1 flex flex-wrap gap-2.5">
          <span
            v-for="s in sortOptions"
            :key="s.value"
            class="text-14px text-[var(--af-text-main)] px-2.5 py-0.5 rounded cursor-pointer transition-all hover:text-[var(--af-brand)]"
            :class="{ 'bg-[var(--af-brand)] text-[var(--af-header-text)] hover:text-[var(--af-header-text)]': filters.by === s.value }"
            @click="selectFilter('by', s.value)"
          >
            {{ s.label }}
          </span>
        </div>
      </div>
    </div>

    <div v-if="loading && page === 1" class="text-center p-10 text-[var(--af-text-sub)]">加载中...</div>
    <div v-else-if="error" class="text-center p-5 text-[var(--af-danger)]">{{ error }}</div>
    <template v-else>
      <p v-if="!hasStrictFilter" class="text-[var(--af-text-sub)] mb-4">共 {{ total }} 条 Bangumi 条目</p>
      <p v-if="!items.length" class="p-10 text-center text-[var(--af-text-faint)]">暂无数据</p>

      <div class="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div v-for="item in items" :key="item.id" @click="openPlayer(item)" class="cursor-pointer">
          <AnimeCard :item="item" />
        </div>
      </div>

      <div ref="sentinel" class="h-60px flex items-center justify-center text-[var(--af-text-faint)] text-14px mt-5">
        <span v-if="loadingMore">加载更多...</span>
        <span v-else-if="hasMore" class="cursor-pointer hover:text-[var(--af-brand)]">下滑加载更多</span>
        <span v-else-if="items.length > 0" class="opacity-50">没有更多了</span>
      </div>
    </template>
  </div>
</template>
