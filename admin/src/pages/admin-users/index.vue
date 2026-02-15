<script setup>
import { computed, onMounted, ref } from 'vue'
import PageHeading from '@/components/PageHeading.vue'
import StatusPill from '@/components/StatusPill.vue'
import {
  createInviteCode,
  createUser,
  fetchInviteCodes,
  fetchRolesAndPermissions,
  fetchUsers,
  resetUserPassword,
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
const formMode = ref('create') // 'create' | 'editRoles' | 'resetPwd' | 'invite'
const editingUserId = ref('')
const editingUsername = ref('')

// ── form models ──

const createForm = ref({ username: '', email: '', password: '', roleCodes: [] })
const rolesForm = ref({ roleCodes: [] })
const pwdForm = ref({ newPassword: '' })
const inviteForm = ref({ code: '', maxUses: 1, expiresAt: '' })

// ── computed ──

const assignableRoles = computed(() => allRoles.value.filter((r) => r.code !== 'SUPER_ADMIN'))

// ── data loading ──

async function loadUsers() {
  loading.value = true
  error.value = ''
  try {
    const data = await fetchUsers({
      page: userPage.value,
      pageSize: 20,
      keyword: keyword.value,
      hasRoles: true,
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

function switchToCreate() {
  formMode.value = 'create'
  editingUserId.value = ''
  editingUsername.value = ''
  createForm.value = { username: '', email: '', password: '', roleCodes: [] }
  clearMessages()
}

function switchToEditRoles(user) {
  formMode.value = 'editRoles'
  editingUserId.value = user.id
  editingUsername.value = user.username
  rolesForm.value.roleCodes = user.roles.map((r) => r.code)
  clearMessages()
}

function switchToResetPwd(user) {
  formMode.value = 'resetPwd'
  editingUserId.value = user.id
  editingUsername.value = user.username
  pwdForm.value.newPassword = ''
  clearMessages()
}

function switchToInvite() {
  formMode.value = 'invite'
  editingUserId.value = ''
  editingUsername.value = ''
  inviteForm.value = { code: '', maxUses: 1, expiresAt: '' }
  clearMessages()
}

async function submitCreate() {
  clearMessages()
  try {
    await createUser({
      username: createForm.value.username,
      email: createForm.value.email,
      password: createForm.value.password,
      roleCodes: createForm.value.roleCodes,
    })
    success.value = '用户创建成功'
    createForm.value = { username: '', email: '', password: '', roleCodes: [] }
    await loadUsers()
  } catch (e) {
    error.value = getErrorMessage(e, '创建失败')
  }
}

async function submitEditRoles() {
  clearMessages()
  try {
    await updateUserRoles(editingUserId.value, rolesForm.value.roleCodes)
    success.value = '角色更新成功'
    await loadUsers()
  } catch (e) {
    error.value = getErrorMessage(e, '角色更新失败')
  }
}

async function submitResetPwd() {
  clearMessages()
  try {
    await resetUserPassword(editingUserId.value, pwdForm.value.newPassword)
    success.value = '密码重置成功'
    pwdForm.value.newPassword = ''
  } catch (e) {
    error.value = getErrorMessage(e, '密码重置失败')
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

function isSuperAdmin(user) {
  return user.roles?.some((r) => r.code === 'SUPER_ADMIN')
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
    <PageHeading title="管理员管理" subtitle="管理后台管理员、分配角色、生成邀请码。" />

    <p v-if="error" class="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-danger">
      {{ error }}
    </p>
    <p v-if="success" class="mb-4 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
      {{ success }}
    </p>

    <div class="grid gap-4 xl:grid-cols-[360px_1fr]">
      <!-- ─── LEFT: Form area ─── -->
      <div class="af-card flex flex-col gap-3 p-4">
        <!-- Create user -->
        <template v-if="formMode === 'create'">
          <h3 class="m-0 text-base text-ink">新增用户</h3>
          <form class="flex flex-col gap-3" @submit.prevent="submitCreate">
            <label class="text-sm text-ink">用户名 <input v-model="createForm.username" class="af-input mt-1 w-full" required minlength="3" /></label>
            <label class="text-sm text-ink">邮箱 <input v-model="createForm.email" class="af-input mt-1 w-full" type="email" required /></label>
            <label class="text-sm text-ink">密码 <input v-model="createForm.password" class="af-input mt-1 w-full" type="password" required minlength="6" /></label>
            <fieldset class="border-none p-0">
              <legend class="mb-1 text-sm text-ink">角色</legend>
              <div class="flex flex-wrap gap-2">
                <label v-for="role in assignableRoles" :key="role.code" class="inline-flex items-center gap-1.5 text-sm">
                  <input v-model="createForm.roleCodes" :value="role.code" type="checkbox" />
                  {{ role.name }}
                </label>
              </div>
            </fieldset>
            <div class="flex gap-2">
              <button class="af-btn" type="submit">创建</button>
            </div>
          </form>
        </template>

        <!-- Edit roles -->
        <template v-if="formMode === 'editRoles'">
          <h3 class="m-0 text-base text-ink">编辑角色 — {{ editingUsername }}</h3>
          <form class="flex flex-col gap-3" @submit.prevent="submitEditRoles">
            <fieldset class="border-none p-0">
              <legend class="mb-1 text-sm text-ink">选择角色</legend>
              <div class="flex flex-wrap gap-2">
                <label v-for="role in assignableRoles" :key="role.code" class="inline-flex items-center gap-1.5 text-sm">
                  <input v-model="rolesForm.roleCodes" :value="role.code" type="checkbox" />
                  {{ role.name }}
                </label>
              </div>
            </fieldset>
            <div class="flex gap-2">
              <button class="af-btn" type="submit">保存</button>
              <button class="af-btn-ghost" type="button" @click="switchToCreate">取消</button>
            </div>
          </form>
        </template>

        <!-- Reset password -->
        <template v-if="formMode === 'resetPwd'">
          <h3 class="m-0 text-base text-ink">重置密码 — {{ editingUsername }}</h3>
          <form class="flex flex-col gap-3" @submit.prevent="submitResetPwd">
            <label class="text-sm text-ink">新密码 <input v-model="pwdForm.newPassword" class="af-input mt-1 w-full" type="password" required minlength="6" /></label>
            <div class="flex gap-2">
              <button class="af-btn" type="submit">确认重置</button>
              <button class="af-btn-ghost" type="button" @click="switchToCreate">取消</button>
            </div>
          </form>
        </template>

        <!-- Generate invite code -->
        <template v-if="formMode === 'invite'">
          <h3 class="m-0 text-base text-ink">生成邀请码</h3>
          <form class="flex flex-col gap-3" @submit.prevent="submitInvite">
            <label class="text-sm text-ink">邀请码（留空自动生成） <input v-model="inviteForm.code" class="af-input mt-1 w-full" /></label>
            <label class="text-sm text-ink">最大使用次数 <input v-model.number="inviteForm.maxUses" class="af-input mt-1 w-full" type="number" min="1" /></label>
            <label class="text-sm text-ink">过期时间（可选） <input v-model="inviteForm.expiresAt" class="af-input mt-1 w-full" type="datetime-local" /></label>
            <div class="flex gap-2">
              <button class="af-btn" type="submit">生成</button>
              <button class="af-btn-ghost" type="button" @click="switchToCreate">取消</button>
            </div>
          </form>
        </template>

        <!-- Quick action buttons -->
        <div class="mt-2 flex flex-wrap gap-2 border-t border-line pt-3">
          <button class="af-btn-ghost !px-2 !py-1 !text-xs" :class="formMode === 'create' ? '!border-brand !text-brand' : ''" type="button" @click="switchToCreate">新增用户</button>
          <button class="af-btn-ghost !px-2 !py-1 !text-xs" :class="formMode === 'invite' ? '!border-brand !text-brand' : ''" type="button" @click="switchToInvite">生成邀请码</button>
        </div>
      </div>

      <!-- ─── RIGHT: List area ─── -->
      <section class="af-card p-4">
        <!-- Tabs -->
        <div class="mb-3 flex gap-4 border-b border-line">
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
                  <th>创建时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in users" :key="row.id">
                  <td>{{ row.username }}</td>
                  <td>{{ row.email }}</td>
                  <td>
                    <span v-for="r in row.roles" :key="r.code" class="af-tag info mr-1">{{ r.name }}</span>
                  </td>
                  <td><StatusPill :value="row.status" /></td>
                  <td class="whitespace-nowrap">{{ formatDate(row.createdAt) }}</td>
                  <td>
                    <div class="flex flex-wrap gap-1.5">
                      <button
                        v-if="!isSuperAdmin(row)"
                        class="af-btn-ghost !px-2 !py-1 !text-xs"
                        type="button"
                        @click="switchToEditRoles(row)"
                      >
                        编辑角色
                      </button>
                      <button
                        v-if="!isSuperAdmin(row)"
                        class="af-btn-ghost !px-2 !py-1 !text-xs"
                        type="button"
                        @click="toggleStatus(row)"
                      >
                        {{ row.status === 'ACTIVE' ? '停用' : '启用' }}
                      </button>
                      <button
                        v-if="!isSuperAdmin(row)"
                        class="af-btn-ghost !px-2 !py-1 !text-xs"
                        type="button"
                        @click="switchToResetPwd(row)"
                      >
                        重置密码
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
        </div>

        <!-- Tab: Invite codes -->
        <div v-if="activeTab === 'invites'">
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
        </div>
      </section>
    </div>
  </section>
</template>
