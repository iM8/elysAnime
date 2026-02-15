<script setup>
import { ref, watch, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { searchAnime } from '../services/api'
import AnimeCard from '../components/AnimeCard.vue'

const route = useRoute()
const router = useRouter()

const keyword = ref(route.query.keyword || '')
const results = ref([])
const loading = ref(false)
const loadingMore = ref(false)
const error = ref('')
const page = ref(Number(route.query.page || 1))
const pageCount = ref(1)
const total = ref(0)
const hasMore = ref(true)
const sentinel = ref(null)
let observer = null
const currentProvider = ref(route.query.provider || 'feifan')

async function doSearch(reset = true) {
    if (!keyword.value.trim()) return

    if (reset) {
        loading.value = true
        error.value = ''
        results.value = []
        page.value = 1
        hasMore.value = true
    } else {
        if (!hasMore.value || loadingMore.value) return
        loadingMore.value = true
    }

    try {
        const data = await searchAnime(keyword.value.trim(), currentProvider.value, page.value)
        const newItems = data.items || []

        if (reset) {
            results.value = newItems
        } else {
            // Deduplicate just in case
            const existingIds = new Set(results.value.map(i => i.id))
            const uniqueNew = newItems.filter(i => !existingIds.has(i.id))
            results.value = [...results.value, ...uniqueNew]
        }

        pageCount.value = data.pageCount || 1
        total.value = data.total || 0
        hasMore.value = page.value < pageCount.value
    } catch (e) {
        if (reset) error.value = e.message || '搜索失败'
    } finally {
        loading.value = false
        loadingMore.value = false
    }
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

watch(() => route.query.keyword, (val) => {
    if (val) {
        keyword.value = val
        doSearch(true)
    }
})

watch(() => route.query.provider, (val) => {
    currentProvider.value = val || 'feifan'
    if (keyword.value.trim()) doSearch(true)
})

onMounted(() => {
    if (keyword.value) doSearch(true)

    // Setup intersection observer
    observer = new IntersectionObserver(([entry]) => {
        if (entry.isIntersecting && hasMore.value && !loading.value && !loadingMore.value) {
            page.value++
            doSearch(false)
        }
    }, { rootMargin: '200px' })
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
        <h1 class="text-20px font-700 m-0 mb-4 pl-2.5 border-l-4 border-[var(--af-brand)] text-[var(--af-header-text)]">搜索结果: "{{ keyword }}"</h1>

        <div v-if="loading" class="text-center p-10 text-[var(--af-text-sub)]">搜索中...</div>
        <div v-else-if="error" class="text-center p-5 text-[var(--af-danger)]">{{ error }}</div>
        <template v-else>
            <p class="text-[var(--af-text-sub)] mb-4" v-if="total">
                共找到 {{ total }} 个结果
            </p>
            <p v-if="!results.length" class="text-[var(--af-text-sub)] text-center py-10">
                未找到相关动漫
            </p>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-5">
                <div v-for="item in results" :key="item.id" @click="openPlayer(item)" class="cursor-pointer">
                    <AnimeCard :item="item" />
                </div>
            </div>

            <!-- Infinite Scroll Sentinel -->
            <div ref="sentinel" class="h-60px flex items-center justify-center text-[var(--af-text-faint)] text-14px mt-5">
                <span v-if="loadingMore">加载更多...</span>
                <span v-else-if="hasMore" class="cursor-pointer hover:text-[var(--af-brand)]">下滑加载更多</span>
                <span v-else-if="results.length > 0" class="opacity-50">没有更多内容了</span>
            </div>
        </template>
    </div>
</template>
