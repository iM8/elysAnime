<script setup>
import { computed, onMounted, ref } from 'vue'
import PageHeading from '@/components/PageHeading.vue'
import StatusPill from '@/components/StatusPill.vue'
import {
  batchCreateInviteCodes,
  createInviteCode,
  fetchInviteCodes,
  fetchRolesAndPermissions,
  fetchUsers,
  getUserDetail,
  setUserStatus,
  updateUserRoles,
} from '@/services/api'
import { getErrorMessage } from '@/utils/error'

// ── state ──

const loading = ref(false)
const error = ref('')
const success = ref('')
const users = ref([])
const userPage = ref(1)
const userTotal = ref(0)
const userPageCount = ref(1)
const keyword = ref('')

const inviteCodes = ref([])
const invitePage = ref(1)
const inviteTotal = ref(0)
const invitePageCount = ref(1)

const allRoles = ref([])

const activeTab = ref('users') // 'users' | 'invites'
const detailUser = ref(null)
const detailLoading = ref(false)

// ── role editing ──

const editingRoles = ref(false)
const roleForm = ref({ roleCodes: [] })
const roleSaving = ref(false)

// ── invite forms ──

const inviteForm = ref({ code: '', maxUses: 1, expiresAt: '' })
const batchForm = ref({ count: 5, maxUses: 1, expiresAt: '' })
const inviteMode = ref('single') // 'single' | 'batch'

// ── computed ──

const assignableRoles = computed(() => allRoles.value.filter((r) => r.code !== 'SUPER_ADMIN'))

function getUserRoleLabel(user) {
  const roles = user.roles || []
  if (!roles.length) return '普通用户'
  return roles.map((r) => r.name).join(', ')
}

function isSuperAdmin(user) {
  return user.roles?.some((r) => r.code === 'SUPER_ADMIN')
}

// ── data loading ──

async function loadUsers() {
  loading.value = true
  error.value = ''
  try {
    const data = await fetchUsers({
      page: userPage.value,
      pageSize: 20,
      keyword: keyword.value,
      hasRoles: false,
    })
    users.value = data.items || []
    userTotal.value = data.total || 0
    userPageCount.value = data.pageCount || 1
  } catch (e) {
    error.value = getErrorMessage(e, '用户列表加载失败')
  } finally {
    loading.value = false
  }
}

async function loadInviteCodes() {
  try {
    const data = await fetchInviteCodes({ page: invitePage.value, pageSize: 20 })
    inviteCodes.value = data.items || []
    inviteTotal.value = data.total || 0
    invitePageCount.value = data.pageCount || 1
  } catch (e) {
    error.value = getErrorMessage(e, '邀请码列表加载失败')
  }
}

async function loadRoles() {
  try {
    const data = await fetchRolesAndPermissions()
    allRoles.value = data.roles || []
  } catch (_e) {
    // non-critical
  }
}

// ── actions ──

function clearMessages() {
  error.value = ''
  success.value = ''
}

async function viewDetail(user) {
  detailLoading.value = true
  detailUser.value = null
  editingRoles.value = false
  clearMessages()
  try {
    detailUser.value = await getUserDetail(user.id)
  } catch (e) {
    error.value = getErrorMessage(e, '获取用户详情失败')
  } finally {
    detailLoading.value = false
  }
}

function closeDetail() {
  detailUser.value = null
  editingRoles.value = false
}

function startEditRoles() {
  const currentRoles = detailUser.value?.roles || []
  roleForm.value.roleCodes = currentRoles.map((r) => r.code)
  editingRoles.value = true
  clearMessages()
}

function cancelEditRoles() {
  editingRoles.value = false
}

async function saveRoles() {
  clearMessages()
  roleSaving.value = true
  try {
    await updateUserRoles(detailUser.value.id, roleForm.value.roleCodes)
    success.value = roleForm.value.roleCodes.length ? '角色更新成功' : '已设为普通用户'
    editingRoles.value = false
    // Refresh detail and list
    await viewDetail({ id: detailUser.value.id })
    await loadUsers()
  } catch (e) {
    error.value = getErrorMessage(e, '角色更新失败')
  } finally {
    roleSaving.value = false
  }
}

async function setAsRegularUser() {
  clearMessages()
  roleSaving.value = true
  try {
    // Remove all roles by passing empty array
    // Backend needs to handle this - we'll use a special approach
    await updateUserRoles(detailUser.value.id, [])
    success.value = '已设为普通用户'
    editingRoles.value = false
    await viewDetail({ id: detailUser.value.id })
    await loadUsers()
  } catch (e) {
    error.value = getErrorMessage(e, '操作失败')
  } finally {
    roleSaving.value = false
  }
}

async function toggleStatus(user) {
  clearMessages()
  const next = user.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE'
  try {
    await setUserStatus(user.id, next)
    await loadUsers()
  } catch (e) {
    error.value = getErrorMessage(e, '状态切换失败')
  }
}

async function submitInvite() {
  clearMessages()
  try {
    await createInviteCode({
      code: inviteForm.value.code || undefined,
      maxUses: Number(inviteForm.value.maxUses) || 1,
      expiresAt: inviteForm.value.expiresAt || undefined,
    })
    success.value = '邀请码生成成功'
    inviteForm.value = { code: '', maxUses: 1, expiresAt: '' }
    await loadInviteCodes()
  } catch (e) {
    error.value = getErrorMessage(e, '生成邀请码失败')
  }
}

async function submitBatchInvite() {
  clearMessages()
  try {
    const result = await batchCreateInviteCodes({
      count: Number(batchForm.value.count) || 5,
      maxUses: Number(batchForm.value.maxUses) || 1,
      expiresAt: batchForm.value.expiresAt || undefined,
    })
    const count = result?.items?.length || 0
    success.value = `成功生成 ${count} 个邀请码`
    batchForm.value = { count: 5, maxUses: 1, expiresAt: '' }
    await loadInviteCodes()
  } catch (e) {
    error.value = getErrorMessage(e, '批量生成邀请码失败')
  }
}

function searchUsers() {
  userPage.value = 1
  loadUsers()
}

function changeUserPage(p) {
  userPage.value = p
  loadUsers()
}

function changeInvitePage(p) {
  invitePage.value = p
  loadInviteCodes()
}

function formatDate(v) {
  if (!v) return '-'
  return new Date(v).toLocaleString('zh-CN', { dateStyle: 'short', timeStyle: 'short' })
}

// ── init ──

onMounted(() => {
  loadUsers()
  loadInviteCodes()
  loadRoles()
})
</script>

<template>
  <section>
    <PageHeading title="用户管理" subtitle="管理前端注册用户、调整权限、查看观看记录、邀请码管理。" />

    <p v-if="error" class="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-danger">
      {{ error }}
    </p>
    <p v-if="success" class="mb-4 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
      {{ success }}
    </p>

    <!-- Tabs -->
    <div class="mb-4 flex gap-4 border-b border-line">
      <button
        class="border-b-2 px-1 pb-2 text-sm font-600 transition"
        :class="activeTab === 'users' ? 'border-brand text-brand' : 'border-transparent text-muted hover:text-ink'"
        type="button"
        @click="activeTab = 'users'"
      >
        用户列表 ({{ userTotal }})
      </button>
      <button
        class="border-b-2 px-1 pb-2 text-sm font-600 transition"
        :class="activeTab === 'invites' ? 'border-brand text-brand' : 'border-transparent text-muted hover:text-ink'"
        type="button"
        @click="activeTab = 'invites'"
      >
        邀请码 ({{ inviteTotal }})
      </button>
    </div>

    <!-- Tab: Users -->
    <div v-if="activeTab === 'users'">
      <div class="grid gap-4 xl:grid-cols-[1fr_360px]">
        <!-- User list -->
        <section class="af-card p-4">
          <div class="mb-3 flex items-center gap-2">
            <input v-model="keyword" class="af-input w-48" placeholder="搜索用户名/邮箱" @keyup.enter="searchUsers" />
            <button class="af-btn-ghost !px-2 !py-1 !text-xs" type="button" @click="searchUsers">搜索</button>
          </div>

          <p v-if="loading" class="text-sm text-muted">正在加载...</p>
          <div v-else class="table-wrap">
            <table class="af-table">
              <thead>
                <tr>
                  <th>用户名</th>
                  <th>邮箱</th>
                  <th>角色</th>
                  <th>状态</th>
                  <th>观看数</th>
                  <th>注册时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in users" :key="row.id">
                  <td>{{ row.username }}</td>
                  <td>{{ row.email }}</td>
                  <td>
                    <span v-if="!row.roles?.length" class="af-tag">普通用户</span>
                    <span v-for="r in row.roles" :key="r.code" class="af-tag info mr-1">{{ r.name }}</span>
                  </td>
                  <td><StatusPill :value="row.status" /></td>
                  <td>{{ row._count?.watchHistories ?? '-' }}</td>
                  <td class="whitespace-nowrap">{{ formatDate(row.createdAt) }}</td>
                  <td>
                    <div class="flex flex-wrap gap-1.5">
                      <button
                        class="af-btn-ghost !px-2 !py-1 !text-xs"
                        type="button"
                        @click="viewDetail(row)"
                      >
                        详情
                      </button>
                      <button
                        v-if="!isSuperAdmin(row)"
                        class="af-btn-ghost !px-2 !py-1 !text-xs"
                        type="button"
                        @click="toggleStatus(row)"
                      >
                        {{ row.status === 'ACTIVE' ? '停用' : '启用' }}
                      </button>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- Pagination -->
          <div v-if="userPageCount > 1" class="mt-3 flex items-center gap-2 text-sm">
            <button class="af-btn-ghost !px-2 !py-1 !text-xs" :disabled="userPage <= 1" type="button" @click="changeUserPage(userPage - 1)">上一页</button>
            <span class="text-muted">{{ userPage }} / {{ userPageCount }}</span>
            <button class="af-btn-ghost !px-2 !py-1 !text-xs" :disabled="userPage >= userPageCount" type="button" @click="changeUserPage(userPage + 1)">下一页</button>
          </div>
        </section>

        <!-- User detail sidebar -->
        <aside v-if="detailUser" class="af-card p-4">
          <div class="flex items-center justify-between mb-3">
            <h3 class="m-0 text-base text-ink">用户详情</h3>
            <button class="af-btn-ghost !px-2 !py-1 !text-xs" type="button" @click="closeDetail">关闭</button>
          </div>

          <p v-if="detailLoading" class="text-sm text-muted">加载中...</p>
          <template v-else>
            <!-- Basic info -->
            <div class="flex flex-col gap-2 text-sm mb-4">
              <div><span class="text-muted w-20 inline-block">用户名</span> {{ detailUser.username }}</div>
              <div><span class="text-muted w-20 inline-block">邮箱</span> {{ detailUser.email }}</div>
              <div><span class="text-muted w-20 inline-block">状态</span> <StatusPill :value="detailUser.status" /></div>
              <div>
                <span class="text-muted w-20 inline-block">角色</span>
                <span v-if="!detailUser.roles?.length" class="af-tag">普通用户</span>
                <span v-for="r in detailUser.roles" :key="r.code" class="af-tag info mr-1">{{ r.name }}</span>
              </div>
              <div><span class="text-muted w-20 inline-block">注册时间</span> {{ formatDate(detailUser.createdAt) }}</div>
              <div><span class="text-muted w-20 inline-block">观看数</span> {{ detailUser.watchHistoryCount }}</div>
            </div>

            <!-- Role editing -->
            <div v-if="!isSuperAdmin(detailUser)" class="mb-4 border-t border-line pt-3">
              <template v-if="!editingRoles">
                <button class="af-btn-ghost !px-2 !py-1 !text-xs" type="button" @click="startEditRoles">
                  修改角色
                </button>
              </template>
              <template v-else>
                <h4 class="m-0 mb-2 text-sm text-ink">修改角色</h4>
                <div class="flex flex-col gap-2 mb-3">
                  <label class="inline-flex items-center gap-1.5 text-sm">
                    <input
                      type="radio"
                      name="role-type"
                      :checked="roleForm.roleCodes.length === 0"
                      @change="roleForm.roleCodes = []"
                    />
                    普通用户（无管理权限）
                  </label>
                  <div class="border-t border-line pt-2 mt-1">
                    <p class="text-xs text-muted mb-1.5">或分配管理角色：</p>
                    <div class="flex flex-col gap-1.5">
                      <label v-for="role in assignableRoles" :key="role.code" class="inline-flex items-center gap-1.5 text-sm">
                        <input v-model="roleForm.roleCodes" :value="role.code" type="checkbox" />
                        {{ role.name }}
                      </label>
                    </div>
                  </div>
                </div>
                <div class="flex gap-2">
                  <button
                    class="af-btn !px-3 !py-1 !text-xs"
                    type="button"
                    :disabled="roleSaving"
                    @click="saveRoles"
                  >
                    {{ roleSaving ? '保存中...' : '保存' }}
                  </button>
                  <button class="af-btn-ghost !px-2 !py-1 !text-xs" type="button" @click="cancelEditRoles">取消</button>
                </div>
              </template>
            </div>

            <!-- Recent watch history -->
            <div class="border-t border-line pt-3">
              <div v-if="detailUser.recentHistory?.length">
                <h4 class="m-0 mb-2 text-sm text-ink">最近观看</h4>
                <div class="flex flex-col gap-1.5">
                  <div
                    v-for="(h, i) in detailUser.recentHistory"
                    :key="i"
                    class="rounded-lg border border-line px-2.5 py-1.5 text-xs"
                  >
                    <div class="font-600 text-ink">{{ h.title || h.animeId }}</div>
                    <div class="text-muted">{{ h.episodeTitle }} · {{ formatDate(h.updatedAt) }}</div>
                  </div>
                </div>
              </div>
              <p v-else class="text-xs text-muted">暂无观看记录</p>
            </div>
          </template>
        </aside>
      </div>
    </div>

    <!-- Tab: Invite codes -->
    <div v-if="activeTab === 'invites'">
      <div class="grid gap-4 xl:grid-cols-[360px_1fr]">
        <!-- Invite form -->
        <div class="af-card p-4 flex flex-col gap-3">
          <div class="flex gap-2 border-b border-line pb-2">
            <button
              class="af-btn-ghost !px-2 !py-1 !text-xs"
              :class="inviteMode === 'single' ? '!border-brand !text-brand' : ''"
              type="button"
              @click="inviteMode = 'single'"
            >单个生成</button>
            <button
              class="af-btn-ghost !px-2 !py-1 !text-xs"
              :class="inviteMode === 'batch' ? '!border-brand !text-brand' : ''"
              type="button"
              @click="inviteMode = 'batch'"
            >批量生成</button>
          </div>

          <!-- Single invite -->
          <template v-if="inviteMode === 'single'">
            <h3 class="m-0 text-base text-ink">生成邀请码</h3>
            <form class="flex flex-col gap-3" @submit.prevent="submitInvite">
              <label class="text-sm text-ink">邀请码（留空自动生成） <input v-model="inviteForm.code" class="af-input mt-1 w-full" /></label>
              <label class="text-sm text-ink">最大使用次数 <input v-model.number="inviteForm.maxUses" class="af-input mt-1 w-full" type="number" min="1" /></label>
              <label class="text-sm text-ink">过期时间（可选） <input v-model="inviteForm.expiresAt" class="af-input mt-1 w-full" type="datetime-local" /></label>
              <button class="af-btn" type="submit">生成</button>
            </form>
          </template>

          <!-- Batch invite -->
          <template v-if="inviteMode === 'batch'">
            <h3 class="m-0 text-base text-ink">批量生成邀请码</h3>
            <form class="flex flex-col gap-3" @submit.prevent="submitBatchInvite">
              <label class="text-sm text-ink">生成数量 <input v-model.number="batchForm.count" class="af-input mt-1 w-full" type="number" min="1" max="100" /></label>
              <label class="text-sm text-ink">每个最大使用次数 <input v-model.number="batchForm.maxUses" class="af-input mt-1 w-full" type="number" min="1" /></label>
              <label class="text-sm text-ink">过期时间（可选） <input v-model="batchForm.expiresAt" class="af-input mt-1 w-full" type="datetime-local" /></label>
              <button class="af-btn" type="submit">批量生成</button>
            </form>
          </template>
        </div>

        <!-- Invite codes table -->
        <section class="af-card p-4">
          <div class="table-wrap">
            <table class="af-table">
              <thead>
                <tr>
                  <th>邀请码</th>
                  <th>已用/上限</th>
                  <th>状态</th>
                  <th>过期时间</th>
                  <th>创建时间</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in inviteCodes" :key="row.id">
                  <td class="font-mono text-xs">{{ row.code }}</td>
                  <td>{{ row.usedCount }} / {{ row.maxUses }}</td>
                  <td><StatusPill :value="row.status" /></td>
                  <td class="whitespace-nowrap">{{ formatDate(row.expiresAt) }}</td>
                  <td class="whitespace-nowrap">{{ formatDate(row.createdAt) }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- Pagination -->
          <div v-if="invitePageCount > 1" class="mt-3 flex items-center gap-2 text-sm">
            <button class="af-btn-ghost !px-2 !py-1 !text-xs" :disabled="invitePage <= 1" type="button" @click="changeInvitePage(invitePage - 1)">上一页</button>
            <span class="text-muted">{{ invitePage }} / {{ invitePageCount }}</span>
            <button class="af-btn-ghost !px-2 !py-1 !text-xs" :disabled="invitePage >= invitePageCount" type="button" @click="changeInvitePage(invitePage + 1)">下一页</button>
          </div>
        </section>
      </div>
    </div>
  </section>
</template>
