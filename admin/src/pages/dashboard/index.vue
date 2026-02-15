<script setup>
import { onMounted, ref, computed } from 'vue'
import PageHeading from '@/components/PageHeading.vue'
import StatCard from '@/components/StatCard.vue'
import { fetchOverviewStats } from '@/services/api'
import { getErrorMessage } from '@/utils/error'

const loading = ref(false)
const error = ref('')
const stats = ref(null)

const cardKeys = [
  ['总内容', 'total'],
  ['已发布', 'published'],
  ['待审核', 'pendingReview'],
  ['已屏蔽', 'blocked'],
  ['有资源', 'hasResource'],
  ['待资源审核', 'needsReview'],
  ['自动绑定率', 'autoBoundRate'],
]

const followupCardKeys = [
  ['跟更服务', 'serviceStatus'],
  ['连载中已发布', 'publishedOngoing'],
  ['当前应跟更', 'dueCount'],
  ['近24小时有变更', 'updated24h'],
  ['队列待处理', 'pendingCount'],
  ['最近执行更新数', 'updatedLastRun'],
  ['最近执行失败数', 'failedLastRun'],
  ['连续失败次数', 'consecutiveFailures'],
  ['熔断状态', 'circuitBreakerStatus'],
  ['最近执行时间', 'lastRunAt'],
]

function formatDateTime(value) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleString('zh-CN', { hour12: false })
}

const followupData = computed(() => stats.value?.followup || {})

const circuitBreakerActive = computed(() => followupData.value.circuitBreakerActive === true)

const serviceStatusLabel = computed(() => {
  const f = followupData.value
  if (f.enabled !== true) return '已关闭'
  if (f.circuitBreakerActive) return '已熔断'
  return f.processing === true ? '运行中' : '待机'
})

const serviceStatusVariant = computed(() => {
  const f = followupData.value
  if (f.enabled !== true) return 'muted'
  if (f.circuitBreakerActive) return 'danger'
  return f.processing === true ? 'success' : 'default'
})

const pendingQueueLabel = computed(() => {
  const f = followupData.value
  const count = Math.max(0, Number(f.pendingCount) || 0)
  const max = Math.max(0, Number(f.pendingMax) || 0)
  if (!max) return count
  return `${count} / ${max}`
})

const pendingQueueVariant = computed(() => {
  const f = followupData.value
  const count = Number(f.pendingCount) || 0
  const max = Number(f.pendingMax) || 0
  if (max > 0 && count >= max) return 'danger'
  if (max > 0 && count >= max * 0.8) return 'warning'
  return 'default'
})

function getFollowupCardValue(key) {
  const followup = followupData.value
  if (key === 'serviceStatus') return serviceStatusLabel.value
  if (key === 'pendingCount') return pendingQueueLabel.value
  if (key === 'lastRunAt') return formatDateTime(followup.lastRunAt)
  if (key === 'circuitBreakerStatus') {
    if (!followup.circuitBreakerActive) return '正常'
    return `恢复于 ${formatDateTime(followup.circuitBreakerUntil)}`
  }
  return followup[key] ?? 0
}

function getFollowupCardVariant(key) {
  const followup = followupData.value
  if (key === 'serviceStatus') return serviceStatusVariant.value
  if (key === 'pendingCount') return pendingQueueVariant.value
  if (key === 'failedLastRun') {
    const val = Number(followup.failedLastRun) || 0
    return val > 0 ? 'warning' : 'default'
  }
  if (key === 'consecutiveFailures') {
    const val = Number(followup.consecutiveFailures) || 0
    if (val >= 5) return 'danger'
    if (val >= 3) return 'warning'
    return 'default'
  }
  if (key === 'circuitBreakerStatus') {
    return followup.circuitBreakerActive ? 'danger' : 'success'
  }
  return 'default'
}

async function loadData() {
  loading.value = true
  error.value = ''
  try {
    stats.value = await fetchOverviewStats()
  } catch (e) {
    error.value = getErrorMessage(e, '统计加载失败')
  } finally {
    loading.value = false
  }
}

onMounted(loadData)
</script>

<template>
  <section>
    <PageHeading title="统计中心" subtitle="内容、资源与跟更状态总览，便于日常巡检。" />

    <div v-if="error" class="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-danger">
      {{ error }}
    </div>

    <div v-if="loading" class="af-card p-4 text-sm text-muted">
      正在加载统计数据...
    </div>

    <div v-else-if="stats" class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
      <StatCard
        v-for="item in cardKeys"
        :key="item[1]"
        :title="item[0]"
        :value="item[1] === 'autoBoundRate' ? `${stats[item[1]] || 0}%` : (stats[item[1]] ?? 0)"
      />
    </div>

    <section v-if="stats?.followup" class="mt-4">
      <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 class="m-0 text-sm text-ink">内容跟更监控</h3>
        <div class="flex items-center gap-3">
          <span
            v-if="circuitBreakerActive"
            class="rounded-full bg-red-100 px-2 py-0.5 text-xs font-500 text-danger"
          >
            熔断保护中
          </span>
          <span class="text-xs text-muted">跟更阈值：{{ stats.followup.minSyncIntervalMinutes || 0 }} 分钟</span>
        </div>
      </div>
      <div class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
        <StatCard
          v-for="item in followupCardKeys"
          :key="`followup-${item[1]}`"
          :title="item[0]"
          :value="getFollowupCardValue(item[1])"
          :variant="getFollowupCardVariant(item[1])"
        />
      </div>
    </section>
  </section>
</template>
