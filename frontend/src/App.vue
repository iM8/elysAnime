<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { fetchProviders } from './services/api'
import { useAuthStore } from './stores/auth'
import AuthModal from './components/AuthModal.vue'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const searchKeyword = ref('')
const mobileSearchOpen = ref(false)
const providers = ref([])
const showAuthModal = ref(false)
const showUserMenu = ref(false)

const fallbackProviders = [
  { id: 'feifan', name: '非凡资源' },
  { id: 'liangzi', name: '量子资源' },
  { id: 'yinghua', name: '樱花资源' },
  { id: 'jinying', name: '金鹰资源' },
]

const providerOptions = computed(() => {
  return providers.value.length ? providers.value : fallbackProviders
})

const defaultProviderId = computed(() => {
  const hasFeifan = providerOptions.value.some(p => p.id === 'feifan')
  if (hasFeifan) return 'feifan'
  return providerOptions.value[0]?.id || 'feifan'
})

const currentProviderId = computed(() => {
  const queryProvider = typeof route.query.provider === 'string' ? route.query.provider : ''
  if (!queryProvider) return defaultProviderId.value
  const exists = providerOptions.value.some(p => p.id === queryProvider)
  return exists ? queryProvider : defaultProviderId.value
})

function buildQueryWithProvider(extraQuery = {}) {
  return {
    ...route.query,
    provider: currentProviderId.value,
    ...extraQuery,
  }
}

function doSearch() {
  const kw = searchKeyword.value.trim()
  if (!kw) return
  mobileSearchOpen.value = false
  router.push({ name: 'search', query: buildQueryWithProvider({ keyword: kw }) })
}

function handleUserClick() {
  if (authStore.isLoggedIn) {
    showUserMenu.value = !showUserMenu.value
  } else {
    showAuthModal.value = true
  }
}

function goProfile() {
  showUserMenu.value = false
  router.push({ name: 'profile' })
}

async function handleLogout() {
  showUserMenu.value = false
  await authStore.signOut()
}

watch(
  () => route.name,
  (to, from) => {
    if (from === 'search' && to === 'player') {
      searchKeyword.value = ''
    }
  }
)

onMounted(async () => {
  try {
    providers.value = await fetchProviders()
  } catch (e) {
    console.error('加载资源路线失败', e)
  }

  const queryProvider = typeof route.query.provider === 'string' ? route.query.provider : ''
  const queryValid = providerOptions.value.some(p => p.id === queryProvider)
  if (!queryProvider || !queryValid) {
    router.replace({
      query: {
        ...route.query,
        provider: defaultProviderId.value,
      },
    })
  }

  authStore.loadProfile()
})
</script>

<template>
  <!-- Desktop header -->
  <header
    class="fixed top-0 left-0 right-0 z-999 hidden md:flex h-70px items-center border-b border-[var(--af-border-soft-20)] bg-[var(--af-glass-header-desktop)] backdrop-blur-[18px] [box-shadow:var(--af-shadow-header)]">
    <div class="w-full h-full flex items-center justify-between gap-6 px-6 lg:px-10">
      <div class="flex items-center gap-6">
        <RouterLink class="text-26px font-800 text-[var(--af-header-text)] whitespace-nowrap shrink-0 tracking-[0.3px]"
          :to="{ name: 'home', query: buildQueryWithProvider() }">elysAnime</RouterLink>
        <nav class="flex items-center gap-5">
          <RouterLink :to="{ name: 'home', query: buildQueryWithProvider() }"
            exact-active-class="!text-[var(--af-header-text)] !font-700 !border-[var(--af-brand)]"
            class="h-70px inline-flex items-center border-b-3 border-transparent text-15px font-600 text-[var(--af-text-on-dark-60)] transition-colors hover:text-[var(--af-header-text)]">首页
          </RouterLink>
          <RouterLink :to="{ name: 'category', params: { type: 'all' }, query: buildQueryWithProvider() }"
            active-class="!text-[var(--af-header-text)] !font-700 !border-[var(--af-brand)]"
            class="h-70px inline-flex items-center border-b-3 border-transparent text-15px font-600 text-[var(--af-text-on-dark-60)] transition-colors hover:text-[var(--af-header-text)]">目录</RouterLink>
        </nav>
      </div>

      <div class="ml-auto flex items-center gap-2.5">
        <form class="w-380px flex items-center rounded-full border border-[var(--af-border-soft-24)] bg-[var(--af-glass-input)] backdrop-blur-[10px] px-2 py-1.5"
          @submit.prevent="doSearch">
          <input v-model="searchKeyword" placeholder="搜索动漫名称..."
            class="bg-transparent border-none text-[var(--af-header-text)] rounded-full px-3 py-1.5 transition-all w-full outline-none placeholder:text-[var(--af-text-on-dark-42)] focus:(bg-[var(--af-ink-overlay-22)])" />
          <button type="submit"
            class="shrink-0 rounded-full px-3 py-1.5 text-[var(--af-text-on-dark-74)] border border-transparent transition-colors hover:(text-[var(--af-header-text)] border-[var(--af-border-soft-34)])">搜索</button>
        </form>
        <RouterLink
          :to="{ name: 'history', query: buildQueryWithProvider() }"
          aria-label="历史观看"
          title="历史观看"
          class="shrink-0 inline-flex items-center justify-center w-36px h-36px rounded-full border border-[var(--af-border-soft-24)] bg-[var(--af-glass-input)] text-[var(--af-text-on-dark-74)] transition-colors hover:(text-[var(--af-header-text)] border-[var(--af-border-soft-34)])"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>
          </svg>
        </RouterLink>
        <!-- User button -->
        <div class="relative">
          <button
            type="button"
            aria-label="用户"
            title="用户"
            class="shrink-0 inline-flex items-center justify-center w-36px h-36px rounded-full border border-[var(--af-border-soft-24)] bg-[var(--af-glass-input)] text-[var(--af-text-on-dark-74)] transition-colors hover:(text-[var(--af-header-text)] border-[var(--af-border-soft-34)])"
            @click="handleUserClick"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>
            </svg>
          </button>
          <!-- Dropdown menu -->
          <div
            v-if="showUserMenu && authStore.isLoggedIn"
            class="absolute right-0 top-full mt-2 w-160px rounded-xl border border-[var(--af-border-soft-20)] bg-[var(--af-bg-main)] shadow-lg overflow-hidden z-10"
          >
            <div class="px-3 py-2.5 border-b border-[var(--af-border-soft-20)] text-13px text-[var(--af-text-sub)]">
              {{ authStore.user?.username }}
            </div>
            <button
              type="button"
              class="w-full px-3 py-2 text-left text-13px text-[var(--af-text-main)] hover:bg-[var(--af-hover-white-6)] transition"
              @click="goProfile"
            >个人中心</button>
            <button
              type="button"
              class="w-full px-3 py-2 text-left text-13px text-red-400 hover:bg-[var(--af-hover-white-6)] transition"
              @click="handleLogout"
            >退出登录</button>
          </div>
        </div>
      </div>
    </div>
  </header>

  <!-- Mobile header -->
  <header
    class="flex md:hidden sticky top-0 z-999 text-[var(--af-header-text)] p-3 items-center justify-between border-b border-[var(--af-border-soft-20)] bg-[var(--af-glass-header-mobile)] backdrop-blur-[14px]">
    <RouterLink class="text-22px font-800 text-[var(--af-header-text)]" :to="{ name: 'home', query: buildQueryWithProvider() }">elysAnime</RouterLink>
    <div class="flex gap-2.5">
      <RouterLink
        :to="{ name: 'history', query: buildQueryWithProvider() }"
        aria-label="历史观看"
        title="历史观看"
        class="text-[var(--af-header-text)] bg-[var(--af-glass-icon)] border border-[var(--af-border-soft-24)] rounded-[10px] px-2.5 py-1.5 inline-flex items-center justify-center"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>
        </svg>
      </RouterLink>
      <!-- User button (mobile) -->
      <button
        type="button"
        class="text-[var(--af-header-text)] bg-[var(--af-glass-icon)] border border-[var(--af-border-soft-24)] rounded-[10px] px-2.5 py-1.5 inline-flex items-center justify-center"
        @click="handleUserClick"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>
        </svg>
      </button>
      <button @click="mobileSearchOpen = true"
        class="text-[var(--af-header-text)] bg-[var(--af-glass-icon)] border border-[var(--af-border-soft-24)] rounded-[10px] px-2.5 py-1.5 inline-flex items-center justify-center">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
        </svg>
      </button>
    </div>
  </header>

  <!-- Mobile search overlay -->
  <div class="hidden fixed top-0 left-0 right-0 bg-[var(--af-glass-overlay)] backdrop-blur-[14px] border-b border-[var(--af-border-soft-20)] p-3 z-1000 gap-2 items-center"
    :class="{ 'flex': mobileSearchOpen }">
    <input v-model="searchKeyword" placeholder="搜索动漫..." @keydown.enter="doSearch" autofocus
      class="flex-1 border border-[var(--af-border-soft-24)] bg-[var(--af-glass-input-mobile)] text-[var(--af-text-main)] rounded-full p-2.5 text-15px outline-none" />
    <button @click="doSearch"
      class="text-[var(--af-header-text)] text-14px py-2 px-3 rounded-full border border-transparent hover:border-[var(--af-border-soft-34)]">搜索</button>
    <button @click="mobileSearchOpen = false"
      class="text-[var(--af-text-on-dark-84)] text-14px py-2 px-3 rounded-[10px] border border-[var(--af-border-soft-10)] hover:bg-[var(--af-hover-white-6)]">取消</button>
  </div>

  <!-- Mobile Nav bar (Keep for mobile only if needed, or hide on desktop via CSS) -->
  <nav
    class="block md:hidden bg-[var(--af-glass-nav)] backdrop-blur-[12px] border-b border-[var(--af-border-soft-20)] overflow-x-auto whitespace-nowrap sticky top-54px z-900">
    <div class="container-base flex gap-0 min-w-max px-2.5">
      <RouterLink :to="{ name: 'home', query: buildQueryWithProvider() }" active-class="text-[var(--af-header-text)] border-[var(--af-brand)]"
        class="block p-2.5 text-14px text-[var(--af-text-main)] border-b-3 border-transparent transition-colors hover:text-[var(--af-brand)]"
        exact>首页</RouterLink>
      <RouterLink :to="{ name: 'category', params: { type: 'all' }, query: buildQueryWithProvider() }" active-class="text-[var(--af-header-text)] border-[var(--af-brand)]"
        class="block p-2.5 text-14px text-[var(--af-text-main)] border-b-3 border-transparent transition-colors hover:text-[var(--af-brand)]">目录
      </RouterLink>
    </div>
  </nav>

  <!-- Click outside to close user menu -->
  <div v-if="showUserMenu" class="fixed inset-0 z-998" @click="showUserMenu = false"></div>

  <!-- Main content -->
  <main class="min-h-[calc(100vh-200px)] pt-54px md:pt-76px">
    <RouterView />
  </main>

  <!-- Footer -->
  <footer class="bg-[var(--af-glass-footer)] border-t border-[var(--af-border-soft-20)] text-[var(--af-text-on-dark-60)] text-center p-5 text-12px mt-10">
    <div class="container-base">
      <p>elysAnime — 学习用途项目，请严格遵守法律法规与版权要求。</p>
      <p class="mt-1">本项目代码主要由 AI 生成，作者未逐行审阅或手工改写。</p>
    </div>
  </footer>

  <!-- Auth Modal -->
  <AuthModal v-if="showAuthModal" @close="showAuthModal = false" />
</template>
