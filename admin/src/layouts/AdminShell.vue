<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { adminNavItems } from '@/constants/navigation'
import { useAuthStore } from '@/stores/auth'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const collapsed = ref(false)

const visibleNavItems = computed(() => {
  const perms = authStore.user?.permissions || []
  return adminNavItems.filter(item => !item.permission || perms.includes(item.permission))
})

const activePath = computed(() => {
  return visibleNavItems.value.find(item => route.path.startsWith(item.path))?.path || '/dashboard'
})

const user = computed(() => authStore.user)

async function loadMe() {
  try {
    await authStore.loadProfile()
  } catch (_error) {
    await doLogout()
  }
}

async function doLogout() {
  await authStore.signOut()
  router.replace('/login')
}

onMounted(loadMe)
</script>

<template>
  <div class="page-shell min-h-screen">
    <aside
      class="relative z-10 border-b border-white/8 bg-[var(--af-sidebar)] px-4 py-4 text-[var(--af-sidebar-text)] lg:fixed lg:bottom-0 lg:left-0 lg:top-0 lg:border-b-0 lg:border-r"
      :class="collapsed ? 'lg:w-20' : 'lg:w-250px'"
    >
      <div class="mb-4 flex items-center justify-between gap-2">
        <strong class="text-17px text-white" :class="collapsed ? 'lg:hidden' : ''">elysAnime</strong>
        <button class="af-btn-ghost hidden !border-white/16 !bg-transparent !px-2 !py-1 !text-white lg:inline-flex" type="button" @click="collapsed = !collapsed">
          {{ collapsed ? '展开' : '收起' }}
        </button>
      </div>

      <nav class="flex flex-wrap gap-1.5 lg:flex-col lg:flex-nowrap">
        <RouterLink
          v-for="item in visibleNavItems"
          :key="item.path"
          :to="item.path"
          class="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-600 text-[var(--af-sidebar-text)] transition"
          :class="activePath === item.path ? 'bg-[var(--af-sidebar-active)] text-white' : 'hover:bg-white/8'"
        >
          <span class="w-5 text-center inline-flex items-center justify-center" v-html="item.icon"></span>
          <span :class="collapsed ? 'lg:hidden' : ''">{{ item.title }}</span>
        </RouterLink>
      </nav>
    </aside>

    <section class="flex min-h-screen flex-col" :class="collapsed ? 'lg:ml-20' : 'lg:ml-250px'">
      <header class="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-line bg-white/92 px-4 backdrop-blur lg:px-6">
        <div>
          <strong class="text-sm text-ink">{{ route.meta?.title || '后台' }}</strong>
        </div>
        <div class="flex items-center gap-3 text-sm">
          <span v-if="authStore.profileLoading" class="text-muted">加载账号中...</span>
          <template v-else>
            <span class="text-muted">{{ user?.username || '未登录' }}</span>
            <span class="af-tag info">{{ user?.roles?.join(', ') || '访客' }}</span>
          </template>
          <button class="af-btn-ghost" type="button" @click="doLogout">退出</button>
        </div>
      </header>

      <main class="p-4 lg:p-6">
        <RouterView />
      </main>
    </section>
  </div>
</template>
