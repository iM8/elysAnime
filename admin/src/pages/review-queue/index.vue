<script setup>
import { onMounted, ref } from 'vue'
import PageHeading from '@/components/PageHeading.vue'
import { confirmCandidate, fetchReviewQueue, rejectCandidate } from '@/services/api'
import { getErrorMessage } from '@/utils/error'

const loading = ref(false)
const error = ref('')
const rows = ref([])

async function loadData() {
  loading.value = true
  error.value = ''
  try {
    const data = await fetchReviewQueue({ page: 1, pageSize: 100 })
    rows.value = data.items || []
  } catch (e) {
    error.value = getErrorMessage(e, '审核队列加载失败')
  } finally {
    loading.value = false
  }
}

async function confirmRow(id) {
  try {
    await confirmCandidate(id)
    await loadData()
  } catch (e) {
    error.value = getErrorMessage(e, '确认失败')
  }
}

async function rejectRow(id) {
  try {
    await rejectCandidate(id)
    await loadData()
  } catch (e) {
    error.value = getErrorMessage(e, '驳回失败')
  }
}

onMounted(loadData)
</script>

<template>
  <section>
    <PageHeading title="待确认匹配" subtitle="处理低置信度候选资源，确认绑定或驳回。" />

    <p v-if="error" class="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-danger">
      {{ error }}
    </p>

    <section class="af-card p-4">
      <p v-if="loading" class="text-sm text-muted">正在加载...</p>
      <div v-else class="table-wrap">
        <table class="af-table">
          <thead>
            <tr>
              <th>内容</th>
              <th>资源站</th>
              <th>候选标题</th>
              <th>分数</th>
              <th>vodId</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.id">
              <td>{{ row.anime?.title || '-' }}</td>
              <td>{{ row.api?.name || '-' }}</td>
              <td>{{ row.title }}</td>
              <td>{{ row.score }}</td>
              <td>{{ row.vodId }}</td>
              <td>
                <div class="flex flex-wrap gap-1.5">
                  <button class="af-btn-ghost !px-2 !py-1 !text-xs" type="button" @click="confirmRow(row.id)">确认绑定</button>
                  <button class="af-btn-ghost !px-2 !py-1 !text-xs" type="button" @click="rejectRow(row.id)">驳回</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </section>
</template>
