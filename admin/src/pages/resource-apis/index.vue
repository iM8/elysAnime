<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import PageHeading from '@/components/PageHeading.vue'
import StatusPill from '@/components/StatusPill.vue'
import {
  createResourceApi,
  fetchResourceApis,
  testResourceApi,
  toggleResourceApi,
  updateResourceApi,
} from '@/services/api'
import { getErrorMessage } from '@/utils/error'

const loading = ref(false)
const error = ref('')
const rows = ref([])
const testingById = ref({})
const testNoticeById = ref({})
const testNoticeTimers = new Map()

const form = ref({
  id: '',
  name: '',
  baseUrl: '',
  priority: 100,
  timeoutMs: 12000,
  enabled: true,
  headersJson: '{}',
})

function resetForm() {
  form.value = {
    id: '',
    name: '',
    baseUrl: '',
    priority: 100,
    timeoutMs: 12000,
    enabled: true,
    headersJson: '{}',
  }
}

function pickRow(row) {
  form.value = {
    id: row.id,
    name: row.name,
    baseUrl: row.baseUrl,
    priority: row.priority,
    timeoutMs: row.timeoutMs,
    enabled: row.enabled,
    headersJson: JSON.stringify(row.headersJson || {}, null, 2),
  }
}

async function loadData() {
  loading.value = true
  error.value = ''
  try {
    const data = await fetchResourceApis({ page: 1, pageSize: 100 })
    rows.value = data.items || []
  } catch (e) {
    error.value = getErrorMessage(e, '资源 API 列表加载失败')
  } finally {
    loading.value = false
  }
}

async function submit() {
  error.value = ''
  try {
    const payload = {
      name: form.value.name,
      baseUrl: form.value.baseUrl,
      priority: Number(form.value.priority) || 100,
      timeoutMs: Number(form.value.timeoutMs) || 12000,
      enabled: form.value.enabled,
      headersJson: form.value.headersJson,
    }

    if (form.value.id) {
      await updateResourceApi(form.value.id, payload)
    } else {
      await createResourceApi(payload)
    }

    await loadData()
    resetForm()
  } catch (e) {
    error.value = getErrorMessage(e, '保存失败')
  }
}

async function switchStatus(row) {
  try {
    await toggleResourceApi(row.id, !row.enabled)
    await loadData()
  } catch (e) {
    error.value = getErrorMessage(e, '状态切换失败')
  }
}

async function runTest(row) {
  const rowId = String(row?.id || '').trim()
  if (!rowId || testingById.value[rowId]) return

  testingById.value[rowId] = true
  try {
    const result = await testResourceApi(rowId, { keyword: '鬼灭之刃' })
    const isOk = result?.ok === true
    const successMessage = `测试成功：命中 ${Number(result?.resultCount) || 0} 条，耗时 ${Number(result?.elapsedMs) || 0}ms`
    const failReason = [result?.message, result?.statusCode ? `HTTP ${result.statusCode}` : '']
      .map((item) => String(item || '').trim())
      .filter(Boolean)
      .join('；')

    showRowNotice(rowId, {
      ok: isOk,
      text: isOk ? successMessage : `测试失败：${failReason || '请求失败'}`,
    })
  } catch (e) {
    showRowNotice(rowId, {
      ok: false,
      text: `测试失败：${getErrorMessage(e, '请求失败')}`,
    })
  } finally {
    testingById.value[rowId] = false
  }
}

function clearRowNoticeTimer(rowId) {
  const timer = testNoticeTimers.get(rowId)
  if (!timer) return
  clearTimeout(timer)
  testNoticeTimers.delete(rowId)
}

function showRowNotice(rowId, notice) {
  clearRowNoticeTimer(rowId)
  testNoticeById.value[rowId] = notice
  const timer = setTimeout(() => {
    delete testNoticeById.value[rowId]
    testNoticeTimers.delete(rowId)
  }, 5000)
  testNoticeTimers.set(rowId, timer)
}

onMounted(loadData)

onBeforeUnmount(() => {
  testNoticeTimers.forEach((timer) => clearTimeout(timer))
  testNoticeTimers.clear()
})
</script>

<template>
  <section>
    <PageHeading title="资源 API 管理" subtitle="维护可用资源站与探活参数，支持在线测试。" />
    <p class="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">
      合规提醒：请仅接入你已获授权或可合法使用的数据源。默认示例配置仅用于学习，不得用于侵权传播或任何违法用途。
    </p>

    <p v-if="error" class="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-danger">
      {{ error }}
    </p>

    <div class="grid gap-4 xl:grid-cols-[360px_1fr]">
      <form class="af-card flex flex-col gap-3 p-4" @submit.prevent="submit">
        <h3 class="m-0 text-base text-ink">{{ form.id ? '编辑资源 API' : '新增资源 API' }}</h3>
        <label class="text-sm text-ink">名称 <input v-model="form.name" class="af-input mt-1 w-full" required /></label>
        <label class="text-sm text-ink">Base URL <input v-model="form.baseUrl" class="af-input mt-1 w-full" required /></label>
        <label class="text-sm text-ink">优先级 <input v-model.number="form.priority" class="af-input mt-1 w-full" type="number" min="1" /></label>
        <label class="text-sm text-ink">超时(ms) <input v-model.number="form.timeoutMs" class="af-input mt-1 w-full" type="number" min="1000" /></label>
        <label class="text-sm text-ink">Headers JSON <textarea v-model="form.headersJson" class="mt-1 min-h-24 w-full rounded-lg border border-line p-3 text-sm outline-none focus:border-brand" /></label>
        <label class="inline-flex items-center gap-2 text-sm text-ink"><input v-model="form.enabled" type="checkbox" /> 启用</label>
        <div class="flex gap-2">
          <button class="af-btn" type="submit">保存</button>
          <button class="af-btn-ghost" type="button" @click="resetForm">重置</button>
        </div>
      </form>

      <section class="af-card p-4">
        <h3 class="mb-3 mt-0 text-base text-ink">资源 API 列表</h3>
        <p v-if="loading" class="text-sm text-muted">正在加载...</p>
        <div v-else class="table-wrap">
          <table class="af-table">
            <thead>
              <tr>
                <th>名称</th>
                <th>地址</th>
                <th>优先级</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in rows" :key="row.id">
                <td>{{ row.name }}</td>
                <td class="truncate">{{ row.baseUrl }}</td>
                <td>{{ row.priority }}</td>
                <td>
                  <StatusPill :value="row.enabled ? 'READY' : 'BLOCKED'" />
                </td>
                <td>
                  <div class="flex flex-wrap gap-1.5">
                    <button class="af-btn-ghost !px-2 !py-1 !text-xs" type="button" @click="pickRow(row)">编辑</button>
                    <button class="af-btn-ghost !px-2 !py-1 !text-xs" type="button" @click="switchStatus(row)">{{ row.enabled ? '停用' : '启用' }}</button>
                    <button
                      class="af-btn-ghost !px-2 !py-1 !text-xs"
                      type="button"
                      :disabled="testingById[row.id]"
                      @click="runTest(row)"
                    >
                      {{ testingById[row.id] ? '测试中...' : '测试' }}
                    </button>
                  </div>
                  <p
                    v-if="testNoticeById[row.id]"
                    class="mt-1.5 text-xs leading-5"
                    :class="testNoticeById[row.id].ok ? 'text-green-700' : 'text-danger'"
                  >
                    {{ testNoticeById[row.id].text }}
                  </p>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  </section>
</template>
