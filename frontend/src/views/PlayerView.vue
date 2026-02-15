<script setup>
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Hls from 'hls.js'
import { fetchDetail, fetchDetailRecommendations, buildProxyUrl } from '../services/api'
import CoverImage from '../components/CoverImage.vue'
import { loadPlayerProgress, savePlayerProgress } from '../common/playerProgress'

const EPISODE_GROUP_SIZE = 50
const playerPanelHeightClass = 'h-220px md:h-480px'

const route = useRoute()
const router = useRouter()

const loading = ref(true)
const error = ref('')
const detail = ref(null)
const sources = ref([])
const activeSourceIndex = ref(0)
const activeEpisodeIndex = ref(0)
const activeEpisodeGroupIndex = ref(0)
const playUrl = ref('')
const rawPlayUrl = ref('')
const videoRef = ref(null)
const groupScrollerRef = ref(null)
const episodeScrollerRef = ref(null)
const synopsisTextRef = ref(null)
const relatedItems = ref([])
const relatedLoading = ref(false)
const relatedError = ref('')
const sourceLabelFallback = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII']
const currentProvider = computed(() => {
  const queryProvider = typeof route.query.provider === 'string' ? route.query.provider : ''
  return queryProvider || 'feifan'
})
const routeAnimeId = computed(() => String(route.params.id || '').trim())
let hls = null
let relatedRequestVersion = 0

function isM3u8(url) { return /\.m3u8/i.test(url) }
function isDirectVideo(url) { return /\.(mp4|webm|ogg|mkv)/i.test(url) }

const isPlaying = computed(() => !!playUrl.value || !!rawPlayUrl.value)
const hasResource = computed(() => {
  if (detail.value?.hasResource === false) return false
  return sources.value.length > 0
})
const resourceProviders = computed(() => {
  return Array.isArray(detail.value?.resourceProviders) ? detail.value.resourceProviders : []
})
const currentEpisodes = computed(() => {
  return sources.value[activeSourceIndex.value]?.episodes || []
})
const currentEpisodeName = computed(() => {
  return currentEpisodes.value[activeEpisodeIndex.value]?.title || ''
})
const synopsisExpanded = ref(false)
const synopsisOverflow = ref(false)
const synopsisText = computed(() => {
  const html = String(detail.value?.content || '')
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim()
})
const hasSynopsis = computed(() => Boolean(synopsisText.value))
const hasRelated = computed(() => relatedItems.value.length > 0 && !relatedLoading.value)
const overviewStats = computed(() => {
  const stats = []
  stats.push({
    key: 'resourceStatus',
    label: '资源状态',
    value: hasResource.value ? '有资源' : '暂无资源',
    valueClass: hasResource.value ? 'text-[var(--af-success)]' : 'text-[var(--af-danger)]',
  })
  if (sources.value.length) stats.push({ key: 'sourceCount', label: '播放源', value: `${sources.value.length} 条线路` })
  if (currentEpisodes.value.length) stats.push({ key: 'episodeCount', label: '集数', value: `${currentEpisodes.value.length} 集` })
  return stats
})
const baseFacts = computed(() => {
  const facts = []
  if (detail.value?.typeName) facts.push(detail.value.typeName)
  if (detail.value?.area) facts.push(detail.value.area)
  if (detail.value?.year) facts.push(String(detail.value.year))
  if (detail.value?.remarks) facts.push(detail.value.remarks)
  return facts
})
const creatorFacts = computed(() => {
  const facts = []
  if (detail.value?.director) facts.push(`导演：${detail.value.director}`)
  if (detail.value?.actor) facts.push(`声优：${detail.value.actor}`)
  return facts
})
const episodeGroups = computed(() => {
  const total = currentEpisodes.value.length
  if (total <= EPISODE_GROUP_SIZE) return []

  const groups = []
  for (let start = 0; start < total; start += EPISODE_GROUP_SIZE) {
    const end = Math.min(total, start + EPISODE_GROUP_SIZE) - 1
    groups.push({
      index: groups.length,
      start,
      end,
      label: `${start + 1}-${end + 1}`,
    })
  }

  return groups
})
const hasEpisodeGroups = computed(() => episodeGroups.value.length > 0)
const visibleEpisodes = computed(() => {
  const episodes = currentEpisodes.value
  if (!episodes.length) return []

  if (!hasEpisodeGroups.value) {
    return episodes.map((episode, globalIndex) => ({ episode, globalIndex }))
  }

  const group = episodeGroups.value[activeEpisodeGroupIndex.value] || episodeGroups.value[0]
  if (!group) return []

  return episodes
    .slice(group.start, group.end + 1)
    .map((episode, offset) => ({
      episode,
      globalIndex: group.start + offset,
    }))
})

function parseRouteIndex(value) {
  const target = Array.isArray(value) ? value[0] : value
  const number = Number(target)
  if (!Number.isInteger(number) || number < 0) return null
  return number
}

function formatEpisodeLabel(title, fallbackIndex) {
  const text = String(title || '').trim()
  const matched = text.match(/\d+(?:\.\d+)?/)

  if (matched && matched[0]) {
    const raw = matched[0]
    if (raw.includes('.')) return raw
    const normalized = Number(raw)
    return Number.isFinite(normalized) ? String(normalized) : raw
  }

  return String(fallbackIndex + 1)
}

function getSourceDisplayName(source, sourceIndex) {
  const displayName = String(source?.displayName || '').trim()
  if (displayName) return displayName

  const providerName = String(source?.providerName || '').trim()
  if (providerName) return providerName

  const sourceName = String(source?.name || '').trim()
  return sourceName || `播放${sourceLabelFallback[sourceIndex] || sourceIndex + 1}`
}

function getSelectionOrNull(sourceIndex, episodeIndex) {
  if (!Number.isInteger(sourceIndex) || sourceIndex < 0 || sourceIndex >= sources.value.length) {
    return null
  }

  const episodes = sources.value[sourceIndex]?.episodes || []
  if (!episodes.length) return null

  if (!Number.isInteger(episodeIndex) || episodeIndex < 0 || episodeIndex >= episodes.length) {
    return null
  }

  return {
    sourceIndex,
    episodeIndex,
  }
}

function resolveInitialSelection() {
  const hasExplicitQuery = Object.prototype.hasOwnProperty.call(route.query, 'sourceIndex')
    || Object.prototype.hasOwnProperty.call(route.query, 'episodeIndex')

  if (hasExplicitQuery) {
    const querySourceIndex = parseRouteIndex(route.query.sourceIndex) ?? 0
    const queryEpisodeIndex = parseRouteIndex(route.query.episodeIndex) ?? 0
    const querySelection = getSelectionOrNull(querySourceIndex, queryEpisodeIndex)
    if (querySelection) return querySelection
  }

  const progress = loadPlayerProgress({
    provider: currentProvider.value,
    id: routeAnimeId.value,
  })

  if (progress) {
    const progressSelection = getSelectionOrNull(progress.sourceIndex, progress.episodeIndex)
    if (progressSelection) return progressSelection
  }

  return getSelectionOrNull(0, 0)
}

function setEpisodeGroupForEpisode(episodeIndex) {
  if (!hasEpisodeGroups.value) {
    activeEpisodeGroupIndex.value = 0
    return
  }

  const maxGroupIndex = episodeGroups.value.length - 1
  const groupIndex = Math.floor(episodeIndex / EPISODE_GROUP_SIZE)
  activeEpisodeGroupIndex.value = Math.max(0, Math.min(maxGroupIndex, groupIndex))
}

async function loadDetail() {
  loading.value = true
  error.value = ''
  relatedItems.value = []
  relatedLoading.value = false
  relatedError.value = ''

  try {
    const data = await fetchDetail(routeAnimeId.value, currentProvider.value)
    detail.value = data.detail
    sources.value = data.detail?.sources || []
    void loadRelatedRecommendations()

    if (!sources.value.length) {
      activeSourceIndex.value = 0
      activeEpisodeIndex.value = 0
      activeEpisodeGroupIndex.value = 0
      destroyPlayer()
      playUrl.value = ''
      rawPlayUrl.value = ''
      return
    }

    const initialSelection = resolveInitialSelection()
    if (!initialSelection) return

    activeSourceIndex.value = initialSelection.sourceIndex
    activeEpisodeIndex.value = initialSelection.episodeIndex
    setEpisodeGroupForEpisode(initialSelection.episodeIndex)
    playEpisode(initialSelection.episodeIndex)
  } catch (e) {
    error.value = e.message || '加载失败'
  } finally {
    loading.value = false
  }
}

async function loadRelatedRecommendations() {
  const requestVersion = relatedRequestVersion + 1
  relatedRequestVersion = requestVersion

  const currentId = String(routeAnimeId.value || '').replace(/^bgm-/i, '').trim()
  if (!/^\d+$/.test(currentId)) {
    relatedLoading.value = false
    relatedError.value = ''
    relatedItems.value = []
    return
  }

  relatedLoading.value = true
  relatedError.value = ''

  try {
    const data = await fetchDetailRecommendations(routeAnimeId.value, currentProvider.value, 8)
    if (requestVersion !== relatedRequestVersion) return

    const items = Array.isArray(data?.items) ? data.items : []
    relatedItems.value = items
      .filter((item) => {
        const relatedId = String(item?.id || '').replace(/^bgm-/i, '').trim()
        return /^\d+$/.test(relatedId) && relatedId !== currentId
      })
      .slice(0, 8)
  } catch (e) {
    if (requestVersion !== relatedRequestVersion) return
    relatedError.value = e.message || '相关推荐加载失败'
    relatedItems.value = []
  } finally {
    if (requestVersion === relatedRequestVersion) {
      relatedLoading.value = false
    }
  }
}

function openRelatedPlayer(item) {
  const relatedId = String(item?.id || '').replace(/^bgm-/i, '').trim()
  if (!/^\d+$/.test(relatedId)) return

  router.push({
    name: 'player',
    params: { id: `bgm-${relatedId}` },
    query: { provider: currentProvider.value },
  })
}

function formatRelatedMeta(item) {
  if (item?.remarks) return String(item.remarks)
  const episodes = Number(item?.episodes || 0)
  return episodes > 0 ? `共${episodes}集` : ''
}

function selectSource(idx) {
  if (idx < 0 || idx >= sources.value.length) return
  activeSourceIndex.value = idx
  activeEpisodeGroupIndex.value = 0
  playEpisode(0)
}

function playEpisode(epIdx) {
  const ep = currentEpisodes.value[epIdx]
  if (!ep) return

  activeEpisodeIndex.value = epIdx
  setEpisodeGroupForEpisode(epIdx)

  destroyPlayer()
  const url = ep.playUrl

  savePlayerProgress({
    provider: currentProvider.value,
    id: routeAnimeId.value,
    sourceIndex: activeSourceIndex.value,
    episodeIndex: epIdx,
    title: detail.value?.title || '',
    cover: detail.value?.cover || '',
    episodeTitle: ep.title || '',
    lastEpisodeNumber: epIdx + 1,
  })

  syncEpisodeQuery(activeSourceIndex.value, epIdx)

  if (isM3u8(url)) {
    playUrl.value = buildProxyUrl(url)
    rawPlayUrl.value = ''
    setupHls()
  } else if (isDirectVideo(url)) {
    playUrl.value = url
    rawPlayUrl.value = ''
  } else {
    playUrl.value = ''
    rawPlayUrl.value = url
  }

  ensureActiveSelectionVisible()
}

function syncEpisodeQuery(sourceIndex, episodeIndex) {
  if (typeof window === 'undefined') return

  const url = new URL(window.location.href)
  url.searchParams.set('sourceIndex', String(sourceIndex))
  url.searchParams.set('episodeIndex', String(episodeIndex))
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
}

function ensureActiveSelectionVisible() {
  nextTick(() => {
    if (groupScrollerRef.value) {
      const activeGroup = groupScrollerRef.value.querySelector('button[data-active-group="1"]')
      if (activeGroup) {
        activeGroup.scrollIntoView({
          block: 'nearest',
          inline: 'center',
          behavior: 'auto',
        })
      }
    }

    if (episodeScrollerRef.value) {
      const activeEpisode = episodeScrollerRef.value.querySelector('button[data-active-episode="1"]')
      if (activeEpisode) {
        activeEpisode.scrollIntoView({
          block: 'nearest',
          inline: 'nearest',
          behavior: 'auto',
        })
      }
    }
  })
}

function selectEpisodeGroup(groupIndex) {
  if (!Number.isInteger(groupIndex)) return
  if (groupIndex < 0 || groupIndex >= episodeGroups.value.length) return
  activeEpisodeGroupIndex.value = groupIndex
  ensureActiveSelectionVisible()
}

function updateSynopsisOverflow() {
  const el = synopsisTextRef.value
  if (!el || !hasSynopsis.value) {
    synopsisOverflow.value = false
    return
  }

  const wasExpanded = synopsisExpanded.value
  if (wasExpanded) {
    el.classList.add('synopsis-clamp')
  }

  synopsisOverflow.value = el.scrollHeight - el.clientHeight > 1

  if (wasExpanded) {
    el.classList.remove('synopsis-clamp')
  }
}

function toggleSynopsis() {
  synopsisExpanded.value = !synopsisExpanded.value
}

function setupHls() {
  if (!videoRef.value || !playUrl.value) return

  if (Hls.isSupported()) {
    hls = new Hls()
    hls.loadSource(playUrl.value)
    hls.attachMedia(videoRef.value)
    hls.on(Hls.Events.MANIFEST_PARSED, () => videoRef.value?.play())
  } else if (videoRef.value.canPlayType('application/vnd.apple.mpegurl')) {
    videoRef.value.src = playUrl.value
    videoRef.value.play()
  }
}

function destroyPlayer() {
  if (hls) {
    hls.destroy()
    hls = null
  }
}

watch(videoRef, (el) => {
  if (el && playUrl.value && isM3u8(playUrl.value)) setupHls()
})

watch(() => currentEpisodes.value.length, () => {
  if (!hasEpisodeGroups.value) {
    activeEpisodeGroupIndex.value = 0
    return
  }

  const maxGroupIndex = episodeGroups.value.length - 1
  if (activeEpisodeGroupIndex.value > maxGroupIndex) {
    activeEpisodeGroupIndex.value = maxGroupIndex
  }
})

watch(() => [route.params.id, route.query.provider], () => {
  relatedRequestVersion += 1
  relatedItems.value = []
  relatedLoading.value = false
  relatedError.value = ''
  destroyPlayer()
  playUrl.value = ''
  rawPlayUrl.value = ''
  activeSourceIndex.value = 0
  activeEpisodeIndex.value = 0
  activeEpisodeGroupIndex.value = 0
  loadDetail()
}, { immediate: true })

watch(() => detail.value?.content, () => {
  synopsisExpanded.value = false
  nextTick(() => {
    updateSynopsisOverflow()
  })
})

watch(() => synopsisExpanded.value, () => {
  nextTick(() => {
    updateSynopsisOverflow()
  })
})

onMounted(() => {
  window.addEventListener('resize', updateSynopsisOverflow)
})

onUnmounted(() => {
  window.removeEventListener('resize', updateSynopsisOverflow)
  destroyPlayer()
})
</script>

<template>
  <div class="container-base py-5 text-14px text-[var(--af-text-sub)]">
    <div v-if="loading" class="text-center p-10 text-[var(--af-text-sub)]">加载中...</div>
    <div v-else-if="error" class="text-center p-5 text-[var(--af-danger)]">{{ error }}</div>

    <template v-else-if="detail">
      <nav class="text-13px text-[var(--af-text-sub)] mb-4">
        <RouterLink :to="{ name: 'home', query: { provider: currentProvider } }" class="hover:text-[var(--af-brand)]">首页</RouterLink>
        <span class="mx-1.5">></span>
        <span v-if="detail.area">
          <RouterLink :to="{ name: 'category', params: { type: 'all' }, query: { provider: currentProvider } }" class="hover:text-[var(--af-brand)]">{{ detail.area }}
          </RouterLink>
          <span class="mx-1.5">></span>
        </span>
        <span>{{ detail.title }}</span>
      </nav>
      <div class="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">
        合规提醒：播放器仅用于学习演示。请仅播放你有合法权利访问的内容，严禁用于侵权或违法场景。
      </div>

      <div v-if="hasResource" class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-4 items-start mb-4">
        <div class="bg-[var(--ink1)] rounded overflow-hidden" :class="playerPanelHeightClass">
          <video
            v-if="playUrl && !rawPlayUrl"
            ref="videoRef"
            class="w-full h-full block border-none bg-black"
            controls
            :src="isM3u8(playUrl) ? undefined : playUrl"
          />
          <iframe
            v-else-if="rawPlayUrl"
            :src="rawPlayUrl"
            title="External Player"
            allowfullscreen
            allow="fullscreen; autoplay; encrypted-media"
            referrerpolicy="no-referrer-when-downgrade"
            sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-presentation"
            class="w-full h-full block border-none"
          />
        </div>

        <div class="min-w-0 flex flex-col gap-3">
          <div class="flex flex-col min-h-0 max-h-220px md:max-h-480px overflow-hidden bg-transparent border-none shadow-none [background-image:none]">
            <div class="episode-scroll-hide flex border-b-2 border-[var(--af-border-soft-20)] overflow-x-auto shrink-0">
              <button
                v-for="(source, si) in sources"
                :key="si"
                class="py-2.5 px-4 text-13px text-[var(--af-text-sub)] cursor-pointer border-b-2 border-transparent whitespace-nowrap transition -mb-2px hover:text-[var(--af-text-main)]"
                :class="{ 'border-[var(--af-brand)] text-white font-700': activeSourceIndex === si }"
                @click="selectSource(si)"
              >
                {{ getSourceDisplayName(source, si) }}
              </button>
            </div>

            <div v-if="hasEpisodeGroups" ref="groupScrollerRef" class="episode-scroll-hide px-3 py-2 border-b border-[var(--af-border-soft-20)] flex gap-2 overflow-x-auto shrink-0">
              <button
                v-for="group in episodeGroups"
                :key="group.index"
                :data-group-index="group.index"
                :data-active-group="activeEpisodeGroupIndex === group.index ? '1' : null"
                class="px-2.5 py-1 text-12px rounded border border-[var(--af-border-soft-20)] text-[var(--af-text-sub)] whitespace-nowrap transition hover:(border-[var(--af-brand)] text-[var(--af-brand)])"
                :class="{ 'border-[var(--af-brand)] text-[var(--af-header-text)] bg-[var(--af-brand-soft)]': activeEpisodeGroupIndex === group.index }"
                @click="selectEpisodeGroup(group.index)"
              >
                {{ group.label }}
              </button>
            </div>

            <div ref="episodeScrollerRef" class="episode-scroll-hide flex-1 min-h-0 overflow-y-auto px-2.5 pt-2.5 pb-2.5">
              <div class="grid w-full content-start grid-cols-5 gap-2.5">
                <button
                  v-for="item in visibleEpisodes"
                  :key="item.globalIndex"
                  :data-episode-index="item.globalIndex"
                  :data-active-episode="activeEpisodeIndex === item.globalIndex && isPlaying ? '1' : null"
                  class="h-10 px-1 rounded-lg border border-[var(--af-border-soft-24)] bg-[var(--af-bg-layer-1)] text-12px font-600 text-[var(--af-text-brand-soft)] text-center cursor-pointer transition hover:(border-[var(--af-border-soft-46)] bg-[var(--af-bg-layer-2)] text-[var(--af-text-main)])"
                  :class="{ 'border-[var(--af-brand)] bg-[var(--af-brand)] text-[var(--af-header-text)] shadow-md': activeEpisodeIndex === item.globalIndex && isPlaying }"
                  @click="playEpisode(item.globalIndex)"
                >
                  {{ formatEpisodeLabel(item.episode.title, item.globalIndex) }}
                </button>
              </div>
            </div>
          </div>

        </div>
      </div>

      <div v-else class="mb-4 p-5 text-14px text-[var(--af-text-sub)] bg-transparent border-none shadow-none [background-image:none]">
        当前番剧在已配置资源路线中暂未匹配到可播放线路。
      </div>

      <div class="grid grid-cols-1 gap-4" :class="{ 'lg:grid-cols-[minmax(0,1fr)_340px]': hasResource }">
        <div class="min-w-0">
          <div v-if="hasResource && isPlaying" class="mb-4 text-14px text-[var(--af-text-sub)]">
            正在播放: {{ detail.title }} — {{ currentEpisodeName }}
          </div>

          <div class="min-w-0 py-5 pr-5 pl-0 flex gap-5 flex-col md:flex-row items-center md:items-start text-center md:text-left bg-transparent border-none shadow-none [background-image:none]">
            <div class="w-160px h-213px md:w-200px md:h-267px shrink-0">
              <CoverImage
                :src="detail.cover"
                :alt="detail.title"
                :eager="true"
                wrapper-class="w-full h-full rounded"
                img-class="w-full h-full object-cover block"
              />
            </div>
            <div class="flex-1 min-w-0">
              <div class="mb-3">
                <div class="flex items-start justify-center md:justify-between gap-2.5">
                  <h1 class="min-w-0 m-0 text-18px md:text-22px font-bold text-[var(--af-header-text)]">{{ detail.title }}</h1>
                  <div
                    v-if="detail.score && detail.score !== '0'"
                    class="shrink-0 flex items-end gap-1.5 text-left"
                  >
                    <span class="text-32px leading-none font-700 text-[var(--af-brand)]">{{ detail.score }}</span>
                    <span class="text-20px leading-none text-[var(--af-brand)] mb-0.5">分</span>
                  </div>
                </div>
                <a
                  v-if="detail.bangumiUrl"
                  :href="detail.bangumiUrl"
                  target="_blank"
                  rel="noreferrer noopener"
                  class="inline-flex mt-2 text-12px text-[var(--af-brand)] hover:underline"
                >
                  查看 Bangumi 条目
                </a>
              </div>
              <div class="flex flex-wrap items-center gap-y-1 gap-x-3 md:gap-x-4 text-13px text-[var(--af-text-sub)] mb-2">
                <div
                  v-for="item in overviewStats"
                  :key="item.key"
                  class="flex items-center gap-1.5"
                >
                  <span>{{ item.label }}</span>
                  <span :class="item.valueClass || 'text-[var(--af-text-main)]'">{{ item.value }}</span>
                </div>
              </div>
              <div class="text-13px leading-relaxed text-[var(--af-text-sub)] text-left">
                <div v-if="baseFacts.length" class="mb-1">
                  <span
                    v-for="(fact, index) in baseFacts"
                    :key="`${fact}-${index}`"
                    class="inline"
                  >
                    <span v-if="index" class="px-1.5">/</span>
                    <span class="text-[var(--af-text-main)]">{{ fact }}</span>
                  </span>
                </div>
                <div v-if="creatorFacts.length" class="mb-1 truncate">{{ creatorFacts.join('  ·  ') }}</div>
                <div v-if="detail.updateTime" class="mb-1">
                  <span>更新时间：</span>
                  <span class="text-[var(--af-text-main)]">{{ detail.updateTime }}</span>
                </div>
                <div v-if="hasSynopsis" class="mt-2">
                  <div class="text-[var(--af-text-main)] font-600 mb-1">简介：</div>
                  <p
                    ref="synopsisTextRef"
                    class="m-0 text-[var(--af-text-sub)] leading-relaxed break-words whitespace-normal"
                    :class="{ 'synopsis-clamp': !synopsisExpanded }"
                  >
                    {{ synopsisText }}
                  </p>
                  <button
                    v-if="synopsisOverflow"
                    type="button"
                    class="mt-1 p-0 border-none bg-transparent text-[var(--af-brand)] cursor-pointer hover:underline"
                    @click="toggleSynopsis"
                  >
                    {{ synopsisExpanded ? '收起' : '展开' }}
                  </button>
                </div>
              </div>
              <div v-if="resourceProviders.length" class="mt-3 flex flex-wrap gap-1.5 justify-center md:justify-start">
                <span
                  v-for="provider in resourceProviders"
                  :key="provider.id"
                  class="text-11px px-1.5 py-0.5 rounded-sm bg-[var(--af-success-soft)] text-[var(--af-success)]"
                >
                  {{ provider.name }}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div v-if="hasResource" class="min-w-0">
          <template v-if="hasRelated">
            <h3 class="m-0 mb-3 text-20px text-[var(--af-header-text)] font-700">相关推荐</h3>
            <div class="flex flex-col gap-2.5">
              <button
                v-for="item in relatedItems"
                :key="`related-${item.id}`"
                type="button"
                class="w-full p-0 border-none bg-transparent text-left cursor-pointer"
                @click="openRelatedPlayer(item)"
              >
                <div class="flex items-center gap-3">
                  <div class="w-16 h-21 shrink-0 rounded overflow-hidden bg-[var(--af-bg-layer-2)]">
                    <CoverImage
                      :src="item.cover"
                      :alt="item.title"
                      wrapper-class="w-full h-full"
                      img-class="w-full h-full object-cover block"
                    />
                  </div>
                  <div class="flex-1 min-w-0">
                    <p class="m-0 text-18px text-[var(--af-header-text)] line-clamp-1">{{ item.title }}</p>
                    <div class="mt-1 text-13px text-[var(--af-text-sub)] flex flex-wrap gap-x-3 gap-y-1">
                      <span v-if="formatRelatedMeta(item)">{{ formatRelatedMeta(item) }}</span>
                      <span v-if="item.updateTime">{{ item.updateTime }}</span>
                      <span v-if="item.relation">{{ item.relation }}</span>
                    </div>
                  </div>
                  <div v-if="item.score && item.score !== '0'" class="shrink-0 text-[var(--af-brand)] text-18px">★{{ item.score }}</div>
                </div>
              </button>
            </div>
          </template>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.episode-scroll-hide {
  -ms-overflow-style: none;
  scrollbar-width: none;
  scrollbar-gutter: auto;
}

.episode-scroll-hide::-webkit-scrollbar {
  display: none;
  width: 0;
  height: 0;
}

.synopsis-clamp {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
</style>
