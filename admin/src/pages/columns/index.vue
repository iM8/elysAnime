<script setup>
import { onMounted, ref } from 'vue'
import PageHeading from '@/components/PageHeading.vue'
import { AfIcon } from '@/components/icons'
import {
  createColumn,
  deleteColumn,
  fetchColumns,
  reorderColumns,
  updateColumn,
} from '@/services/api'
import { getErrorMessage } from '@/utils/error'

const loading = ref(false)
const error = ref('')
const rows = ref([])
const showForm = ref(false)
const dragIndex = ref(-1)
const dropIndex = ref(-1)

const form = ref({
  id: '',
  name: '',
  slug: '',
  description: '',
  enabled: true,
  allowNoResource: true,
})

function resetForm() {
  form.value = {
    id: '',
    name: '',
    slug: '',
    description: '',
    enabled: true,
    allowNoResource: true,
  }
}

function openCreate() {
  resetForm()
  showForm.value = true
}

function closeForm() {
  resetForm()
  showForm.value = false
}

function pick(row) {
  if (isSystemColumn(row)) return

  form.value = {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    enabled: row.enabled,
    allowNoResource: row.allowNoResource,
  }
  showForm.value = true
}

function isSystemColumn(row) {
  const slug = String(row?.slug || '').trim()
  return slug === 'recent-updates' || slug === 'home-swiper'
}

async function loadData() {
  loading.value = true
  error.value = ''
  try {
    rows.value = await fetchColumns()
  } catch (e) {
    error.value = getErrorMessage(e, '栏目列表加载失败')
  } finally {
    loading.value = false
  }
}

async function submit() {
  try {
    const payload = {
      name: form.value.name,
      slug: form.value.slug,
      description: form.value.description,
      enabled: form.value.enabled,
      allowNoResource: form.value.allowNoResource,
    }

    if (form.value.id) {
      await updateColumn(form.value.id, payload)
    } else {
      await createColumn(payload)
    }

    await loadData()
    closeForm()
  } catch (e) {
    error.value = getErrorMessage(e, '保存失败')
  }
}

async function handleDelete(row) {
  if (isSystemColumn(row)) return
  if (!confirm(`确定删除栏目「${row.name}」？下属内容分配也会被清除。`)) return
  try {
    await deleteColumn(row.id)
    if (form.value.id === row.id) resetForm()
    await loadData()
  } catch (e) {
    error.value = getErrorMessage(e, '删除失败')
  }
}

function onDragStart(index) {
  if (isSystemColumn(rows.value[index])) return
  dragIndex.value = index
}

function onDragOver(index) {
  if (dragIndex.value < 0) return
  dropIndex.value = index
}

function onDragLeave() {
  dropIndex.value = -1
}

async function onDrop(index) {
  const from = dragIndex.value
  dropIndex.value = -1
  dragIndex.value = -1
  if (from < 0 || from === index) return

  const list = [...rows.value]
  const [moved] = list.splice(from, 1)
  list.splice(index, 0, moved)
  rows.value = list

  try {
    await reorderColumns(list.map((r) => r.id))
    await loadData()
  } catch (e) {
    error.value = getErrorMessage(e, '排序保存失败')
    await loadData()
  }
}

function onDragEnd() {
  dragIndex.value = -1
  dropIndex.value = -1
}

onMounted(loadData)
</script>

<template>
  <section>
    <PageHeading title="栏目管理" subtitle="配置栏目展示规则；首页轮播内容请到内容管理里批量分配到“首页轮播”栏目。" />

    <p v-if="error" class="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-danger">
      {{ error }}
    </p>

    <div class="flex gap-4">
      <section class="af-card min-w-0 flex-1 p-4">
        <div class="mb-3 flex items-center justify-between">
          <h3 class="m-0 text-base text-ink">栏目列表</h3>
          <button v-if="!showForm" class="af-btn !text-sm" type="button" @click="openCreate">新增栏目</button>
        </div>
        <p v-if="loading" class="text-sm text-muted">正在加载...</p>
        <div v-else class="table-wrap">
          <table class="af-table">
            <thead>
              <tr>
                <th class="!w-8"></th>
                <th>名称</th>
                <th>Slug</th>
                <th>状态</th>
                <th>允许无资源</th>
                <th>内容数</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(row, index) in rows"
                :key="row.id"
                :class="{ 'opacity-50': dragIndex === index, 'border-t-2 !border-t-blue-400': dropIndex === index && dragIndex !== index }"
                :draggable="!isSystemColumn(row)"
                @dragstart="onDragStart(index)"
                @dragover.prevent="onDragOver(index)"
                @dragleave="onDragLeave"
                @drop.prevent="onDrop(index)"
                @dragend="onDragEnd"
              >
                <td>
                  <AfIcon
                    v-if="!isSystemColumn(row)"
                    name="drag-handle"
                    :size="16"
                    class="cursor-grab text-muted opacity-50 hover:opacity-100"
                  />
                </td>
                <td>{{ row.name }}</td>
                <td>{{ row.slug }}</td>
                <td>{{ row.enabled ? '启用' : '停用' }}</td>
                <td>{{ row.allowNoResource ? '是' : '否' }}</td>
                <td>{{ row._count?.items || 0 }}</td>
                <td>
                  <div class="flex gap-1">
                    <button
                      class="af-btn-ghost !px-2 !py-1 !text-xs"
                      type="button"
                      :disabled="isSystemColumn(row)"
                      @click="pick(row)"
                    >
                      {{ isSystemColumn(row) ? '系统托管' : '编辑' }}
                    </button>
                    <button
                      v-if="!isSystemColumn(row)"
                      class="af-btn-ghost !px-2 !py-1 !text-xs !text-red-500 hover:!bg-red-50"
                      type="button"
                      @click="handleDelete(row)"
                    >
                      删除
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <form v-if="showForm" class="af-card flex w-[360px] shrink-0 flex-col gap-3 p-4" @submit.prevent="submit">
        <div class="flex items-center justify-between">
          <h3 class="m-0 text-base text-ink">{{ form.id ? '编辑栏目' : '新增栏目' }}</h3>
          <button class="af-btn-ghost !px-2 !py-1 !text-xs" type="button" @click="closeForm">取消</button>
        </div>
        <label class="text-sm text-ink">名称 <input v-model="form.name" class="af-input mt-1 w-full" required /></label>
        <label class="text-sm text-ink">Slug <input v-model="form.slug" class="af-input mt-1 w-full" required /></label>
        <label class="text-sm text-ink">描述 <textarea v-model="form.description" class="mt-1 min-h-24 w-full rounded-lg border border-line p-3 text-sm outline-none focus:border-brand" /></label>
        <label class="inline-flex items-center gap-2 text-sm text-ink"><input v-model="form.enabled" type="checkbox" /> 启用栏目</label>
        <label class="inline-flex items-center gap-2 text-sm text-ink"><input v-model="form.allowNoResource" type="checkbox" /> 允许无资源展示</label>
        <div class="flex gap-2">
          <button class="af-btn" type="submit">保存</button>
          <button class="af-btn-ghost" type="button" @click="closeForm">取消</button>
        </div>
      </form>
    </div>
  </section>
</template>
