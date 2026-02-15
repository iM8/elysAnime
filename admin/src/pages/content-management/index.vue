<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PageHeading from '@/components/PageHeading.vue'
import StatusPill from '@/components/StatusPill.vue'
import { AfIcon } from '@/components/icons'
import {
  assignColumnItems,
  batchDeleteContent,
  fetchColumns,
  fetchContentList,
  updateContentWorkflow,
} from '@/services/api'
import { getErrorMessage } from '@/utils/error'
import { scrollToAdminTop } from '@/utils/scroll'

const route = useRoute()
const router = useRouter()
const PAGE_SIZE_OPTIONS = [18, 38, 58, 68, 98]
const DEFAULT_PAGE_SIZE = 38

const loading = ref(false)
const assigning = ref(false)
const deletingBatch = ref(false)
const workflowing = ref('')
const rowActionId = ref('')
const error = ref('')
const successTip = ref('')
const rows = ref([])
const columns = ref([])
const selected = ref([])
const brokenCoverIds = ref(new Set())

const page = ref(1)
const pageCount = ref(1)
const total = ref(0)
const pageSize = ref(DEFAULT_PAGE_SIZE)
let silentRevalidateTimer = null

function buildFiltersFromQuery(source = {}) {
  const rawHasResource = String(source.hasResource || 'true').trim()
  const rawResourceStatus = String(source.resourceStatus || 'READY').trim().toUpperCase()

  return {
    keyword: String(source.keyword || '').trim(),
    workflowStatus: String(source.workflowStatus || '').trim().toUpperCase(),
    hasResource: rawHasResource || 'true',
    resourceStatus: rawResourceStatus || 'READY',
    ingestJobId: String(source.ingestJobId || '').trim(),
    columnId: String(source.columnId || '').trim(),
  }
}

const filters = ref(buildFiltersFromQuery(route.query || {}))

const assignForm = ref({
  columnId: '',
  pinned: false,
  publishAt: '',
})

const allSelected = computed(() => rows.value.length > 0 && selected.value.length === rows.value.length)
const hasSelection = computed(() => selected.value.length > 0)
const manualColumns = computed(() => {
  return columns.value.filter(column => String(column?.slug || '').trim() !== 'recent-updates')
})

function formatDate(value) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleString('zh-CN', { hour12: false })
}

function getQueryPage(source = {}) {
  const safePage = Math.max(1, Number(source.page) || 1)
  return safePage
}

function getQueryPageSize(source = {}) {
  const raw = Number(source.pageSize)
  return PAGE_SIZE_OPTIONS.includes(raw) ? raw : DEFAULT_PAGE_SIZE
}

function buildContextQuery(targetPage = page.value) {
  const query = {}

  const keyword = String(filters.value.keyword || '').trim()
  const workflowStatus = String(filters.value.workflowStatus || '').trim().toUpperCase()
  const hasResource = String(filters.value.hasResource || '').trim()
  const resourceStatus = String(filters.value.resourceStatus || '').trim().toUpperCase()
  const ingestJobId = String(filters.value.ingestJobId || '').trim()
  const columnId = String(filters.value.columnId || '').trim()

  if (keyword) query.keyword = keyword
  if (workflowStatus) query.workflowStatus = workflowStatus
  if (hasResource) query.hasResource = hasResource
  if (resourceStatus) query.resourceStatus = resourceStatus
  if (ingestJobId) query.ingestJobId = ingestJobId
  if (columnId) query.columnId = columnId
  query.pageSize = String(pageSize.value)
  if (targetPage > 1) query.page = String(targetPage)

  return query
}

function syncSelection() {
  const idSet = new Set(rows.value.map(row => row.id))
  selected.value = selected.value.filter(id => idSet.has(id))
}

function getColumnNames(row) {
  if (Array.isArray(row.columns)) return row.columns
  if (!Array.isArray(row.columnItems)) return []

  return row.columnItems
    .map(item => item?.column?.name || '')
    .filter(Boolean)
}

function getWorkflowActionLabel(status) {
  const normalized = String(status || '').trim().toUpperCase()
  if (normalized === 'PUBLISHED') return '发布'
  if (normalized === 'PENDING_REVIEW') return '下架'
  if (normalized === 'BLOCKED') return '屏蔽'
  return '操作'
}

function getWorkflowSuccessMessage(status, { batch = false } = {}) {
  const action = getWorkflowActionLabel(status)
  return batch ? `批量${action}成功。` : `${action}成功。`
}

function getWorkflowErrorFallback(status, { batch = false } = {}) {
  const action = getWorkflowActionLabel(status)
  return batch ? `批量${action}失败` : `${action}失败`
}

function canShowCover(row) {
  const cover = String(row?.cover || '').trim()
  return Boolean(cover) && !brokenCoverIds.value.has(row.id)
}

function markCoverBroken(id) {
  if (!id) return
  const next = new Set(brokenCoverIds.value)
  next.add(id)
  brokenCoverIds.value = next
}

function normalizeAliasList(value) {
  const source = Array.isArray(value)
    ? value
    : value && typeof value === 'object'
      ? Object.values(value)
      : value === undefined || value === null
        ? []
        : [value]

  const aliases = []
  const seen = new Set()

  source.forEach((item) => {
    const text = String(item || '').trim()
    if (!text) return
    text
      .split(/[\n/｜|、,，]+/)
      .map(part => String(part || '').trim())
      .filter(Boolean)
      .forEach((part) => {
        if (seen.has(part)) return
        seen.add(part)
        aliases.push(part)
      })
  })

  return aliases
}

function buildAliasPreview(row, maxCount = 2) {
  const aliases = normalizeAliasList(row?.aliases)
  if (!aliases.length) return { aliasPreview: '', aliasExtraCount: 0 }

  const titleNorms = new Set(
    [row?.title, row?.originalTitle]
      .map(value => String(value || '').toLowerCase().replace(/\s+/g, ''))
      .filter(Boolean)
  )

  const filtered = aliases.filter((alias) => {
    const normalized = String(alias || '').toLowerCase().replace(/\s+/g, '')
    return Boolean(normalized && !titleNorms.has(normalized))
  })

  if (!filtered.length) return { aliasPreview: '', aliasExtraCount: 0 }

  return {
    aliasPreview: filtered.slice(0, maxCount).join(' / '),
    aliasExtraCount: Math.max(0, filtered.length - maxCount),
  }
}

function toggleSelectAll(checked) {
  selected.value = checked ? rows.value.map(row => row.id) : []
}

function toggleSelected(id) {
  const index = selected.value.indexOf(id)
  if (index >= 0) {
    selected.value.splice(index, 1)
    return
  }

  selected.value.push(id)
}

function openContentDetail(contentId) {
  router.push({
    name: 'content-management-detail',
    params: { contentId },
    query: buildContextQuery(page.value),
  })
}

async function loadColumns() {
  try {
    columns.value = await fetchColumns()
  } catch (e) {
    error.value = getErrorMessage(e, '栏目列表加载失败')
  }
}

function refreshPaginationByTotal() {
  pageCount.value = Math.max(1, Math.ceil(total.value / pageSize.value))
  page.value = Math.max(1, Math.min(page.value, pageCount.value))
}

function applyWorkflowPatch(ids, status) {
  const targetIds = new Set(
    (Array.isArray(ids) ? ids : [])
      .map(id => String(id || '').trim())
      .filter(Boolean)
  )
  if (!targetIds.size) return { updatedCount: 0, removedCount: 0 }

  const workflowFilter = String(filters.value.workflowStatus || '').trim().toUpperCase()
  const nowIso = new Date().toISOString()
  let updatedCount = 0
  let removedCount = 0
  const nextRows = []

  rows.value.forEach((row) => {
    if (!targetIds.has(String(row.id || '').trim())) {
      nextRows.push(row)
      return
    }

    updatedCount += 1
    const updatedRow = {
      ...row,
      workflowStatus: status,
      updatedAt: nowIso,
    }

    if (workflowFilter && workflowFilter !== status) {
      removedCount += 1
      return
    }

    nextRows.push(updatedRow)
  })

  rows.value = nextRows
  if (removedCount > 0) {
    total.value = Math.max(0, total.value - removedCount)
    refreshPaginationByTotal()
  }
  syncSelection()

  return { updatedCount, removedCount }
}

function scheduleSilentRevalidate() {
  if (silentRevalidateTimer) clearTimeout(silentRevalidateTimer)
  silentRevalidateTimer = setTimeout(() => {
    silentRevalidateTimer = null
    loadRows({
      targetPage: page.value,
      clearError: false,
      silent: true,
      suppressError: true,
    })
  }, 1000)
}

async function loadRows({
  targetPage = page.value,
  clearError = true,
  silent = false,
  suppressError = false,
} = {}) {
  if (!silent) loading.value = true
  if (clearError) error.value = ''

  try {
    const data = await fetchContentList({
      page: targetPage,
      pageSize: pageSize.value,
      ...filters.value,
      scope: filters.value.ingestJobId ? 'JOB' : 'ALL',
    })

    page.value = Math.max(1, Number(data?.page) || 1)
    pageCount.value = Math.max(1, Number(data?.pageCount) || 1)
    total.value = Math.max(0, Number(data?.total) || 0)
    rows.value = (Array.isArray(data?.items) ? data.items : []).map((item) => {
      return {
        ...item,
        ...buildAliasPreview(item),
      }
    })
    brokenCoverIds.value = new Set()
    syncSelection()
  } catch (e) {
    if (suppressError) return
    error.value = getErrorMessage(e, '内容列表加载失败')
  } finally {
    if (!silent) loading.value = false
  }
}

function handlePageSizeChange(rawValue) {
  const next = Number(rawValue)
  if (!PAGE_SIZE_OPTIONS.includes(next) || next === pageSize.value) return
  pageSize.value = next
  selected.value = []
  scrollToAdminTop()
  loadRows({ targetPage: 1 })
}

function applyFilters() {
  selected.value = []
  loadRows({ targetPage: 1 })
}

function clearFilters() {
  filters.value = {
    keyword: '',
    workflowStatus: '',
    hasResource: 'true',
    resourceStatus: 'READY',
    ingestJobId: '',
    columnId: '',
  }
  selected.value = []
  loadRows({ targetPage: 1 })
}

async function applyWorkflow(status) {
  if (!selected.value.length) return

  workflowing.value = status
  error.value = ''
  successTip.value = ''

  try {
    const ids = [...selected.value]
    const results = await Promise.allSettled(ids.map(id => updateContentWorkflow(id, status)))
    const successIds = ids.filter((_, index) => results[index]?.status === 'fulfilled')
    const failedIds = ids.filter((_, index) => results[index]?.status === 'rejected')
    const failedCount = results.filter(item => item.status === 'rejected').length

    applyWorkflowPatch(successIds, status)
    selected.value = failedIds
    if (failedCount > 0) {
      error.value = `批量${getWorkflowActionLabel(status)}完成，成功 ${successIds.length} 条，失败 ${failedCount} 条。`
    } else {
      successTip.value = getWorkflowSuccessMessage(status, { batch: true })
    }
    scheduleSilentRevalidate()
  } catch (e) {
    error.value = getErrorMessage(e, getWorkflowErrorFallback(status, { batch: true }))
  } finally {
    workflowing.value = ''
  }
}

async function applyWorkflowSingle(id, status) {
  rowActionId.value = id
  error.value = ''
  successTip.value = ''

  try {
    await updateContentWorkflow(id, status)
    applyWorkflowPatch([id], status)
    successTip.value = getWorkflowSuccessMessage(status)
    scheduleSilentRevalidate()
  } catch (e) {
    error.value = getErrorMessage(e, getWorkflowErrorFallback(status))
  } finally {
    rowActionId.value = ''
  }
}

async function deleteSelectedContents() {
  if (!selected.value.length || deletingBatch.value) return

  const ids = [...selected.value]
  const confirmed = window.confirm(`确认批量删除已选 ${ids.length} 条内容吗？此操作不可恢复。`)
  if (!confirmed) return

  deletingBatch.value = true
  error.value = ''
  successTip.value = ''

  try {
    const result = await batchDeleteContent(ids)
    const deletedCount = Math.max(0, Number(result?.count) || 0)
    const nextPage = page.value > 1 && ids.length >= rows.value.length ? page.value - 1 : page.value
    selected.value = []
    successTip.value = `批量删除成功，共删除 ${deletedCount} 条。`
    await loadRows({ targetPage: nextPage, clearError: false })
  } catch (e) {
    error.value = getErrorMessage(e, '批量删除失败')
  } finally {
    deletingBatch.value = false
  }
}

async function assignSelected() {
  if (!assignForm.value.columnId || !selected.value.length) return

  assigning.value = true
  error.value = ''
  successTip.value = ''

  try {
    const payload = {
      animeIds: [...selected.value],
      pinned: assignForm.value.pinned,
    }

    if (assignForm.value.publishAt) {
      const publishDate = new Date(assignForm.value.publishAt)
      if (!Number.isNaN(publishDate.getTime())) payload.publishAt = publishDate.toISOString()
    }

    await assignColumnItems(assignForm.value.columnId, payload)
    selected.value = []
    successTip.value = '栏目分配成功。'
    await loadRows({ targetPage: page.value, clearError: false })
  } catch (e) {
    error.value = getErrorMessage(e, '栏目分配失败')
  } finally {
    assigning.value = false
  }
}

function goToPage(targetPage) {
  const safePage = Math.max(1, Math.min(pageCount.value, Number(targetPage) || 1))
  if (safePage === page.value) return
  scrollToAdminTop()
  loadRows({ targetPage: safePage })
}

watch(() => [
  route.query.keyword,
  route.query.workflowStatus,
  route.query.hasResource,
  route.query.resourceStatus,
  route.query.ingestJobId,
  route.query.columnId,
  route.query.pageSize,
  route.query.page,
].join('|'), () => {
  filters.value = buildFiltersFromQuery(route.query || {})
  pageSize.value = getQueryPageSize(route.query || {})
  selected.value = []
  loadRows({ targetPage: getQueryPage(route.query || {}) })
})

onMounted(async () => {
  filters.value = buildFiltersFromQuery(route.query || {})
  pageSize.value = getQueryPageSize(route.query || {})
  await Promise.all([
    loadColumns(),
    loadRows({ targetPage: getQueryPage(route.query || {}) }),
  ])
})

onBeforeUnmount(() => {
  if (!silentRevalidateTimer) return
  clearTimeout(silentRevalidateTimer)
  silentRevalidateTimer = null
})
</script>

<template>
  <section>
    <PageHeading title="内容管理" subtitle="按筛选条件浏览内容卡片，点击卡片进入详情编辑页；支持单条或批量发布。" />

    <p v-if="error" class="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-danger">
      {{ error }}
    </p>
    <p v-else-if="successTip" class="mb-4 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
      {{ successTip }}
    </p>

    <section class="af-card sticky top-18 z-12 mb-4 bg-white/96 p-3 backdrop-blur">
      <div class="mb-2 flex items-center justify-between gap-2">
        <h3 class="m-0 text-base text-ink">筛选条件</h3>
        <p v-if="filters.ingestJobId" class="m-0 text-xs text-muted">
          当前仅查看采集任务 {{ filters.ingestJobId }} 对应内容。
        </p>
      </div>

      <div class="flex flex-col gap-2 xl:flex-row xl:items-center">
        <div class="min-w-0 flex-1 overflow-x-auto">
          <div class="inline-flex min-w-max gap-2 pb-1">
            <input v-model="filters.keyword" class="af-input w-56 shrink-0" placeholder="关键词 / Bangumi ID" />
            <input v-model="filters.ingestJobId" class="af-input w-100px shrink-0" placeholder="采集任务ID（可选）" />
            <select v-model="filters.workflowStatus" class="af-select w-100px shrink-0">
              <option value="">流程状态全部</option>
              <option value="PENDING_REVIEW">待审核</option>
              <option value="PUBLISHED">已发布</option>
              <option value="BLOCKED">已屏蔽</option>
            </select>
            <select v-model="filters.hasResource" class="af-select w-100px shrink-0">
              <option value="">资源全部</option>
              <option value="true">有资源</option>
              <option value="false">无资源</option>
            </select>
            <select v-model="filters.resourceStatus" class="af-select w-100px shrink-0">
              <option value="">匹配状态全部</option>
              <option value="READY">已就绪</option>
              <option value="NEEDS_REVIEW">待确认</option>
              <option value="PARTIAL">部分可用</option>
              <option value="NONE">无资源</option>
            </select>
            <select v-model="filters.columnId" class="af-select w-44 shrink-0">
              <option value="">栏目全部</option>
              <option v-for="column in manualColumns" :key="column.id" :value="column.id">{{ column.name }}</option>
            </select>
          </div>
        </div>

        <div class="inline-flex shrink-0 items-center gap-2 self-end xl:self-auto">
          <button class="af-btn !h-10 !px-4 shrink-0" type="button" @click="applyFilters">应用筛选</button>
          <button class="af-btn-ghost !h-10 !px-4 shrink-0" type="button" @click="clearFilters">重置</button>
          <button class="af-btn-ghost !h-10 !px-4 shrink-0" type="button" :disabled="loading" @click="loadRows({ targetPage: page })">
            <AfIcon v-if="loading" name="spinner" :size="12" class="mr-1 text-brand" />
            {{ loading ? '刷新中...' : '刷新' }}
          </button>
        </div>
      </div>
    </section>

    <section class="af-card mb-4 p-4">
      <h3 class="mb-3 mt-0 text-base text-ink">批量操作</h3>

      <div class="grid gap-3 xl:grid-cols-[0.9fr_1.1fr]">
        <div class="rounded-lg border border-line p-3">
          <p class="mb-2 mt-0 text-sm text-ink">发布控制</p>
          <div class="flex flex-wrap items-center gap-2">
            <label class="inline-flex items-center gap-1.5 text-sm text-ink">
              <input type="checkbox" :checked="allSelected" @change="toggleSelectAll($event.target.checked)" />
              全选当前页
            </label>
            <span class="text-sm text-muted">已选 {{ selected.length }} 条</span>
            <button
              class="af-btn"
              type="button"
              :disabled="!hasSelection || deletingBatch || workflowing === 'PUBLISHED'"
              @click="applyWorkflow('PUBLISHED')"
            >
              {{ workflowing === 'PUBLISHED' ? '发布中...' : '批量发布' }}
            </button>
            <button
              class="af-btn-ghost !border-amber-200 !bg-amber-50 !text-amber-700 hover:!border-amber-300 hover:!bg-amber-100"
              type="button"
              :disabled="!hasSelection || deletingBatch || workflowing === 'PENDING_REVIEW'"
              @click="applyWorkflow('PENDING_REVIEW')"
            >
              {{ workflowing === 'PENDING_REVIEW' ? '下架中...' : '批量下架' }}
            </button>
            <button
              class="af-btn-ghost !border-red-200 !text-danger hover:!border-red-500"
              type="button"
              :disabled="!hasSelection || deletingBatch || workflowing !== ''"
              @click="deleteSelectedContents"
            >
              <AfIcon v-if="deletingBatch" name="spinner" :size="12" class="mr-1 text-danger" />
              {{ deletingBatch ? '批量删除中...' : '批量删除' }}
            </button>
          </div>
        </div>

        <div class="rounded-lg border border-line p-3">
          <p class="mb-2 mt-0 text-sm text-ink">栏目分配</p>
          <div class="grid gap-2 md:grid-cols-[1fr_auto_auto]">
            <select v-model="assignForm.columnId" class="af-select w-full">
              <option value="">选择栏目</option>
              <option v-for="column in manualColumns" :key="column.id" :value="column.id">{{ column.name }}</option>
            </select>
            <label class="inline-flex items-center gap-2 text-sm text-ink"><input v-model="assignForm.pinned" type="checkbox" /> 置顶</label>
            <input v-model="assignForm.publishAt" class="af-input w-full" type="datetime-local" />
          </div>
          <div class="mt-2 flex flex-wrap items-center gap-2">
            <button
              class="af-btn-ghost"
              type="button"
              :disabled="!hasSelection || !assignForm.columnId || assigning"
              @click="assignSelected"
            >
              {{ assigning ? '分配中...' : '批量分配栏目' }}
            </button>
            <span class="text-xs text-muted">支持设置栏目发布时间</span>
          </div>
        </div>
      </div>
    </section>

    <section class="af-card p-4">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 class="m-0 text-base text-ink">内容卡片</h3>
        <div class="inline-flex items-center gap-2 text-xs text-muted">
          <span>第 {{ page }} / {{ pageCount }} 页，共 {{ total }} 条</span>
          <label class="inline-flex items-center gap-1.5">
            每页
            <select class="af-select !h-8 !min-w-22 !px-2 !text-xs" :value="pageSize" @change="handlePageSizeChange($event.target.value)">
              <option v-for="size in PAGE_SIZE_OPTIONS" :key="`size-${size}`" :value="size">
                {{ size }}
              </option>
            </select>
          </label>
        </div>
      </div>

      <p v-if="loading" class="inline-flex items-center gap-1.5 text-sm text-muted">
        <AfIcon name="spinner" :size="13" class="text-brand" />
        正在加载内容...
      </p>
      <p v-else-if="!rows.length" class="text-sm text-muted">暂无符合条件的内容。</p>

      <div v-else class="grid gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
        <article
          v-for="row in rows"
          :key="row.id"
          class="flex h-full cursor-pointer flex-col rounded-card border border-line bg-white p-3 transition hover:border-brand hover:shadow-card"
          role="button"
          tabindex="0"
          @click="openContentDetail(row.id)"
          @keydown.enter="openContentDetail(row.id)"
          @keydown.space.prevent="openContentDetail(row.id)"
        >
          <div class="relative mb-3 h-44 w-full overflow-hidden rounded-lg border border-line bg-slate-100">
            <img
              v-if="canShowCover(row)"
              :src="row.cover"
              :alt="row.title || '内容封面'"
              class="h-full w-full object-cover"
              loading="lazy"
              @error="markCoverBroken(row.id)"
            />
            <div v-else class="flex h-full items-center justify-center text-xs text-muted">
              暂无封面
            </div>

            <div class="absolute left-2 right-2 top-2 flex items-start justify-between gap-2" @click.stop>
              <div class="inline-flex flex-wrap items-center gap-1.5">
                <StatusPill :value="row.workflowStatus" />
                <StatusPill :value="row.resourceStatus" />
              </div>
              <label class="inline-flex items-center rounded-md bg-white/92 px-1.5 py-1 shadow-sm">
                <input type="checkbox" :checked="selected.includes(row.id)" @click.stop @change="toggleSelected(row.id)" />
              </label>
            </div>
          </div>

          <h4 class="mb-2 mt-0 break-words text-sm leading-5 text-ink">{{ row.title || '-' }}</h4>
          <p v-if="row.aliasPreview" class="mb-2 line-clamp-1 text-xs text-muted">
            别名：<span class="text-ink">{{ row.aliasPreview }}</span>
            <span v-if="row.aliasExtraCount > 0"> +{{ row.aliasExtraCount }}</span>
          </p>

          <div class="grid gap-1.5 text-xs text-muted">
            <div>Bangumi ID：<strong class="text-ink">{{ row.bangumiId || '-' }}</strong></div>
            <div>年份 / 地区：<strong class="text-ink">{{ row.year || '-' }} / {{ row.displayArea || row.area || '-' }}</strong></div>
            <div>类型 / 平台：<strong class="text-ink">{{ row.displayTypeName || row.typeName || '-' }} / {{ row.platform || '-' }}</strong></div>
            <div>评分 / 集数：<strong class="text-ink">{{ row.score || '-' }} / {{ row.episodes || 0 }}</strong></div>
            <div>匹配 API：<strong class="text-ink">{{ row.bestMatchApi?.name || '-' }}</strong></div>
            <div>匹配分：<strong class="text-ink">{{ row.bestMatchScore || 0 }}</strong></div>
          </div>

          <p class="my-2 line-clamp-2 text-xs text-muted">
            {{ row.summary || row.content || row.remarks || '暂无简介' }}
          </p>

          <div v-if="(row.displayTags || []).length" class="mb-2 flex flex-wrap items-center gap-1.5">
            <span class="text-xs text-muted">标签：</span>
            <span v-for="tag in row.displayTags" :key="`${row.id}-tag-${tag}`" class="af-tag info">{{ tag }}</span>
          </div>

          <div class="mb-2 flex flex-wrap items-center gap-1.5">
            <span class="text-xs text-muted">栏目：</span>
            <span v-if="getColumnNames(row).length" class="inline-flex flex-wrap gap-1.5">
              <span v-for="name in getColumnNames(row)" :key="`${row.id}-${name}`" class="af-tag info">{{ name }}</span>
            </span>
            <span v-else class="text-xs text-muted">未分配</span>
          </div>
          <p class="text-xs text-muted">更新时间：{{ formatDate(row.updatedAt) }}</p>

          <div class="mt-auto flex flex-wrap items-center gap-2 border-t border-line pt-2" @click.stop>
            <button class="af-btn-ghost !flex-1 !px-2 !py-1.5 !text-xs" type="button" @click="openContentDetail(row.id)">
              编辑
            </button>
            <button
              :class="[
                'af-btn-ghost !flex-1 !px-2 !py-1.5 !text-xs',
                row.workflowStatus === 'PUBLISHED'
                  ? '!border-amber-200 !bg-amber-50 !text-amber-700 hover:!border-amber-300 hover:!bg-amber-100'
                  : '',
              ]"
              type="button"
              :disabled="rowActionId === row.id || deletingBatch"
              @click="applyWorkflowSingle(row.id, row.workflowStatus === 'PUBLISHED' ? 'PENDING_REVIEW' : 'PUBLISHED')"
            >
              {{ rowActionId === row.id ? '处理中...' : row.workflowStatus === 'PUBLISHED' ? '下架' : '发布' }}
            </button>
            <button
              class="af-btn-ghost !flex-1 !px-2 !py-1.5 !text-xs"
              type="button"
              :disabled="rowActionId === row.id || deletingBatch"
              @click="applyWorkflowSingle(row.id, 'BLOCKED')"
            >
              {{ rowActionId === row.id ? '处理中...' : '屏蔽' }}
            </button>
          </div>
        </article>
      </div>

      <div v-if="pageCount > 1" class="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-sm">
        <div class="inline-flex items-center gap-2 text-xs text-muted">
          <span>第 {{ page }} / {{ pageCount }} 页，共 {{ total }} 条</span>
          <label class="inline-flex items-center gap-1.5">
            每页
            <select class="af-select !h-8 !min-w-22 !px-2 !text-xs" :value="pageSize" @change="handlePageSizeChange($event.target.value)">
              <option v-for="size in PAGE_SIZE_OPTIONS" :key="`footer-size-${size}`" :value="size">
                {{ size }}
              </option>
            </select>
          </label>
        </div>
        <div class="inline-flex items-center gap-2">
          <button class="af-btn-ghost !px-2 !py-1 !text-xs" type="button" :disabled="loading || page <= 1" @click="goToPage(page - 1)">
            上一页
          </button>
          <button class="af-btn-ghost !px-2 !py-1 !text-xs" type="button" :disabled="loading || page >= pageCount" @click="goToPage(page + 1)">
            下一页
          </button>
        </div>
      </div>
    </section>
  </section>
</template>
