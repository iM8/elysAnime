<script setup>
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '../stores/auth'
import { fetchProfile, changePassword } from '../services/authApi'

const router = useRouter()
const authStore = useAuthStore()

const profile = ref(null)
const loading = ref(true)
const pwdForm = ref({ oldPassword: '', newPassword: '', confirmPassword: '' })
const pwdError = ref('')
const pwdSuccess = ref('')
const pwdLoading = ref(false)

async function loadProfile() {
  loading.value = true
  try {
    profile.value = await fetchProfile()
  } catch (_e) {
    router.replace('/')
  } finally {
    loading.value = false
  }
}

async function handleChangePassword() {
  pwdError.value = ''
  pwdSuccess.value = ''

  if (pwdForm.value.newPassword !== pwdForm.value.confirmPassword) {
    pwdError.value = '两次输入的密码不一致'
    return
  }

  pwdLoading.value = true
  try {
    await changePassword(pwdForm.value.oldPassword, pwdForm.value.newPassword)
    pwdSuccess.value = '密码修改成功'
    pwdForm.value = { oldPassword: '', newPassword: '', confirmPassword: '' }
  } catch (e) {
    pwdError.value = e?.response?.data?.message || '密码修改失败'
  } finally {
    pwdLoading.value = false
  }
}

function formatDate(v) {
  if (!v) return '-'
  return new Date(v).toLocaleString('zh-CN', { dateStyle: 'long', timeStyle: 'short' })
}

async function handleLogout() {
  await authStore.signOut()
  router.replace('/')
}

onMounted(loadProfile)
</script>

<template>
  <div class="container-base py-5 max-w-600px mx-auto">
    <h1 class="m-0 mb-6 text-20px font-700 pl-2.5 border-l-4 border-[var(--af-brand)] text-[var(--af-header-text)]">
      个人中心
    </h1>

    <p v-if="loading" class="text-[var(--af-text-sub)] text-center py-10">加载中...</p>

    <template v-else-if="profile">
      <!-- Profile info -->
      <div class="rounded-xl border border-[var(--af-border-soft-20)] bg-[var(--af-glass-input)] p-5 mb-6">
        <h2 class="m-0 mb-4 text-16px font-600 text-[var(--af-header-text)]">基本信息</h2>
        <div class="flex flex-col gap-3">
          <div class="flex items-center gap-3">
            <span class="text-13px text-[var(--af-text-sub)] w-80px shrink-0">用户名</span>
            <span class="text-14px text-[var(--af-text-main)]">{{ profile.username }}</span>
          </div>
          <div class="flex items-center gap-3">
            <span class="text-13px text-[var(--af-text-sub)] w-80px shrink-0">邮箱</span>
            <span class="text-14px text-[var(--af-text-main)]">{{ profile.email }}</span>
          </div>
          <div class="flex items-center gap-3">
            <span class="text-13px text-[var(--af-text-sub)] w-80px shrink-0">注册时间</span>
            <span class="text-14px text-[var(--af-text-main)]">{{ formatDate(profile.createdAt) }}</span>
          </div>
        </div>
      </div>

      <!-- Change password -->
      <div class="rounded-xl border border-[var(--af-border-soft-20)] bg-[var(--af-glass-input)] p-5 mb-6">
        <h2 class="m-0 mb-4 text-16px font-600 text-[var(--af-header-text)]">修改密码</h2>

        <p v-if="pwdError" class="mb-3 rounded-lg bg-red-500/10 border border-red-500/20 px-3 py-2 text-13px text-red-400">
          {{ pwdError }}
        </p>
        <p v-if="pwdSuccess" class="mb-3 rounded-lg bg-green-500/10 border border-green-500/20 px-3 py-2 text-13px text-green-400">
          {{ pwdSuccess }}
        </p>

        <form class="flex flex-col gap-4" @submit.prevent="handleChangePassword">
          <div>
            <label class="block text-13px text-[var(--af-text-sub)] mb-1.5">旧密码</label>
            <input
              v-model="pwdForm.oldPassword"
              type="password"
              class="w-full rounded-lg border border-[var(--af-border-soft-24)] bg-[var(--af-bg-main)] text-[var(--af-text-main)] px-3 py-2.5 text-14px outline-none transition focus:(border-[var(--af-brand)])"
              required
            />
          </div>
          <div>
            <label class="block text-13px text-[var(--af-text-sub)] mb-1.5">新密码</label>
            <input
              v-model="pwdForm.newPassword"
              type="password"
              class="w-full rounded-lg border border-[var(--af-border-soft-24)] bg-[var(--af-bg-main)] text-[var(--af-text-main)] px-3 py-2.5 text-14px outline-none transition focus:(border-[var(--af-brand)])"
              required
              minlength="6"
            />
          </div>
          <div>
            <label class="block text-13px text-[var(--af-text-sub)] mb-1.5">确认新密码</label>
            <input
              v-model="pwdForm.confirmPassword"
              type="password"
              class="w-full rounded-lg border border-[var(--af-border-soft-24)] bg-[var(--af-bg-main)] text-[var(--af-text-main)] px-3 py-2.5 text-14px outline-none transition focus:(border-[var(--af-brand)])"
              required
              minlength="6"
            />
          </div>
          <button
            type="submit"
            :disabled="pwdLoading"
            class="w-full rounded-lg bg-[var(--af-brand)] text-white font-600 py-2.5 text-14px transition hover:opacity-90 disabled:(opacity-50 cursor-not-allowed)"
          >
            {{ pwdLoading ? '修改中...' : '修改密码' }}
          </button>
        </form>
      </div>

      <!-- Logout -->
      <div class="text-center">
        <button
          type="button"
          class="px-6 py-2 rounded-full text-13px border border-[var(--af-border-soft-24)] text-[var(--af-text-sub)] transition-colors hover:(text-red-400 border-red-400/40)"
          @click="handleLogout"
        >
          退出登录
        </button>
      </div>
    </template>
  </div>
</template>
