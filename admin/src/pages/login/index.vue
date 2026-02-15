<script setup>
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { getErrorMessage } from '@/utils/error'

const authStore = useAuthStore()
const route = useRoute()
const router = useRouter()

const account = ref('admin')
const password = ref('admin123456')
const loading = ref(false)
const error = ref('')

async function submit() {
  loading.value = true
  error.value = ''
  try {
    await authStore.signIn(account.value, password.value)
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/dashboard'
    router.replace(redirect)
  } catch (e) {
    error.value = getErrorMessage(e, '登录失败')
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="grid min-h-screen place-items-center bg-[radial-gradient(circle_at_15%_10%,#dbeafe_0%,#f8fafc_45%,#eff6ff_100%)] px-4">
    <section class="af-card w-full max-w-100 p-6">
      <h1 class="m-0 text-2xl font-700 text-ink">elysAnime Admin</h1>
      <p class="mb-6 mt-2 text-sm text-muted">基于 Vitesse-Admin 规范重构的后台控制台</p>

      <form class="flex flex-col gap-3" @submit.prevent="submit">
        <label class="text-sm font-600 text-ink">
          账号
          <input v-model="account" class="af-input mt-1.5 w-full" placeholder="用户名或邮箱" autocomplete="username" />
        </label>

        <label class="text-sm font-600 text-ink">
          密码
          <input v-model="password" class="af-input mt-1.5 w-full" type="password" placeholder="请输入密码" autocomplete="current-password" />
        </label>

        <button class="af-btn mt-2" type="submit" :disabled="loading">
          {{ loading ? '登录中...' : '登录后台' }}
        </button>

        <p v-if="error" class="m-0 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-danger">
          {{ error }}
        </p>
      </form>
    </section>
  </div>
</template>
