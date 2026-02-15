import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { getAccessToken } from '../services/http'
import { fetchMe, loginApi, registerApi, logoutApi } from '../services/authApi'

export const useAuthStore = defineStore('auth', () => {
  const user = ref(null)
  const profileLoaded = ref(false)

  const isLoggedIn = computed(() => !!user.value && !!getAccessToken())

  async function loadProfile() {
    try {
      const token = getAccessToken()
      if (!token) {
        user.value = null
        profileLoaded.value = true
        return
      }
      user.value = await fetchMe()
    } catch (_error) {
      user.value = null
    } finally {
      profileLoaded.value = true
    }
  }

  async function signIn(account, password) {
    const result = await loginApi(account, password)
    user.value = result.user
    return result
  }

  async function signUp({ username, email, password, inviteCode }) {
    const result = await registerApi({ username, email, password, inviteCode })
    user.value = result.user
    return result
  }

  async function signOut() {
    await logoutApi()
    user.value = null
  }

  return {
    user,
    profileLoaded,
    isLoggedIn,
    loadProfile,
    signIn,
    signUp,
    signOut,
  }
})
