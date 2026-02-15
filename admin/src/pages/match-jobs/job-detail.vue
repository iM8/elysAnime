<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PageHeading from '@/components/PageHeading.vue'
import StatusPill from '@/components/StatusPill.vue'
import { AfIcon } from '@/components/icons'
import { fetchMatchJobDetail, retryMatchJob } from '@/services/api'
import { getErrorMessage } from '@/utils/error'

const route = useRoute()
const router = useRouter()

const loadingJob = ref(false)
const retrying = ref(false)
const error = ref('')
const successTip = ref('')
const job = ref(null)
let pollingTimer = null

const jobId = computed(() => String(route.params.jobId || '').trim())
const retryableCount = computed(() => getRetryableCount(job.value))
const selectedApis = computed(() => getSelectedApis(job.value))

function formatDate(value) {
  if (!value) return '-'

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleString('zh-CN', { hour12: false })
}

function isRunningStatus(status) {
  const normalized = String(status || '').toUpperCase()
  return normalized === 'PENDING' || normalized === 'RUNNING'
}

function getPendingCount(targetJob) {
  const total = Number(targetJob?.totalItems) || 0
  const completed = Number(targetJob?.completedItems) || 0
  return Math.max(0, total - completed)
}

function getRetryableCount(targetJob) {
  const failed = Number(targetJob?.failedItems)
  if (Number.isFinite(failed) && failed >= 0) return failed

  const items = Array.isArray(targetJob?.items) ? targetJob.items : []
  return items.filter(item => ['FAILED', 'NO_MATCH'].includes(String(item?.status || '').toUpperCase())).length
}

function getSelectedApis(targetJob) {
  const selected = Array.isArray(targetJob?.selectedApis) ? targetJob.selectedApis : []
  if (selected.length) {
    return selected.map((item) => ({
      id: String(item?.id || ''),
      name: String(item?.name || item?.id || '').trim(),
      enabled: item?.enabled === true,
    })).filter((item) => item.id)
  }

  const ids = Array.isArray(targetJob?.apiIdsJson) ? targetJob.apiIdsJson : []
  return ids.map((id) => {
    const text = String(id || '').trim()
    return {
      id: text,
      name: text,
      enabled: true,
    }
  }).filter((item) => item.id)
}

async function loadJob({ silent = false } = {}) {
  if (!jobId.value) return

  if (!silent) loadingJob.value = true
  try {
    job.value = await fetchMatchJobDetail(jobId.value)
  } catch (e) {
    error.value = getErrorMessage(e, '任务明细加载失败')
  } finally {
    if (!silent) loadingJob.value = false
  }
}

async function retryCurrentJob() {
  if (!jobId.value || !retryableCount.value) return

  retrying.value = true
  error.value = ''
  successTip.value = ''
  try {
    const nextJob = await retryMatchJob(jobId.value)
    successTip.value = `重试任务已创建：${nextJob.id}`
    router.push(`/match-jobs/${nextJob.id}`)
  } catch (e) {
    error.value = getErrorMessage(e, '重试失败')
  } finally {
    retrying.value = false
  }
}

function stopPolling() {
  if (!pollingTimer) return
  clearInterval(pollingTimer)
  pollingTimer = null
}

function startPolling() {
  if (pollingTimer) return
  pollingTimer = setInterval(() => {
    loadJob({ silent: true })
  }, 5000)
}

watch(jobId, async () => {
  error.value = ''
  successTip.value = ''
  job.value = null
  await loadJob()
}, { immediate: true })

watch(() => job.value?.status, (status) => {
  if (isRunningStatus(status)) {
    startPolling()
  } else {
    stopPolling()
  }
}, { immediate: true })

onBeforeUnmount(stopPolling)
</script>

<template>
  <section>
    <PageHeading title="资源检索任务详情" subtitle="查看任务明细，定位失败项并发起重试任务。" />

    <p v-if="error" class="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-danger">
      {{ error }}
    </p>
    <p v-else-if="successTip" class="mb-4 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
      {{ successTip }}
    </p>

    <section class="af-card mb-4 p-4">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <button class="af-btn-ghost" type="button" @click="router.push('/match-jobs')">
          返回任务列表
        </button>
        <div class="inline-flex items-center gap-2">
          <button class="af-btn-ghost !px-2 !py-1 !text-xs" type="button" :disabled="loadingJob" @click="loadJob">
            <AfIcon v-if="loadingJob" name="spinner" :size="12" class="mr-1 text-brand" />
            {{ loadingJob ? '刷新中...' : '刷新明细' }}
          </button>
          <button
            class="af-btn-ghost !px-2 !py-1 !text-xs"
            type="button"
            :disabled="retrying || !retryableCount"
            @click="retryCurrentJob"
          >
            <AfIcon v-if="retrying" name="spinner" :size="12" class="mr-1 text-brand" />
            {{ retrying ? '重试中...' : `重试失败项（${retryableCount}）` }}
          </button>
        </div>
      </div>

      <p v-if="loadingJob && !job" class="inline-flex items-center gap-1.5 text-sm text-muted">
        <AfIcon name="spinner" :size="13" class="text-brand" />
        正在加载任务明细...
      </p>

      <template v-else-if="job">
        <div class="mb-3 flex flex-wrap items-center gap-2">
          <strong class="text-sm text-ink">任务ID：{{ job.id }}</strong>
          <AfIcon
            v-if="isRunningStatus(job.status)"
            name="spinner"
            :size="13"
            title="任务进行中"
            class="text-brand"
          />
          <StatusPill :value="job.status" />
          <span class="text-xs text-muted">模式：{{ job.mode || '-' }}</span>
          <span class="text-xs text-muted">资源API：</span>
          <div class="flex flex-wrap items-center gap-1">
            <span v-if="!selectedApis.length" class="text-xs text-muted">-</span>
            <span
              v-for="api in selectedApis"
              :key="api.id"
              class="rounded-full border border-line bg-white px-2 py-0.5 text-xs text-ink"
            >
              {{ api.name }}<span v-if="!api.enabled" class="text-danger">（停用）</span>
            </span>
          </div>
        </div>

        <div class="grid gap-2 text-sm md:grid-cols-2 xl:grid-cols-3">
          <div>总数：<strong class="text-ink">{{ job.totalItems }}</strong></div>
          <div>已完成：<strong class="text-ink">{{ job.completedItems }}</strong></div>
          <div>待处理：<strong class="text-ink">{{ getPendingCount(job) }}</strong></div>
          <div>成功：<strong class="text-ink">{{ job.successItems }}</strong></div>
          <div>失败：<strong class="text-ink">{{ job.failedItems }}</strong></div>
          <div>触发人：<strong class="text-ink">{{ job.triggeredBy?.username || '-' }}</strong></div>
          <div>创建时间：<strong class="text-ink">{{ formatDate(job.createdAt) }}</strong></div>
          <div>开始时间：<strong class="text-ink">{{ formatDate(job.startedAt) }}</strong></div>
          <div>完成时间：<strong class="text-ink">{{ formatDate(job.finishedAt) }}</strong></div>
        </div>
      </template>
    </section>

    <section class="af-card p-4">
      <h3 class="mb-3 mt-0 text-base text-ink">任务条目明细</h3>
      <div class="table-wrap">
        <table class="af-table min-w-640px">
          <thead>
            <tr>
              <th>条目</th>
              <th>状态</th>
              <th>匹配分</th>
              <th>最佳 API</th>
              <th>错误信息</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in job?.items || []" :key="item.id">
              <td>{{ item.anime?.title || item.animeId || '-' }}</td>
              <td>
                <span class="inline-flex items-center gap-1.5">
                  <AfIcon v-if="isRunningStatus(item.status)" name="pulse-dots" :size="12" class="text-brand" />
                  <StatusPill :value="item.status" />
                </span>
              </td>
              <td>{{ item.bestScore ?? '-' }}</td>
              <td>{{ item.bestApiId || '-' }}</td>
              <td>{{ item.errorMessage || '-' }}</td>
            </tr>
            <tr v-if="!(job?.items || []).length">
              <td colspan="5" class="text-center text-sm text-muted">
                暂无任务条目。
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </section>
</template>
