<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PageHeading from '@/components/PageHeading.vue'
import StatusPill from '@/components/StatusPill.vue'
import { AfIcon } from '@/components/icons'
import {
  deleteContentResourceRoutesByApi,
  fetchContentDetail,
  fetchContentResourceRoutes,
  updateContent,
  updateContentWorkflow,
} from '@/services/api'
import { getErrorMessage } from '@/utils/error'

const route = useRoute()
const router = useRouter()

const loading = ref(false)
const loadingRoutes = ref(false)
const saving = ref(false)
const workflowing = ref('')
const deletingRouteApiId = ref('')
const error = ref('')
const successTip = ref('')
const detail = ref(null)
const resourceRouteRows = ref([])
const coverBroken = ref(false)

const form = ref(buildEmptyForm())

const contentId = computed(() => String(route.params.contentId || '').trim())

function buildEmptyForm() {
  return {
    title: '',
    originalTitle: '',
    cover: '',
    remarks: '',
    year: '',
    area: '',
    score: '',
    typeName: '',
    platform: '',
    episodes: 0,
    totalEpisodes: 0,
    isFinished: false,
    updateTime: '',
    summary: '',
    content: '',
    actor: '',
    director: '',
    aliasesText: '',
  }
}

function formatDate(value) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleString('zh-CN', { hour12: false })
}

function toDatetimeLocal(value) {
  if (!value) return ''

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''

  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
  return localDate.toISOString().slice(0, 16)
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

function aliasesToText(value) {
  return normalizeAliasList(value).join('\n')
}

function formatAliasCount(value) {
  return normalizeAliasList(value).length
}

function fillForm(item) {
  form.value = {
    title: item?.title || '',
    originalTitle: item?.originalTitle || '',
    cover: item?.cover || '',
    remarks: item?.remarks || '',
    year: item?.year || '',
    area: item?.area || item?.displayArea || '',
    score: item?.score || '',
    typeName: item?.typeName || item?.displayTypeName || '',
    platform: item?.platform || '',
    episodes: Number(item?.episodes) || 0,
    totalEpisodes: Number(item?.totalEpisodes) || 0,
    isFinished: item?.isFinished === true,
    updateTime: toDatetimeLocal(item?.updateTime),
    summary: item?.summary || '',
    content: item?.content || '',
    actor: item?.actor || '',
    director: item?.director || '',
    aliasesText: aliasesToText(item?.aliases),
  }
}

function canShowCover() {
  const url = String(form.value.cover || '').trim()
  return Boolean(url) && !coverBroken.value
}

function formatSourceNames(row) {
  const names = Array.isArray(row?.sourceNames) ? row.sourceNames.filter(Boolean) : []
  return names.length ? names.join(' / ') : '-'
}

async function loadResourceRoutes({ clearError = true } = {}) {
  if (!contentId.value) return

  loadingRoutes.value = true
  if (clearError) error.value = ''

  try {
    const data = await fetchContentResourceRoutes(contentId.value)
    resourceRouteRows.value = Array.isArray(data?.items) ? data.items : []
  } catch (e) {
    error.value = getErrorMessage(e, '资源路线加载失败')
  } finally {
    loadingRoutes.value = false
  }
}

async function loadDetail({ clearError = true } = {}) {
  if (!contentId.value) return

  loading.value = true
  if (clearError) error.value = ''

  try {
    const data = await fetchContentDetail(contentId.value)
    detail.value = data
    fillForm(data)
    coverBroken.value = false
    await loadResourceRoutes({ clearError: false })
  } catch (e) {
    error.value = getErrorMessage(e, '内容详情加载失败')
  } finally {
    loading.value = false
  }
}

function backToList() {
  router.push({
    name: 'content-management',
    query: route.query,
  })
}

async function saveContent() {
  if (!contentId.value) return

  saving.value = true
  error.value = ''
  successTip.value = ''

  try {
    const payload = {
      title: form.value.title,
      originalTitle: form.value.originalTitle,
      cover: form.value.cover,
      remarks: form.value.remarks,
      year: form.value.year,
      area: form.value.area,
      score: form.value.score,
      typeName: form.value.typeName,
      platform: form.value.platform,
      episodes: Number(form.value.episodes) || 0,
      totalEpisodes: Number(form.value.totalEpisodes) || 0,
      isFinished: form.value.isFinished,
      summary: form.value.summary,
      content: form.value.content,
      actor: form.value.actor,
      director: form.value.director,
      aliases: normalizeAliasList(form.value.aliasesText),
      updateTime: form.value.updateTime ? new Date(form.value.updateTime).toISOString() : '',
    }

    await updateContent(contentId.value, payload)
    successTip.value = '内容编辑已保存。'
    await loadDetail({ clearError: false })
  } catch (e) {
    error.value = getErrorMessage(e, '保存内容失败')
  } finally {
    saving.value = false
  }
}

async function changeWorkflow(status) {
  if (!contentId.value) return

  workflowing.value = status
  error.value = ''
  successTip.value = ''

  try {
    await updateContentWorkflow(contentId.value, status)
    successTip.value = status === 'PUBLISHED' ? '发布成功。' : '屏蔽成功。'
    await loadDetail({ clearError: false })
  } catch (e) {
    error.value = getErrorMessage(e, status === 'PUBLISHED' ? '发布失败' : '屏蔽失败')
  } finally {
    workflowing.value = ''
  }
}

async function removeResourceRoutes(row) {
  const apiId = String(row?.apiId || '').trim()
  const apiName = String(row?.apiName || '').trim() || apiId
  if (!apiId || !contentId.value) return

  if (!window.confirm(`确认删除该内容在【${apiName}】下的全部资源路线？`)) return

  deletingRouteApiId.value = apiId
  error.value = ''
  successTip.value = ''

  try {
    const data = await deleteContentResourceRoutesByApi(contentId.value, apiId)
    successTip.value = `已删除 ${data.apiName} 路线 ${data.deletedSourceCount} 条（集数 ${data.deletedEpisodeCount}）。`
    await loadDetail({ clearError: false })
  } catch (e) {
    error.value = getErrorMessage(e, '删除资源路线失败')
  } finally {
    deletingRouteApiId.value = ''
  }
}

watch(contentId, () => {
  detail.value = null
  resourceRouteRows.value = []
  successTip.value = ''
  loadDetail()
}, { immediate: true })
</script>

<template>
  <section>
    <PageHeading title="内容编辑" subtitle="点击卡片进入详情页后编辑保存，支持单条发布/屏蔽。" />

    <p v-if="error" class="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-danger">
      {{ error }}
    </p>
    <p v-else-if="successTip" class="mb-4 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
      {{ successTip }}
    </p>

    <section class="af-card mb-4 p-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <button class="af-btn-ghost" type="button" @click="backToList">返回内容管理</button>

        <div class="inline-flex items-center gap-2">
          <button class="af-btn-ghost !px-2 !py-1 !text-xs" type="button" :disabled="loading" @click="loadDetail">
            <AfIcon v-if="loading" name="spinner" :size="12" class="mr-1 text-brand" />
            {{ loading ? '刷新中...' : '刷新详情' }}
          </button>
          <button
            class="af-btn-ghost !px-2 !py-1 !text-xs"
            type="button"
            :disabled="workflowing === 'PUBLISHED'"
            @click="changeWorkflow('PUBLISHED')"
          >
            {{ workflowing === 'PUBLISHED' ? '发布中...' : '发布' }}
          </button>
          <button
            class="af-btn-ghost !px-2 !py-1 !text-xs"
            type="button"
            :disabled="workflowing === 'BLOCKED'"
            @click="changeWorkflow('BLOCKED')"
          >
            {{ workflowing === 'BLOCKED' ? '屏蔽中...' : '屏蔽' }}
          </button>
        </div>
      </div>

      <p v-if="loading && !detail" class="mt-3 inline-flex items-center gap-1.5 text-sm text-muted">
        <AfIcon name="spinner" :size="13" class="text-brand" />
        正在加载内容详情...
      </p>

      <div v-else-if="detail" class="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <strong class="text-ink">内容ID：{{ detail.id }}</strong>
        <span class="text-muted">Bangumi ID：{{ detail.bangumiId || '-' }}</span>
        <StatusPill :value="detail.workflowStatus" />
        <StatusPill :value="detail.resourceStatus" />
        <span class="text-xs text-muted">地区：{{ detail.displayArea || detail.area || '-' }}</span>
        <span class="text-xs text-muted">类型：{{ detail.displayTypeName || detail.typeName || '-' }}</span>
        <span class="text-xs text-muted">别名：{{ formatAliasCount(detail.aliases) }} 条</span>
        <span class="text-xs text-muted">匹配分：{{ detail.bestMatchScore || 0 }}</span>
        <span class="text-xs text-muted">更新时间：{{ formatDate(detail.updatedAt) }}</span>
      </div>
    </section>

    <section v-if="detail" class="af-card mb-4 p-4">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 class="m-0 text-base text-ink">资源路线管理</h3>
        <button class="af-btn-ghost !px-2 !py-1 !text-xs" type="button" :disabled="loadingRoutes" @click="loadResourceRoutes()">
          <AfIcon v-if="loadingRoutes" name="spinner" :size="12" class="mr-1 text-brand" />
          {{ loadingRoutes ? '刷新中...' : '刷新路线' }}
        </button>
      </div>

      <p v-if="loadingRoutes" class="inline-flex items-center gap-1.5 text-sm text-muted">
        <AfIcon name="spinner" :size="13" class="text-brand" />
        正在加载资源路线...
      </p>

      <div v-else class="table-wrap">
        <table class="af-table min-w-980px">
          <thead>
            <tr>
              <th>资源API</th>
              <th>vodId</th>
              <th>匹配分</th>
              <th>线路数 / 集数</th>
              <th>线路名</th>
              <th>待审候选</th>
              <th>最近匹配</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in resourceRouteRows" :key="row.routeKey || `${row.apiId}-${row.apiName}`">
              <td>
                <span>{{ row.apiName || '-' }}</span>
                <span v-if="row.apiEnabled === false" class="ml-1 text-xs text-danger">（停用）</span>
              </td>
              <td>{{ row.vodId || '-' }}</td>
              <td>{{ row.score || 0 }}</td>
              <td>{{ row.sourceCount || 0 }} / {{ row.episodeCount || 0 }}</td>
              <td>{{ formatSourceNames(row) }}</td>
              <td>{{ row.pendingCandidateCount || 0 }}</td>
              <td>{{ formatDate(row.matchedAt) }}</td>
              <td>
                <button
                  class="af-btn-ghost !px-2 !py-1 !text-xs !border-red-200 !text-danger hover:!border-red-500"
                  type="button"
                  :disabled="!row.apiId || deletingRouteApiId === row.apiId"
                  @click="removeResourceRoutes(row)"
                >
                  <AfIcon v-if="deletingRouteApiId === row.apiId" name="spinner" :size="12" class="mr-1 text-danger" />
                  {{ deletingRouteApiId === row.apiId ? '删除中...' : '删除该API路线' }}
                </button>
              </td>
            </tr>
            <tr v-if="!resourceRouteRows.length">
              <td colspan="8" class="text-center text-sm text-muted">暂无可管理的资源路线。</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <form v-if="detail" class="af-card p-4" @submit.prevent="saveContent">
      <div class="grid gap-4 xl:grid-cols-[280px_1fr]">
        <aside class="rounded-lg border border-line p-3">
          <div class="mb-3 h-92 overflow-hidden rounded-lg border border-line bg-slate-100">
            <img
              v-if="canShowCover()"
              :src="form.cover"
              :alt="form.title || '内容封面'"
              class="h-full w-full object-cover"
              loading="lazy"
              @error="coverBroken = true"
            />
            <div v-else class="flex h-full items-center justify-center text-sm text-muted">暂无封面</div>
          </div>

          <p class="mb-2 mt-0 text-xs font-600 text-muted">已分配栏目</p>
          <div v-if="(detail.columns || []).length" class="mb-2 flex flex-wrap gap-1.5">
            <span v-for="name in detail.columns" :key="`detail-column-${name}`" class="af-tag info">{{ name }}</span>
          </div>
          <p v-else class="mb-2 mt-0 text-xs text-muted">未分配栏目</p>

          <p class="m-0 text-xs text-muted">最佳匹配 API：{{ detail.bestMatchApi?.name || '-' }}</p>
          <p class="mb-0 mt-2 text-xs text-muted">别名数：{{ formatAliasCount(detail.aliases) }} 条</p>
          <p v-if="aliasesToText(detail.aliases)" class="line-clamp-4 mb-0 mt-1 whitespace-pre-line text-xs text-muted">
            {{ aliasesToText(detail.aliases) }}
          </p>
          <div v-if="(detail.displayTags || []).length" class="mt-2 flex flex-wrap gap-1.5">
            <span v-for="tag in detail.displayTags" :key="`detail-tag-${tag}`" class="af-tag info">{{ tag }}</span>
          </div>
        </aside>

        <div>
          <div class="grid gap-2 md:grid-cols-2">
            <label class="text-sm text-ink">标题
              <input v-model="form.title" class="af-input mt-1 w-full" required />
            </label>
            <label class="text-sm text-ink">原始标题
              <input v-model="form.originalTitle" class="af-input mt-1 w-full" />
            </label>
            <label class="text-sm text-ink md:col-span-2">别名（每行一条，或用 /、，, 分隔）
              <textarea v-model="form.aliasesText" class="mt-1 min-h-22 w-full rounded-lg border border-line p-3 text-sm outline-none focus:border-brand" placeholder="例如：咒术回战 第三季" />
            </label>
            <label class="text-sm text-ink md:col-span-2">封面地址
              <input v-model="form.cover" class="af-input mt-1 w-full" placeholder="https://..." @input="coverBroken = false" />
            </label>
            <label class="text-sm text-ink">年份
              <input v-model="form.year" class="af-input mt-1 w-full" />
            </label>
            <label class="text-sm text-ink">地区
              <input v-model="form.area" class="af-input mt-1 w-full" />
            </label>
            <label class="text-sm text-ink">评分
              <input v-model="form.score" class="af-input mt-1 w-full" />
            </label>
            <label class="text-sm text-ink">类型
              <input v-model="form.typeName" class="af-input mt-1 w-full" />
            </label>
            <label class="text-sm text-ink">平台
              <input v-model="form.platform" class="af-input mt-1 w-full" />
            </label>
            <label class="text-sm text-ink">更新日期
              <input v-model="form.updateTime" class="af-input mt-1 w-full" type="datetime-local" />
            </label>
            <label class="text-sm text-ink">当前集数
              <input v-model.number="form.episodes" class="af-input mt-1 w-full" type="number" min="0" />
            </label>
            <label class="text-sm text-ink">总集数
              <input v-model.number="form.totalEpisodes" class="af-input mt-1 w-full" type="number" min="0" />
            </label>
            <label class="inline-flex items-center gap-2 text-sm text-ink md:pt-7"><input v-model="form.isFinished" type="checkbox" /> 已完结</label>
            <label class="text-sm text-ink md:col-span-2">备注
              <input v-model="form.remarks" class="af-input mt-1 w-full" />
            </label>
            <label class="text-sm text-ink md:col-span-2">演员
              <input v-model="form.actor" class="af-input mt-1 w-full" />
            </label>
            <label class="text-sm text-ink md:col-span-2">导演
              <input v-model="form.director" class="af-input mt-1 w-full" />
            </label>
            <label class="text-sm text-ink md:col-span-2">简介
              <textarea v-model="form.summary" class="mt-1 min-h-24 w-full rounded-lg border border-line p-3 text-sm outline-none focus:border-brand" />
            </label>
            <label class="text-sm text-ink md:col-span-2">详情内容
              <textarea v-model="form.content" class="mt-1 min-h-40 w-full rounded-lg border border-line p-3 text-sm outline-none focus:border-brand" />
            </label>
          </div>

          <div class="mt-3 flex flex-wrap items-center gap-2">
            <button class="af-btn" type="submit" :disabled="saving">
              <AfIcon v-if="saving" name="spinner" :size="13" class="mr-1 text-white" />
              {{ saving ? '保存中...' : '保存编辑' }}
            </button>
            <button class="af-btn-ghost" type="button" :disabled="saving" @click="fillForm(detail)">重置为当前详情</button>
          </div>
        </div>
      </div>
    </form>
  </section>
</template>
