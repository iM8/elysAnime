<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import PageHeading from '@/components/PageHeading.vue'
import StatusPill from '@/components/StatusPill.vue'
import { AfIcon } from '@/components/icons'
import { fetchMatchJobs, retryMatchJob } from '@/services/api'
import { getErrorMessage } from '@/utils/error'
import { scrollToAdminTop } from '@/utils/scroll'

const router = useRouter()
const JOBS_PAGE_SIZE = 18

const loading = ref(false)
const retryingJobId = ref('')
const error = ref('')
const successTip = ref('')
const jobs = ref([])
const jobsPage = ref(1)
const jobsPageCount = ref(1)
const jobsTotal = ref(0)
let pollingTimer = null

const hasRunningJob = computed(() => {
  return jobs.value.some(job => isRunningStatus(job?.status))
})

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

function getPendingCount(job) {
  const total = Number(job?.totalItems) || 0
  const completed = Number(job?.completedItems) || 0
  return Math.max(0, total - completed)
}

function getRetryableCount(job) {
  const failed = Number(job?.failedItems)
  if (Number.isFinite(failed) && failed >= 0) return failed
  return 0
}

async function loadJobs({ page = jobsPage.value, silent = false } = {}) {
  if (!silent) loading.value = true
  error.value = ''

  try {
    const data = await fetchMatchJobs({ page, pageSize: JOBS_PAGE_SIZE })
    jobsPage.value = Math.max(1, Number(data?.page) || 1)
    jobsPageCount.value = Math.max(1, Number(data?.pageCount) || 1)
    jobsTotal.value = Math.max(0, Number(data?.total) || 0)
    jobs.value = data.items || []
  } catch (e) {
    error.value = getErrorMessage(e, '任务列表加载失败')
  } finally {
    if (!silent) loading.value = false
  }
}

function openJob(jobId) {
  router.push(`/match-jobs/${jobId}`)
}

async function retry(jobId) {
  retryingJobId.value = jobId
  error.value = ''
  successTip.value = ''

  try {
    const nextJob = await retryMatchJob(jobId)
    successTip.value = `重试任务已创建：${nextJob.id}`
    jobsPage.value = 1
    await loadJobs({ page: 1 })
  } catch (e) {
    error.value = getErrorMessage(e, '重试失败')
  } finally {
    retryingJobId.value = ''
  }
}

function goToPage(page) {
  const safePage = Math.max(1, Math.min(jobsPageCount.value, Number(page) || 1))
  if (safePage === jobsPage.value) return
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
    loadJobs({ page: jobsPage.value, silent: true })
  }, 5000)
}

watch(hasRunningJob, (value) => {
  if (value) {
    startPolling()
  } else {
    stopPolling()
  }
}, { immediate: true })

onMounted(() => {
  loadJobs()
})

onBeforeUnmount(stopPolling)
</script>

<template>
  <section>
    <PageHeading title="资源检索任务" subtitle="任务卡追踪资源匹配进度，点击任务卡进入任务详情页。" />

    <p v-if="error" class="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-danger">
      {{ error }}
    </p>
    <p v-else-if="successTip" class="mb-4 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
      {{ successTip }}
    </p>

    <section class="af-card p-4">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 class="m-0 text-base text-ink">任务卡列表</h3>
        <button class="af-btn-ghost" type="button" :disabled="loading" @click="loadJobs({ page: jobsPage })">
          <AfIcon v-if="loading" name="spinner" :size="12" class="mr-1 text-brand" />
          {{ loading ? '刷新中...' : '刷新' }}
        </button>
      </div>

      <p class="mb-3 text-xs text-muted">第 {{ jobsPage }} / {{ jobsPageCount }} 页，共 {{ jobsTotal }} 个任务</p>

      <p v-if="loading && !jobs.length" class="inline-flex items-center gap-1.5 text-sm text-muted">
        <AfIcon name="spinner" :size="13" class="text-brand" />
        正在加载任务...
      </p>
      <p v-else-if="!jobs.length" class="text-sm text-muted">暂无资源检索任务。</p>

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
              <strong class="mb-1 block truncate text-sm text-ink">{{ job.id }}</strong>
              <p class="m-0 text-xs text-muted">模式：{{ job.mode || '-' }}</p>
            </div>

            <div class="ml-2 inline-flex items-center gap-1.5">
              <AfIcon
                v-if="isRunningStatus(job.status)"
                name="spinner"
                :size="13"
                title="任务进行中"
                class="text-brand"
              />
              <StatusPill :value="job.status" />
            </div>
          </div>

          <div class="grid grid-cols-2 gap-2 text-xs">
            <div>总数：<strong class="text-ink">{{ job.totalItems }}</strong></div>
            <div>已完成：<strong class="text-ink">{{ job.completedItems }}</strong></div>
            <div>待处理：<strong class="text-ink">{{ getPendingCount(job) }}</strong></div>
            <div>成功：<strong class="text-ink">{{ job.successItems }}</strong></div>
            <div>失败：<strong class="text-ink">{{ job.failedItems }}</strong></div>
            <div>触发人：<strong class="text-ink">{{ job.triggeredBy?.username || '-' }}</strong></div>
          </div>

          <div class="mt-3 flex items-center justify-between border-t border-line pt-2">
            <span class="text-xs text-muted">创建：{{ formatDate(job.createdAt) }}</span>
            <button
              class="af-btn-ghost !px-2 !py-1 !text-xs"
              type="button"
              :disabled="retryingJobId === job.id || !getRetryableCount(job)"
              @click.stop="retry(job.id)"
            >
              <AfIcon v-if="retryingJobId === job.id" name="spinner" :size="12" class="mr-1 text-brand" />
              {{ retryingJobId === job.id ? '重试中...' : '重试失败项' }}
            </button>
          </div>
        </div>
      </div>

      <div v-if="jobsPageCount > 1" class="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
        <button class="af-btn-ghost !px-2 !py-1 !text-xs" type="button" :disabled="loading || jobsPage <= 1" @click="goToPage(jobsPage - 1)">
          上一页
        </button>
        <button class="af-btn-ghost !px-2 !py-1 !text-xs" type="button" :disabled="loading || jobsPage >= jobsPageCount" @click="goToPage(jobsPage + 1)">
          下一页
        </button>
      </div>
    </section>
  </section>
</template>
