import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { fetchMe, login, logout } from '@/services/api'
import { getAccessToken } from '@/services/http'

export const useAuthStore = defineStore('auth', () => {
  const user = ref(null)
  const profileLoading = ref(false)

  const isLoggedIn = computed(() => Boolean(getAccessToken()))

  async function loadProfile() {
    if (!isLoggedIn.value) {
      user.value = null
      return null
    }

    profileLoading.value = true
    try {
      user.value = await fetchMe()
      return user.value
    } finally {
      profileLoading.value = false
    }
  }

  async function signIn(account, password) {
    await login(account, password)
    return loadProfile()
  }

  async function signOut() {
    try {
      await logout()
    } finally {
      user.value = null
    }
  }

  return {
    user,
    profileLoading,
    isLoggedIn,
    loadProfile,
    signIn,
    signOut,
  }
})
