<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import PageHeading from '@/components/PageHeading.vue'
import StatusPill from '@/components/StatusPill.vue'
import { AfIcon } from '@/components/icons'
import {
  batchDeleteIngestJobs,
  createIngestJob,
  deleteIngestJob,
  fetchContentOpsGuard,
  fetchIngestJobs,
  resetContentDomain,
  stopActiveContentJobs,
} from '@/services/api'
import { getErrorMessage } from '@/utils/error'
import { scrollToAdminTop } from '@/utils/scroll'

const router = useRouter()
const JOBS_PAGE_SIZE = 18

const loading = ref(false)
const creating = ref(false)
const resetting = ref(false)
const stopping = ref(false)
const deletingBatch = ref(false)
const deletingJobId = ref('')
const guardLoading = ref(false)
const error = ref('')
const successTip = ref('')
const jobs = ref([])
const jobsPage = ref(1)
const jobsPageCount = ref(1)
const jobsTotal = ref(0)
const selectedJobIds = ref([])
const resetConfirm = ref('')
const opsGuard = ref({
  dangerousResetEnabled: false,
})
let pollingTimer = null

const form = ref({
  mode: 'KEYWORD',
  idsText: '',
  keyword: '',
  limit: 20,
  yearValue: String(new Date().getFullYear()),
  yearLimit: 50,
  recentLimit: 50,
  area: '日本',
  japanYear: '',
  japanSeason: '',
  regionLimit: 50,
  startPage: 1,
  endPage: 1,
  catalogLimit: '',
})

const hasRunningJob = computed(() => {
  return jobs.value.some(job => ['PENDING', 'RUNNING'].includes(job.status))
})
const pageHasDeletableJobs = computed(() => jobs.value.some(job => canDeleteJob(job)))
const allPageDeletableSelected = computed(() => {
  const deletableIds = jobs.value.filter(job => canDeleteJob(job)).map(job => job.id)
  if (!deletableIds.length) return false
  return deletableIds.every(id => selectedJobIds.value.includes(id))
})
const dangerousResetEnabled = computed(() => opsGuard.value.dangerousResetEnabled === true)

function formatDate(value) {
  if (!value) return '-'

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleString('zh-CN', { hour12: false })
}

function getSearchedCount(job) {
  return Math.max(0, Number(job?.searchedItems) || 0)
}

function getUnsearchedCount(job) {
  const directValue = Number(job?.unsearchedItems)
  if (Number.isFinite(directValue) && directValue >= 0) {
    return Math.floor(directValue)
  }

  const total = Math.max(0, Number(job?.totalItems) || 0)
  const searched = getSearchedCount(job)
  return Math.max(0, total - searched)
}

function isIngesting(job) {
  const status = String(job?.status || '').toUpperCase()
  return status === 'PENDING' || status === 'RUNNING'
}

function canDeleteJob(job) {
  const status = String(job?.status || '').toUpperCase()
  return ['DONE', 'FAILED', 'PARTIAL'].includes(status)
}

function formatSeasonLabel(value) {
  const month = String(value || '').trim()
  if (!month) return ''
  return `${month}月`
}

function getSourceSummary(job) {
  const payload = job?.sourcePayload || {}
  const mode = String(job?.mode || '').toUpperCase()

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

function syncPageSelection() {
  const pageIdSet = new Set(jobs.value.map(job => job.id))
  selectedJobIds.value = selectedJobIds.value.filter(id => pageIdSet.has(id))
}

async function loadJobs({ page = jobsPage.value } = {}) {
  loading.value = true
  error.value = ''

  try {
    const data = await fetchIngestJobs({ page, pageSize: JOBS_PAGE_SIZE })
    jobsPage.value = Math.max(1, Number(data?.page) || 1)
    jobsPageCount.value = Math.max(1, Number(data?.pageCount) || 1)
    jobsTotal.value = Math.max(0, Number(data?.total) || 0)
    jobs.value = data.items || []
    syncPageSelection()
  } catch (e) {
    error.value = getErrorMessage(e, '采集任务加载失败')
  } finally {
    loading.value = false
  }
}

async function submitCreate() {
  creating.value = true
  error.value = ''
  successTip.value = ''

  try {
    const mode = String(form.value.mode || '').toUpperCase()
    const payload = { mode }

    if (mode === 'IDS') {
      payload.idsText = form.value.idsText
    } else if (mode === 'KEYWORD') {
      payload.keyword = form.value.keyword
      payload.limit = form.value.limit
    } else if (mode === 'YEAR') {
      payload.year = String(form.value.yearValue || '').trim()
      payload.limit = form.value.yearLimit
    } else if (mode === 'RECENT') {
      payload.limit = form.value.recentLimit
    } else if (mode === 'REGION') {
      payload.area = form.value.area
      payload.limit = form.value.regionLimit
      if (form.value.area === '日本') {
        const japanYear = String(form.value.japanYear || '').trim()
        const japanSeason = String(form.value.japanSeason || '').trim()
        if (japanYear) payload.year = japanYear
        if (japanSeason) payload.season = japanSeason
      }
    } else {
      payload.startPage = form.value.startPage
      payload.endPage = form.value.endPage
      payload.limit = form.value.catalogLimit || undefined
    }

    const job = await createIngestJob(payload)
    successTip.value = `采集任务已创建：${job.id}`
    jobsPage.value = 1
    selectedJobIds.value = []
    await loadJobs({ page: 1 })
  } catch (e) {
    error.value = getErrorMessage(e, '创建采集任务失败')
  } finally {
    creating.value = false
  }
}

async function runReset() {
  if (!dangerousResetEnabled.value) {
    error.value = '危险操作已锁定，测试阶段默认禁用。确认通过后请开启 CONTENT_RESET_ENABLED 再执行。'
    return
  }

  resetting.value = true
  error.value = ''
  successTip.value = ''

  try {
    const data = await resetContentDomain(resetConfirm.value)
    successTip.value = `清空完成：内容 ${data.animeCount} 条，采集任务 ${data.ingestJobCount} 条（明细 ${data.ingestItemCount}），检索任务 ${data.matchJobCount} 条（明细 ${data.matchItemCount}），候选 ${data.candidateCount} 条。`
    resetConfirm.value = ''
    jobsPage.value = 1
    selectedJobIds.value = []
    await Promise.all([
      loadJobs({ page: 1 }),
      loadOpsGuard(),
    ])
  } catch (e) {
    error.value = getErrorMessage(e, '清空采集库失败')
  } finally {
    resetting.value = false
  }
}

async function loadOpsGuard() {
  guardLoading.value = true
  try {
    const data = await fetchContentOpsGuard()
    opsGuard.value = {
      dangerousResetEnabled: data?.dangerousResetEnabled === true,
    }
  } catch (_error) {
    opsGuard.value = {
      dangerousResetEnabled: false,
    }
  } finally {
    guardLoading.value = false
  }
}

async function stopActiveJobsNow() {
  if (!window.confirm('确认立即停止所有进行中的采集/检索任务？')) return

  stopping.value = true
  error.value = ''
  successTip.value = ''

  try {
    const data = await stopActiveContentJobs({
      reason: '管理员手动停止进行中的采集/检索任务',
    })
    successTip.value = `已停止任务：采集 ${data.stoppedIngestJobs} 个（明细 ${data.stoppedIngestItems}），检索 ${data.stoppedMatchJobs} 个（明细 ${data.stoppedMatchItems}）。`
    await loadJobs({ page: jobsPage.value })
  } catch (e) {
    error.value = getErrorMessage(e, '停止任务失败')
  } finally {
    stopping.value = false
  }
}

function openJob(jobId) {
  router.push(`/content/ingest-jobs/${jobId}`)
}

function toggleJobSelection(jobId, checked) {
  if (!checked) {
    selectedJobIds.value = selectedJobIds.value.filter(id => id !== jobId)
    return
  }

  if (selectedJobIds.value.includes(jobId)) return
  selectedJobIds.value.push(jobId)
}

function togglePageSelectAll(checked) {
  if (!checked) {
    selectedJobIds.value = []
    return
  }

  selectedJobIds.value = jobs.value
    .filter(job => canDeleteJob(job))
    .map(job => job.id)
}

async function reloadJobsAfterDelete() {
  await loadJobs({ page: jobsPage.value })
  if (!jobs.value.length && jobsPage.value > 1) {
    const prevPage = jobsPage.value - 1
    await loadJobs({ page: prevPage })
  }
}

async function removeSingleJob(job) {
  if (!canDeleteJob(job)) return
  if (!window.confirm(`确认删除采集任务 ${job.id}？`)) return

  deletingJobId.value = job.id
  error.value = ''
  successTip.value = ''

  try {
    await deleteIngestJob(job.id)
    selectedJobIds.value = selectedJobIds.value.filter(id => id !== job.id)
    successTip.value = `已删除采集任务：${job.id}`
    await reloadJobsAfterDelete()
  } catch (e) {
    error.value = getErrorMessage(e, '删除采集任务失败')
  } finally {
    deletingJobId.value = ''
  }
}

async function removeSelectedJobs() {
  if (!selectedJobIds.value.length) return
  if (!window.confirm(`确认批量删除 ${selectedJobIds.value.length} 个采集任务？`)) return

  deletingBatch.value = true
  error.value = ''
  successTip.value = ''

  try {
    const data = await batchDeleteIngestJobs(selectedJobIds.value)
    const deletedCount = Number(data?.deletedCount || 0)
    const blockedCount = Number(data?.blockedCount || 0)
    selectedJobIds.value = []
    successTip.value = blockedCount > 0
      ? `批量删除完成：已删 ${deletedCount} 个，${blockedCount} 个运行中/排队中任务未删除。`
      : `批量删除完成：已删 ${deletedCount} 个任务。`
    await reloadJobsAfterDelete()
  } catch (e) {
    error.value = getErrorMessage(e, '批量删除采集任务失败')
  } finally {
    deletingBatch.value = false
  }
}

function goToPage(page) {
  const safePage = Math.max(1, Math.min(jobsPageCount.value, Number(page) || 1))
  if (safePage === jobsPage.value) return
  selectedJobIds.value = []
  scrollToAdminTop()
  loadJobs({ page: safePage })
}

function stopPolling() {
  if (!pollingTimer) return
  clearInterval(pollingTimer)
  pollingTimer = null
}

function startPolling() {
  if (pollingTimer) return
  pollingTimer = setInterval(() => {
    loadJobs({ page: jobsPage.value })
  }, 5000)
}

watch(hasRunningJob, (value) => {
  if (value) {
    startPolling()
  } else {
    stopPolling()
  }
}, { immediate: true })

onMounted(loadJobs)
onMounted(loadOpsGuard)
onBeforeUnmount(stopPolling)
</script>

<template>
  <section>
    <PageHeading title="采集库" subtitle="采集任务中心：创建任务卡并追踪进度，内容编辑与发布请前往内容管理。" />
    <p class="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">
      合规提醒：采集、匹配和发布流程仅用于学习研究。你必须自行确认数据来源合法、版权合规并遵守当地法律法规。
    </p>

    <p v-if="error" class="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-danger">
      {{ error }}
    </p>
    <p v-else-if="successTip" class="mb-4 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
      {{ successTip }}
    </p>

    <div class="mb-4 grid gap-4 xl:grid-cols-[1.4fr_1fr]">
      <section class="af-card p-4">
        <h3 class="mb-3 mt-0 text-base text-ink">新建 Bangumi 采集任务</h3>

        <div class="mb-3 flex flex-wrap items-center gap-2">
          <label class="text-sm text-ink">采集模式</label>
          <select v-model="form.mode" class="af-select w-42">
            <option value="IDS">Bangumi ID 列表</option>
            <option value="KEYWORD">关键词 + 数量</option>
            <option value="YEAR">年份 + 数量</option>
            <option value="RECENT">最近更新 + 数量</option>
            <option value="REGION">区域 + 数量</option>
            <option value="CATALOG">页码区间</option>
          </select>
        </div>

        <div v-if="form.mode === 'IDS'" class="mb-3">
          <label class="text-sm text-ink">Bangumi IDs（支持逗号 / 空格 / 换行）</label>
          <textarea v-model="form.idsText" class="af-input mt-1.5 min-h-32 w-full py-2" placeholder="例如：12345, 67890 或每行一个 ID" />
        </div>

        <div v-else-if="form.mode === 'KEYWORD'" class="mb-3 flex flex-wrap items-end gap-2">
          <label class="text-sm text-ink">关键词
            <input v-model="form.keyword" class="af-input mt-1 w-58" placeholder="例如：高达" />
          </label>
          <label class="text-sm text-ink">采集数量
            <input v-model.number="form.limit" class="af-input mt-1 w-30" type="number" min="1" max="100" />
          </label>
        </div>

        <div v-else-if="form.mode === 'YEAR'" class="mb-3 flex flex-wrap items-end gap-2">
          <label class="text-sm text-ink">年份
            <input v-model="form.yearValue" class="af-input mt-1 w-32" placeholder="例如：2026" />
          </label>
          <label class="text-sm text-ink">采集数量
            <input v-model.number="form.yearLimit" class="af-input mt-1 w-30" type="number" min="1" max="500" />
          </label>
        </div>

        <div v-else-if="form.mode === 'RECENT'" class="mb-3 flex flex-wrap items-end gap-2">
          <label class="text-sm text-ink">采集数量
            <input v-model.number="form.recentLimit" class="af-input mt-1 w-30" type="number" min="1" max="500" />
          </label>
        </div>

        <div v-else-if="form.mode === 'REGION'" class="mb-3 flex flex-wrap items-end gap-2">
          <label class="text-sm text-ink">区域
            <select v-model="form.area" class="af-select mt-1 w-30">
              <option value="日本">日本</option>
              <option value="欧美">欧美</option>
              <option value="中国">中国</option>
            </select>
          </label>
          <label class="text-sm text-ink">采集数量
            <input v-model.number="form.regionLimit" class="af-input mt-1 w-30" type="number" min="1" max="500" />
          </label>
          <label v-if="form.area === '日本'" class="text-sm text-ink">年份（不限）
            <input v-model="form.japanYear" class="af-input mt-1 w-34" placeholder="例如：2026，可留空" />
          </label>
          <label v-if="form.area === '日本'" class="text-sm text-ink">月季
            <select v-model="form.japanSeason" class="af-select mt-1 w-28">
              <option value="">不限</option>
              <option value="1">1月</option>
              <option value="4">4月</option>
              <option value="7">7月</option>
              <option value="10">10月</option>
            </select>
          </label>
        </div>

        <div v-else-if="form.mode === 'CATALOG'" class="mb-3 flex flex-wrap items-end gap-2">
          <label class="text-sm text-ink">起始页
            <input v-model.number="form.startPage" class="af-input mt-1 w-28" type="number" min="1" />
          </label>
          <label class="text-sm text-ink">结束页
            <input v-model.number="form.endPage" class="af-input mt-1 w-28" type="number" min="1" />
          </label>
          <label class="text-sm text-ink">采集上限（可留空）
            <input v-model.number="form.catalogLimit" class="af-input mt-1 w-36" type="number" min="1" max="500" placeholder="不限" />
          </label>
        </div>

        <button class="af-btn" type="button" :disabled="creating" @click="submitCreate">
          <AfIcon v-if="creating" name="spinner" :size="15" title="创建中" class="mr-1.5 text-white" />
          {{ creating ? '创建中...' : '创建采集任务' }}
        </button>
      </section>

      <section class="af-card border-red-200 p-4">
        <h3 class="mb-3 mt-0 text-base text-danger">危险操作</h3>
        <p class="mb-3 text-sm text-muted">
          清空内容域全部数据（内容、采集任务、资源匹配任务）。不会影响账号、角色权限和资源 API 配置。
        </p>
        <p v-if="!dangerousResetEnabled" class="mb-3 rounded-lg border border-yellow-200 bg-yellow-50 px-3 py-2 text-xs text-yellow-700">
          当前为测试保护状态：危险操作已锁定。确认测试通过后，请在后端设置 <code>CONTENT_RESET_ENABLED=true</code> 并重启服务。
        </p>

        <label class="text-sm text-ink">请输入确认词 <code>CLEAR_CONTENT</code>
          <input v-model="resetConfirm" class="af-input mt-1.5 w-full" placeholder="CLEAR_CONTENT" />
        </label>

        <button
          class="af-btn-ghost mt-3 !border-red-200 !text-danger hover:!border-red-500"
          type="button"
          :disabled="stopping"
          @click="stopActiveJobsNow"
        >
          <AfIcon v-if="stopping" name="spinner" :size="12" class="mr-1 text-danger" />
          {{ stopping ? '停止中...' : '先停止进行中任务' }}
        </button>

        <button
          class="af-btn mt-3 !border-red-600 !bg-red-600 hover:!bg-red-700"
          type="button"
          :disabled="resetting || stopping || guardLoading || !dangerousResetEnabled"
          @click="runReset"
        >
          {{ resetting ? '清空中...' : dangerousResetEnabled ? '清空采集库' : '危险操作已锁定' }}
        </button>
      </section>
    </div>

    <section class="af-card p-4">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 class="m-0 text-base text-ink">采集任务卡</h3>
        <button class="af-btn-ghost" type="button" :disabled="loading" @click="loadJobs">刷新</button>
      </div>

      <p v-if="loading" class="text-sm text-muted">正在加载任务...</p>
      <p v-else-if="!jobs.length" class="text-sm text-muted">暂无采集任务，先创建一个任务卡开始。</p>

      <div v-else class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <div
          v-for="job in jobs"
          :key="job.id"
          class="cursor-pointer rounded-card border border-line bg-white p-4 text-left transition hover:border-brand hover:shadow-card"
          role="button"
          tabindex="0"
          @click="openJob(job.id)"
          @keydown.enter="openJob(job.id)"
          @keydown.space.prevent="openJob(job.id)"
        >
          <div class="mb-2 flex items-start justify-between gap-2">
            <div class="min-w-0 flex-1">
              <div class="mb-1 flex items-center gap-2">
                <input
                  type="checkbox"
                  :disabled="!canDeleteJob(job) || deletingBatch"
                  :checked="selectedJobIds.includes(job.id)"
                  @click.stop
                  @change="toggleJobSelection(job.id, $event.target.checked)"
                />
                <strong class="truncate text-sm text-ink">{{ job.id }}</strong>
              </div>
              <p class="m-0 text-xs text-muted">{{ getSourceSummary(job) }}</p>
            </div>

            <div class="ml-2 inline-flex items-center gap-1.5">
              <AfIcon
                v-if="isIngesting(job)"
                name="spinner"
                :size="13"
                title="正在采集"
                class="text-brand"
              />
              <StatusPill :value="job.status" />
            </div>
          </div>

          <div class="grid grid-cols-2 gap-2 text-xs">
            <div>总数：<strong class="text-ink">{{ job.totalItems }}</strong></div>
            <div>已完成：<strong class="text-ink">{{ job.completedItems }}</strong></div>
            <div>已检索：<strong class="text-ink">{{ getSearchedCount(job) }}</strong></div>
            <div>成功：<strong class="text-ink">{{ job.successItems }}</strong></div>
            <div>未检索：<strong class="text-ink">{{ getUnsearchedCount(job) }}</strong></div>
            <div>触发人：<strong class="text-ink">{{ job.triggeredBy?.username || '-' }}</strong></div>
          </div>

          <div class="mt-3 flex items-center justify-between border-t border-line pt-2">
            <span class="text-xs text-muted">创建：{{ formatDate(job.createdAt) }}</span>
            <button
              class="af-btn-ghost !px-2 !py-1 !text-xs"
              type="button"
              :disabled="!canDeleteJob(job) || deletingBatch || deletingJobId === job.id"
              @click.stop="removeSingleJob(job)"
            >
              <AfIcon v-if="deletingJobId === job.id" name="spinner" :size="12" class="mr-1 text-danger" />
              {{ deletingJobId === job.id ? '删除中...' : '删除' }}
            </button>
          </div>
        </div>
      </div>

      <div v-if="jobs.length" class="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <div class="inline-flex items-center gap-2 text-sm">
          <label class="inline-flex items-center gap-1.5 text-ink">
            <input
              type="checkbox"
              :checked="allPageDeletableSelected"
              :disabled="!pageHasDeletableJobs || deletingBatch"
              @change="togglePageSelectAll($event.target.checked)"
            />
            全选本页可删
          </label>
          <span class="text-muted">已选 {{ selectedJobIds.length }} 项</span>
        </div>

        <div class="inline-flex items-center gap-2">
          <button
            class="af-btn-ghost !px-2 !py-1 !text-xs !border-red-200 !text-danger hover:!border-red-500"
            type="button"
            :disabled="!selectedJobIds.length || deletingBatch"
            @click="removeSelectedJobs"
          >
            <AfIcon v-if="deletingBatch" name="spinner" :size="12" class="mr-1 text-danger" />
            {{ deletingBatch ? '批量删除中...' : '批量删除' }}
          </button>
          <span class="text-xs text-muted">仅支持删除已结束任务</span>
        </div>
      </div>

      <div v-if="jobsPageCount > 1" class="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-sm">
        <span class="text-muted">第 {{ jobsPage }} / {{ jobsPageCount }} 页，共 {{ jobsTotal }} 个任务</span>
        <div class="inline-flex items-center gap-2">
          <button class="af-btn-ghost !px-2 !py-1 !text-xs" type="button" :disabled="loading || jobsPage <= 1" @click="goToPage(jobsPage - 1)">
            上一页
          </button>
          <button class="af-btn-ghost !px-2 !py-1 !text-xs" type="button" :disabled="loading || jobsPage >= jobsPageCount" @click="goToPage(jobsPage + 1)">
            下一页
          </button>
        </div>
      </div>
    </section>
  </section>
</template>
