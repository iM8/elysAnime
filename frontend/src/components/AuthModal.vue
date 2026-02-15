<script setup>
import { ref } from 'vue'
import { useAuthStore } from '../stores/auth'

const emit = defineEmits(['close'])
const authStore = useAuthStore()

const activeTab = ref('login')
const error = ref('')
const loading = ref(false)

const loginForm = ref({ account: '', password: '' })
const registerForm = ref({ username: '', email: '', password: '', inviteCode: '' })

async function handleLogin() {
  error.value = ''
  loading.value = true
  try {
    await authStore.signIn(loginForm.value.account, loginForm.value.password)
    emit('close')
  } catch (e) {
    error.value = e?.response?.data?.message || '登录失败'
  } finally {
    loading.value = false
  }
}

async function handleRegister() {
  error.value = ''
  loading.value = true
  try {
    await authStore.signUp({
      username: registerForm.value.username,
      email: registerForm.value.email,
      password: registerForm.value.password,
      inviteCode: registerForm.value.inviteCode,
    })
    emit('close')
  } catch (e) {
    error.value = e?.response?.data?.message || '注册失败'
  } finally {
    loading.value = false
  }
}

function switchTab(tab) {
  activeTab.value = tab
  error.value = ''
}
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-9999 flex items-center justify-center" @click.self="emit('close')">
      <div class="absolute inset-0 bg-black/60 backdrop-blur-[6px]" @click="emit('close')"></div>
      <div class="relative w-full max-w-400px mx-4 rounded-2xl border border-[var(--af-border-soft-20)] bg-[var(--af-bg-main)] shadow-2xl overflow-hidden">
        <!-- Tabs -->
        <div class="flex border-b border-[var(--af-border-soft-20)]">
          <button
            type="button"
            class="flex-1 py-3 text-14px font-600 transition-colors"
            :class="activeTab === 'login' ? 'text-[var(--af-brand)] border-b-2 border-[var(--af-brand)]' : 'text-[var(--af-text-sub)]'"
            @click="switchTab('login')"
          >登录</button>
          <button
            type="button"
            class="flex-1 py-3 text-14px font-600 transition-colors"
            :class="activeTab === 'register' ? 'text-[var(--af-brand)] border-b-2 border-[var(--af-brand)]' : 'text-[var(--af-text-sub)]'"
            @click="switchTab('register')"
          >注册</button>
        </div>

        <div class="p-6">
          <!-- Error message -->
          <p v-if="error" class="mb-4 rounded-lg bg-red-500/10 border border-red-500/20 px-3 py-2 text-13px text-red-400">
            {{ error }}
          </p>

          <!-- Login form -->
          <form v-if="activeTab === 'login'" class="flex flex-col gap-4" @submit.prevent="handleLogin">
            <div>
              <label class="block text-13px text-[var(--af-text-sub)] mb-1.5">用户名 / 邮箱</label>
              <input
                v-model="loginForm.account"
                class="w-full rounded-lg border border-[var(--af-border-soft-24)] bg-[var(--af-glass-input)] text-[var(--af-text-main)] px-3 py-2.5 text-14px outline-none transition focus:(border-[var(--af-brand)])"
                required
              />
            </div>
            <div>
              <label class="block text-13px text-[var(--af-text-sub)] mb-1.5">密码</label>
              <input
                v-model="loginForm.password"
                type="password"
                class="w-full rounded-lg border border-[var(--af-border-soft-24)] bg-[var(--af-glass-input)] text-[var(--af-text-main)] px-3 py-2.5 text-14px outline-none transition focus:(border-[var(--af-brand)])"
                required
              />
            </div>
            <button
              type="submit"
              :disabled="loading"
              class="w-full rounded-lg bg-[var(--af-brand)] text-white font-600 py-2.5 text-14px transition hover:opacity-90 disabled:(opacity-50 cursor-not-allowed)"
            >
              {{ loading ? '登录中...' : '登录' }}
            </button>
          </form>

          <!-- Register form -->
          <form v-if="activeTab === 'register'" class="flex flex-col gap-4" @submit.prevent="handleRegister">
            <div>
              <label class="block text-13px text-[var(--af-text-sub)] mb-1.5">用户名</label>
              <input
                v-model="registerForm.username"
                class="w-full rounded-lg border border-[var(--af-border-soft-24)] bg-[var(--af-glass-input)] text-[var(--af-text-main)] px-3 py-2.5 text-14px outline-none transition focus:(border-[var(--af-brand)])"
                required
                minlength="3"
              />
            </div>
            <div>
              <label class="block text-13px text-[var(--af-text-sub)] mb-1.5">邮箱</label>
              <input
                v-model="registerForm.email"
                type="email"
                class="w-full rounded-lg border border-[var(--af-border-soft-24)] bg-[var(--af-glass-input)] text-[var(--af-text-main)] px-3 py-2.5 text-14px outline-none transition focus:(border-[var(--af-brand)])"
                required
              />
            </div>
            <div>
              <label class="block text-13px text-[var(--af-text-sub)] mb-1.5">密码</label>
              <input
                v-model="registerForm.password"
                type="password"
                class="w-full rounded-lg border border-[var(--af-border-soft-24)] bg-[var(--af-glass-input)] text-[var(--af-text-main)] px-3 py-2.5 text-14px outline-none transition focus:(border-[var(--af-brand)])"
                required
                minlength="6"
              />
            </div>
            <div>
              <label class="block text-13px text-[var(--af-text-sub)] mb-1.5">邀请码</label>
              <input
                v-model="registerForm.inviteCode"
                class="w-full rounded-lg border border-[var(--af-border-soft-24)] bg-[var(--af-glass-input)] text-[var(--af-text-main)] px-3 py-2.5 text-14px outline-none transition focus:(border-[var(--af-brand)])"
                required
                placeholder="请输入邀请码"
              />
            </div>
            <button
              type="submit"
              :disabled="loading"
              class="w-full rounded-lg bg-[var(--af-brand)] text-white font-600 py-2.5 text-14px transition hover:opacity-90 disabled:(opacity-50 cursor-not-allowed)"
            >
              {{ loading ? '注册中...' : '注册' }}
            </button>
          </form>
        </div>

        <!-- Close button -->
        <button
          type="button"
          class="absolute top-3 right-3 w-8 h-8 flex items-center justify-center rounded-full text-[var(--af-text-sub)] transition hover:(bg-white/10 text-[var(--af-text-main)])"
          @click="emit('close')"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>
    </div>
  </Teleport>
</template>
