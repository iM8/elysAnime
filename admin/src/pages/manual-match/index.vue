<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import PageHeading from '@/components/PageHeading.vue'
import StatusPill from '@/components/StatusPill.vue'
import {
  fetchContentList,
  fetchResourceApis,
  manualBindResourceCandidate,
  manualSearchResourceCandidates,
} from '@/services/api'
import { getErrorMessage } from '@/utils/error'

const router = useRouter()

const loadingApis = ref(false)
const searchingContent = ref(false)
const searchingCandidates = ref(false)
const bindingKey = ref('')
const error = ref('')
const successTip = ref('')

const contentKeyword = ref('')
const contentRows = ref([])
const selectedAnime = ref(null)

const apiRows = ref([])
const selectedApiIds = ref([])

const manualKeyword = ref('')
const resultLimit = ref(80)
const searchKeywords = ref([])
const totalFound = ref(0)
const candidates = ref([])
const apiDiagnostics = ref([])
const deepSearchTriggered = ref(false)
const selectedCoverBroken = ref(false)
const brokenCandidateCoverKeys = ref(new Set())

const enabledApis = computed(() => apiRows.value.filter(item => item.enabled))
const allApisSelected = computed(() => {
  const enabledIds = enabledApis.value.map(item => item.id)
  if (!enabledIds.length) return false
  return enabledIds.every(id => selectedApiIds.value.includes(id))
})

function syncSelectedApis() {
  const enabledIdSet = new Set(enabledApis.value.map(item => item.id))
  selectedApiIds.value = selectedApiIds.value.filter(id => enabledIdSet.has(id))

  if (!selectedApiIds.value.length && enabledApis.value.length) {
    selectedApiIds.value = enabledApis.value.map(item => item.id)
  }
}

function formatDate(value) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleString('zh-CN', { hour12: false })
}

function pickAnime(row) {
  selectedAnime.value = row
  selectedCoverBroken.value = false
  brokenCandidateCoverKeys.value = new Set()
  error.value = ''
  successTip.value = ''
  candidates.value = []
  totalFound.value = 0
  searchKeywords.value = []
  apiDiagnostics.value = []
  deepSearchTriggered.value = false
}

function getCandidateKey(row) {
  const apiId = String(row?.apiId || '').trim()
  const vodId = String(row?.vodId || '').trim()
  return `${apiId}:${vodId}`
}

function canShowCandidateCover(row) {
  const cover = String(row?.cover || '').trim()
  if (!cover) return false
  return !brokenCandidateCoverKeys.value.has(getCandidateKey(row))
}

function markCandidateCoverBroken(row) {
  const key = getCandidateKey(row)
  if (!key) return
  const next = new Set(brokenCandidateCoverKeys.value)
  next.add(key)
  brokenCandidateCoverKeys.value = next
}

function toggleAllApis(checked) {
  if (checked) {
    selectedApiIds.value = enabledApis.value.map(item => item.id)
    return
  }

  selectedApiIds.value = []
}

function toggleApi(id) {
  if (!id) return
  const index = selectedApiIds.value.indexOf(id)
  if (index >= 0) {
    selectedApiIds.value.splice(index, 1)
  } else {
    selectedApiIds.value.push(id)
  }
}

async function loadApis() {
  loadingApis.value = true
  error.value = ''

  try {
    const data = await fetchResourceApis({ page: 1, pageSize: 200, enabled: true })
    apiRows.value = Array.isArray(data?.items) ? data.items : []
    syncSelectedApis()
  } catch (e) {
    error.value = getErrorMessage(e, '资源API加载失败')
  } finally {
    loadingApis.value = false
  }
}

async function searchContent() {
  const keyword = String(contentKeyword.value || '').trim()
  if (!keyword) {
    error.value = '请先输入标题、Bangumi ID 或内容ID'
    return
  }

  searchingContent.value = true
  error.value = ''
  successTip.value = ''

  try {
    const data = await fetchContentList({
      page: 1,
      pageSize: 20,
      keyword,
      scope: 'ALL',
    })

    contentRows.value = Array.isArray(data?.items) ? data.items : []
  } catch (e) {
    error.value = getErrorMessage(e, '内容检索失败')
  } finally {
    searchingContent.value = false
  }
}

async function runManualSearch() {
  if (!selectedAnime.value?.id) {
    error.value = '请先选择要手动检索的内容'
    return
  }

  if (!selectedApiIds.value.length) {
    error.value = '请至少选择一个资源API'
    return
  }

  searchingCandidates.value = true
  error.value = ''
  successTip.value = ''

  try {
    const data = await manualSearchResourceCandidates({
      animeId: selectedAnime.value.id,
      apiIds: selectedApiIds.value,
      keyword: manualKeyword.value,
      limit: Math.max(10, Math.min(200, Number(resultLimit.value) || 80)),
    })

    selectedAnime.value = {
      ...selectedAnime.value,
      ...(data?.anime || {}),
    }
    selectedCoverBroken.value = false
    brokenCandidateCoverKeys.value = new Set()

    candidates.value = Array.isArray(data?.items) ? data.items : []
    searchKeywords.value = Array.isArray(data?.keywords) ? data.keywords : []
    totalFound.value = Math.max(0, Number(data?.totalFound) || 0)
    apiDiagnostics.value = Array.isArray(data?.apiDiagnostics) ? data.apiDiagnostics : []
    deepSearchTriggered.value = data?.deepSearchTriggered === true
  } catch (e) {
    error.value = getErrorMessage(e, '手动检索失败')
  } finally {
    searchingCandidates.value = false
  }
}

async function bindCandidate(row) {
  const anime = selectedAnime.value
  if (!anime?.id || !row?.apiId || !row?.vodId) return

  const confirmed = window.confirm(`确认绑定该候选资源？\n内容：${anime.title || anime.id}\n资源站：${row.apiName}\nvodId：${row.vodId}`)
  if (!confirmed) return

  const key = `${row.apiId}:${row.vodId}`
  bindingKey.value = key
  error.value = ''
  successTip.value = ''

  try {
    const data = await manualBindResourceCandidate({
      animeId: anime.id,
      apiId: row.apiId,
      vodId: row.vodId,
      score: row.score,
    })

    selectedAnime.value = {
      ...selectedAnime.value,
      hasResource: true,
      resourceStatus: 'READY',
    }

    contentRows.value = contentRows.value.map((item) => {
      if (item.id !== anime.id) return item
      return {
        ...item,
        hasResource: true,
        resourceStatus: 'READY',
      }
    })

    successTip.value = `绑定成功：${data.apiName} / ${data.title || data.vodId}（线路 ${data.sourceCount}）`
  } catch (e) {
    error.value = getErrorMessage(e, '绑定失败')
  } finally {
    bindingKey.value = ''
  }
}

function openContentDetail() {
  if (!selectedAnime.value?.id) return
  router.push(`/content-management/${selectedAnime.value.id}`)
}

onMounted(loadApis)
</script>

<template>
  <section>
    <PageHeading title="手动检索" subtitle="当自动匹配结果不理想时，人工检索并确认绑定资源。" />
    <p class="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">
      合规提醒：手动检索与绑定前请确认目标内容具备合法授权。请勿接入或传播未授权版权内容。
    </p>

    <p v-if="error" class="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-danger">
      {{ error }}
    </p>
    <p v-else-if="successTip" class="mb-4 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
      {{ successTip }}
    </p>

    <section class="af-card mb-4 p-4">
      <h3 class="mb-3 mt-0 text-base text-ink">1) 选择内容</h3>

      <div class="mb-3 flex flex-wrap gap-2">
        <input
          v-model="contentKeyword"
          class="af-input min-w-260px flex-1"
          placeholder="输入标题 / Bangumi ID / 内容ID"
          @keydown.enter.prevent="searchContent"
        />
        <button class="af-btn-ghost" type="button" :disabled="searchingContent" @click="searchContent">
          {{ searchingContent ? '检索中...' : '检索内容' }}
        </button>
      </div>

      <div class="table-wrap">
        <table class="af-table min-w-760px">
          <thead>
            <tr>
              <th>内容ID</th>
              <th>标题</th>
              <th>Bangumi ID</th>
              <th>资源状态</th>
              <th>最近匹配</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in contentRows" :key="row.id">
              <td>{{ row.id }}</td>
              <td>{{ row.title || '-' }}</td>
              <td>{{ row.bangumiId || '-' }}</td>
              <td><StatusPill :value="row.resourceStatus" /></td>
              <td>{{ formatDate(row.lastMatchAt) }}</td>
              <td>
                <button class="af-btn-ghost !px-2 !py-1 !text-xs" type="button" @click="pickAnime(row)">
                  {{ selectedAnime?.id === row.id ? '已选择' : '选择' }}
                </button>
              </td>
            </tr>
            <tr v-if="!contentRows.length">
              <td colspan="6" class="text-center text-sm text-muted">暂无内容，请先输入关键词检索。</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-if="selectedAnime" class="mt-3 rounded-lg border border-line bg-slate-50 p-3 text-sm">
        <div class="grid gap-3 md:grid-cols-[96px_1fr]">
          <div class="h-132px w-96px overflow-hidden rounded-lg border border-line bg-slate-100">
            <img
              v-if="selectedAnime.cover && !selectedCoverBroken"
              :src="selectedAnime.cover"
              :alt="selectedAnime.title || '内容封面'"
              class="h-full w-full object-cover"
              loading="lazy"
              @error="selectedCoverBroken = true"
            >
            <div v-else class="flex h-full items-center justify-center text-xs text-muted">
              暂无封面
            </div>
          </div>

          <div>
            <div class="mb-2 flex flex-wrap items-center gap-2">
              <strong class="text-ink">已选内容：{{ selectedAnime.title || selectedAnime.id }}</strong>
              <StatusPill :value="selectedAnime.resourceStatus" />
            </div>
            <div class="grid gap-1 text-xs text-muted md:grid-cols-2">
              <div>内容ID：{{ selectedAnime.id }}</div>
              <div>Bangumi ID：{{ selectedAnime.bangumiId || '-' }}</div>
              <div>原始标题：{{ selectedAnime.originalTitle || '-' }}</div>
              <div>别名数：{{ (selectedAnime.aliases || []).length }}</div>
            </div>
            <div class="mt-2">
              <button class="af-btn-ghost !px-2 !py-1 !text-xs" type="button" @click="openContentDetail">
                打开内容编辑页
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="af-card mb-4 p-4">
      <h3 class="mb-3 mt-0 text-base text-ink">2) 手动检索</h3>

      <div class="mb-3 rounded-lg border border-line bg-slate-50 p-3">
        <div class="mb-2 flex flex-wrap items-center gap-2 text-sm">
          <label class="inline-flex items-center gap-1.5">
            <input :checked="allApisSelected" type="checkbox" @change="toggleAllApis($event.target.checked)">
            全选启用 API
          </label>
          <span class="text-muted">已选 {{ selectedApiIds.length }} / {{ enabledApis.length }}</span>
          <button class="af-btn-ghost !px-2 !py-1 !text-xs" type="button" :disabled="loadingApis" @click="loadApis">
            {{ loadingApis ? '刷新中...' : '刷新 API' }}
          </button>
        </div>

        <div class="flex flex-wrap gap-2">
          <label
            v-for="api in enabledApis"
            :key="api.id"
            class="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-2 py-1 text-xs text-ink"
          >
            <input
              type="checkbox"
              :checked="selectedApiIds.includes(api.id)"
              @change="toggleApi(api.id)"
            >
            {{ api.name }}
          </label>
        </div>
      </div>

      <div class="grid gap-2 md:grid-cols-[1fr_120px_auto]">
        <input
          v-model="manualKeyword"
          class="af-input"
          placeholder="可选：手工关键词（可填多个，用 /、，, 分隔）"
        />
        <input v-model.number="resultLimit" class="af-input" min="10" max="200" type="number" />
        <button class="af-btn" type="button" :disabled="searchingCandidates" @click="runManualSearch">
          {{ searchingCandidates ? '检索中...' : '开始手动检索' }}
        </button>
      </div>
    </section>

    <section class="af-card p-4">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 class="m-0 text-base text-ink">3) 候选结果</h3>
        <div class="text-xs text-muted">共命中 {{ totalFound }} 条，当前展示 {{ candidates.length }} 条</div>
      </div>

      <p v-if="searchKeywords.length" class="mb-3 text-xs text-muted">
        本次关键词：{{ searchKeywords.join(' / ') }}
      </p>

      <p v-if="deepSearchTriggered" class="mb-3 text-xs text-amber-600">
        首轮未命中，已自动执行深度检索（最多 3 页）。
      </p>



      <p v-if="searchingCandidates" class="text-sm text-muted">正在检索候选资源...</p>

      <p v-else-if="!candidates.length" class="text-sm text-muted">暂无候选结果。</p>

      <div v-else class="grid gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
        <article
          v-for="row in candidates"
          :key="getCandidateKey(row)"
          class="flex h-full flex-col rounded-card border border-line bg-white p-3 transition hover:border-brand hover:shadow-card"
        >
          <div class="relative mb-3 h-44 w-full overflow-hidden rounded-lg border border-line bg-slate-100">
            <img
              v-if="canShowCandidateCover(row)"
              :src="row.cover"
              :alt="row.title || '候选封面'"
              class="h-full w-full object-cover"
              loading="lazy"
              @error="markCandidateCoverBroken(row)"
            />
            <div v-else class="flex h-full items-center justify-center text-xs text-muted">
              暂无封面
            </div>

            <div class="absolute left-2 right-2 top-2 flex items-start justify-between gap-2">
              <span class="af-tag info">{{ row.apiName || '-' }}</span>
              <span class="af-tag info">分数 {{ row.score ?? '-' }}</span>
            </div>
          </div>

          <h4 class="mb-2 mt-0 break-words text-sm leading-5 text-ink">{{ row.title || '-' }}</h4>
          <p class="mb-2 line-clamp-2 text-xs text-muted">{{ row.remarks || '暂无备注' }}</p>

          <div class="grid gap-1.5 text-xs text-muted">
            <div>类型：<strong class="text-ink">{{ row.typeName || '-' }}</strong></div>
            <div>vodId：<strong class="text-ink">{{ row.vodId || '-' }}</strong></div>
            <div>命中关键词：<strong class="text-ink">{{ row.keyword || '-' }}</strong></div>
          </div>

          <div class="mt-auto border-t border-line pt-2">
            <button
              class="af-btn-ghost w-full !px-2 !py-1.5 !text-xs"
              type="button"
              :disabled="bindingKey === getCandidateKey(row)"
              @click="bindCandidate(row)"
            >
              {{ bindingKey === getCandidateKey(row) ? '绑定中...' : '确认绑定' }}
            </button>
          </div>
        </article>
      </div>
    </section>
  </section>
</template>
