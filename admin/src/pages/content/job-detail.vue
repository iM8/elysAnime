<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PageHeading from '@/components/PageHeading.vue'
import StatusPill from '@/components/StatusPill.vue'
import {
  batchMatchResources,
  fetchContentList,
  fetchIngestJobDetail,
  fetchIngestJobItems,
  fetchResourceApis,
  matchResourceSingle,
} from '@/services/api'
import { getErrorMessage } from '@/utils/error'
import { getStatusText } from '@/utils/status'

const route = useRoute()
const router = useRouter()
const CONTENT_PAGE_SIZE = 100

const job = ref(null)
const loadingJob = ref(false)
const loadingContent = ref(false)
const matchingBatch = ref(false)
const matchingId = ref('')
const error = ref('')
const successTip = ref('')
const rows = ref([])
const selected = ref([])
const apiRows = ref([])
const jobItems = ref([])
let pollingTimer = null

const filters = ref({
  keyword: '',
  workflowStatus: '',
  hasResource: '',
  resourceStatus: '',
})

const allSelected = computed(() => rows.value.length > 0 && selected.value.length === rows.value.length)
const enabledApiIds = computed(() => apiRows.value.filter(row => row.enabled).map(row => row.id))
const jobId = computed(() => String(route.params.jobId || '').trim())
const failedItems = computed(() => jobItems.value.filter(item => item.status === 'FAILED'))

function formatDate(value) {
  if (!value) return '-'

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleString('zh-CN', { hour12: false })
}

function getPendingCount(targetJob) {
  const total = Number(targetJob?.totalItems) || 0
  const completed = Number(targetJob?.completedItems) || 0
  return Math.max(0, total - completed)
}

function formatSeasonLabel(value) {
  const month = String(value || '').trim()
  if (!month) return ''
  return `${month}月`
}

function getSourceSummary(targetJob) {
  const payload = targetJob?.sourcePayload || {}
  const mode = String(targetJob?.mode || '').toUpperCase()

  if (mode === 'IDS') {
    const count = Array.isArray(payload.ids) ? payload.ids.length : 0
    return `ID 定向采集 · ${count} 条`
  }

  if (mode === 'KEYWORD') {
    return `关键词：${payload.keyword || '-'} · 数量：${payload.limit || '-'} 条`
  }

  if (mode === 'YEAR') {
    return `年份：${payload.year || '-'} · 数量：${payload.limit || '-'} 条`
  }

  if (mode === 'RECENT') {
    return `最近更新 · 数量：${payload.limit || '-'} 条`
  }

  if (mode === 'REGION') {
    const suffix = []
    if (String(payload.area || '') === '日本') {
      if (payload.year) suffix.push(`年份：${payload.year}`)
      if (payload.season) suffix.push(`季番：${formatSeasonLabel(payload.season)}`)
    }
    const extraText = suffix.length ? ` · ${suffix.join(' · ')}` : ''
    return `区域：${payload.area || '-'}${extraText} · 数量：${payload.limit || '-'} 条`
  }

  return `页码：${payload.startPage || '-'}-${payload.endPage || '-'} · 上限：${payload.limit || '不限'}`
}

function toggleSelected(id) {
  const index = selected.value.indexOf(id)
  if (index >= 0) {
    selected.value.splice(index, 1)
  } else {
    selected.value.push(id)
  }
}

function toggleSelectAll(checked) {
  selected.value = checked ? rows.value.map(row => row.id) : []
}

function syncSelection() {
  const idSet = new Set(rows.value.map(row => row.id))
  selected.value = selected.value.filter(id => idSet.has(id))
}

async function loadJobData({ silent = false } = {}) {
  if (!jobId.value) return

  if (!silent) loadingJob.value = true
  try {
    const [jobData, itemsData, apiData] = await Promise.all([
      fetchIngestJobDetail(jobId.value),
      fetchIngestJobItems(jobId.value, { page: 1, pageSize: 300 }),
      fetchResourceApis({ page: 1, pageSize: 200, enabled: true }),
    ])

    job.value = jobData
    jobItems.value = itemsData.items || []
    apiRows.value = apiData.items || []
  } catch (e) {
    error.value = getErrorMessage(e, '采集任务详情加载失败')
  } finally {
    if (!silent) loadingJob.value = false
  }
}

async function loadContent({ silent = false } = {}) {
  if (!jobId.value) return

  if (!silent) loadingContent.value = true
  try {
    const query = {
      pageSize: CONTENT_PAGE_SIZE,
      ...filters.value,
      ingestJobId: jobId.value,
      scope: 'JOB',
    }

    const firstPage = await fetchContentList({
      page: 1,
      ...query,
    })
    const pageCount = Math.max(1, Number(firstPage?.pageCount) || 1)
    const merged = Array.isArray(firstPage?.items) ? [...firstPage.items] : []

    for (let page = 2; page <= pageCount; page += 1) {
      const pageData = await fetchContentList({
        page,
        ...query,
      })
      const items = Array.isArray(pageData?.items) ? pageData.items : []
      merged.push(...items)
    }

    // Multiple page requests can overlap on moving datasets; keep one row per content id.
    const uniqueRows = new Map()
    merged.forEach((item) => {
      if (!item?.id) return
      if (uniqueRows.has(item.id)) return
      uniqueRows.set(item.id, item)
    })
    rows.value = [...uniqueRows.values()]
    syncSelection()
  } catch (e) {
    error.value = getErrorMessage(e, '任务内容加载失败')
  } finally {
    if (!silent) loadingContent.value = false
  }
}

async function refreshAll() {
  error.value = ''
  successTip.value = ''
  await Promise.all([
    loadJobData(),
    loadContent(),
  ])
}

async function runBatchMatch() {
  if (!selected.value.length) return

  matchingBatch.value = true
  error.value = ''
  successTip.value = ''

  try {
    await batchMatchResources(selected.value, enabledApiIds.value)
    successTip.value = `已提交 ${selected.value.length} 条内容的批量检索任务。`
    selected.value = []
    await loadContent()
  } catch (e) {
    error.value = getErrorMessage(e, '批量检索失败')
  } finally {
    matchingBatch.value = false
  }
}

async function runSingleMatch(id) {
  matchingId.value = id
  error.value = ''
  successTip.value = ''

  try {
    await matchResourceSingle(id, enabledApiIds.value)
    successTip.value = '单条检索任务已提交。'
    await loadContent()
  } catch (e) {
    error.value = getErrorMessage(e, '单条检索失败')
  } finally {
    matchingId.value = ''
  }
}

function openContentManagement() {
  if (!jobId.value) return
  router.push({
    path: '/content-management',
    query: {
      ingestJobId: jobId.value,
      hasResource: 'true',
      resourceStatus: 'READY',
    },
  })
}

function stopPolling() {
  if (!pollingTimer) return
  clearInterval(pollingTimer)
  pollingTimer = null
}

function startPolling() {
  if (pollingTimer) return
  pollingTimer = setInterval(() => {
    Promise.all([
      loadJobData({ silent: true }),
      loadContent({ silent: true }),
    ])
  }, 5000)
}

watch(jobId, async () => {
  selected.value = []
  await refreshAll()
}, { immediate: true })

watch(() => job.value?.status, (status) => {
  if (['PENDING', 'RUNNING'].includes(String(status || ''))) {
    startPolling()
  } else {
    stopPolling()
  }
}, { immediate: true })

onBeforeUnmount(stopPolling)
</script>

<template>
  <section>
    <PageHeading title="采集任务详情" subtitle="采集完成后先在此执行资源检索（单条/批量），匹配成功后再进入内容管理编辑发布。" />

    <p v-if="error" class="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-danger">
      {{ error }}
    </p>
    <p v-else-if="successTip" class="mb-4 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
      {{ successTip }}
    </p>

    <section class="af-card mb-4 p-4">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div class="inline-flex items-center gap-2">
          <button class="af-btn-ghost" type="button" @click="router.push('/content')">返回采集库</button>
          <button class="af-btn-ghost" type="button" @click="refreshAll">刷新详情</button>
        </div>
        <button class="af-btn" type="button" @click="openContentManagement">去内容管理（仅已匹配）</button>
      </div>

      <p v-if="loadingJob" class="text-sm text-muted">正在加载任务数据...</p>
      <template v-else-if="job">
        <div class="mb-2 flex flex-wrap items-center gap-2">
          <strong class="text-sm text-ink">任务ID：{{ job.id }}</strong>
          <StatusPill :value="job.status" />
          <span class="text-xs text-muted">{{ getSourceSummary(job) }}</span>
        </div>

        <div class="grid gap-2 text-sm md:grid-cols-3 xl:grid-cols-6">
          <div>总数：<strong class="text-ink">{{ job.totalItems }}</strong></div>
          <div>已完成：<strong class="text-ink">{{ job.completedItems }}</strong></div>
          <div>待处理：<strong class="text-ink">{{ getPendingCount(job) }}</strong></div>
          <div>成功：<strong class="text-ink">{{ job.successItems }}</strong></div>
          <div>失败：<strong class="text-ink">{{ job.failedItems }}</strong></div>
          <div>触发人：<strong class="text-ink">{{ job.triggeredBy?.username || '-' }}</strong></div>
          <div>新建：<strong class="text-ink">{{ job.createdItems }}</strong></div>
          <div>更新：<strong class="text-ink">{{ job.updatedItems }}</strong></div>
          <div>创建时间：<strong class="text-ink">{{ formatDate(job.createdAt) }}</strong></div>
          <div>开始时间：<strong class="text-ink">{{ formatDate(job.startedAt) }}</strong></div>
          <div>完成时间：<strong class="text-ink">{{ formatDate(job.finishedAt) }}</strong></div>
        </div>
      </template>
    </section>

    <section class="af-card mb-4 p-4">
      <h3 class="mb-3 mt-0 text-base text-ink">任务内容筛选</h3>
      <div class="flex flex-wrap items-center gap-2">
        <input v-model="filters.keyword" class="af-input w-58" placeholder="关键词 / Bangumi ID" />
        <select v-model="filters.workflowStatus" class="af-select w-40">
          <option value="">流程状态全部</option>
          <option value="PENDING_REVIEW">待审核</option>
          <option value="PUBLISHED">已发布</option>
          <option value="BLOCKED">已屏蔽</option>
        </select>
        <select v-model="filters.hasResource" class="af-select w-34">
          <option value="">资源全部</option>
          <option value="true">有资源</option>
          <option value="false">无资源</option>
        </select>
        <select v-model="filters.resourceStatus" class="af-select w-44">
          <option value="">匹配状态全部</option>
          <option value="READY">已就绪</option>
          <option value="NEEDS_REVIEW">待确认</option>
          <option value="PARTIAL">部分可用</option>
          <option value="NONE">无资源</option>
        </select>
        <button class="af-btn-ghost" type="button" @click="loadContent">应用筛选</button>
      </div>
    </section>

    <section class="af-card mb-4 p-4">
      <h3 class="mb-3 mt-0 text-base text-ink">检索操作</h3>
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-sm text-muted">已选 {{ selected.length }} 条</span>
        <button
          class="af-btn"
          type="button"
          :disabled="!selected.length || matchingBatch || !enabledApiIds.length"
          @click="runBatchMatch"
        >
          {{ matchingBatch ? '提交中...' : '批量检索资源' }}
        </button>
        <span v-if="!enabledApiIds.length" class="text-xs text-danger">当前没有启用的资源 API，请先到“资源 API 管理”启用。</span>
      </div>
    </section>

    <section class="af-card mb-4 p-4">
      <h3 class="mb-3 mt-0 text-base text-ink">任务内容列表</h3>
      <p v-if="loadingContent" class="text-sm text-muted">正在加载任务内容...</p>
      <p v-else-if="!rows.length" class="text-sm text-muted">暂无任务内容。</p>

      <div v-else class="table-wrap">
        <table class="af-table">
          <thead>
            <tr>
              <th>
                <input type="checkbox" :checked="allSelected" @change="toggleSelectAll($event.target.checked)" />
              </th>
              <th>标题</th>
              <th>Bangumi ID</th>
              <th>流程状态</th>
              <th>资源状态</th>
              <th>匹配分</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.id">
              <td>
                <input type="checkbox" :checked="selected.includes(row.id)" @change="toggleSelected(row.id)" />
              </td>
              <td>{{ row.title }}</td>
              <td>{{ row.bangumiId }}</td>
              <td><StatusPill :value="row.workflowStatus" /></td>
              <td><StatusPill :value="row.resourceStatus" /></td>
              <td>{{ row.bestMatchScore || 0 }}</td>
              <td>
                <button
                  class="af-btn-ghost !px-2 !py-1 !text-xs"
                  type="button"
                  :disabled="matchingId === row.id || !enabledApiIds.length"
                  @click="runSingleMatch(row.id)"
                >
                  {{ matchingId === row.id ? '提交中...' : '单条检索' }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="af-card p-4">
      <h3 class="mb-3 mt-0 text-base text-ink">采集失败明细</h3>
      <p v-if="!failedItems.length" class="text-sm text-muted">暂无失败项。</p>

      <div v-else class="table-wrap">
        <table class="af-table">
          <thead>
            <tr>
              <th>Bangumi ID</th>
              <th>状态</th>
              <th>结果</th>
              <th>关联内容</th>
              <th>错误信息</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in failedItems" :key="item.id">
              <td>{{ item.bangumiId }}</td>
              <td><StatusPill :value="item.status" /></td>
              <td>{{ getStatusText(item.result) }}</td>
              <td>{{ item.anime?.title || '-' }}</td>
              <td>{{ item.errorMessage || '-' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </section>
</template>
