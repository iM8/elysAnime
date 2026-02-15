import { http, setAccessToken } from './http'

export async function loginApi(account, password) {
  const { data } = await http.post('/auth/login', { account, password })
  setAccessToken(data.accessToken)
  return data
}

export async function registerApi({ username, email, password, inviteCode }) {
  const { data } = await http.post('/auth/register', { username, email, password, inviteCode })
  setAccessToken(data.accessToken)
  return data
}

export async function logoutApi() {
  try {
    await http.post('/auth/logout')
  } finally {
    setAccessToken('')
  }
}

export async function fetchMe() {
  const { data } = await http.get('/auth/me')
  return data.user
}

export async function fetchProfile() {
  const { data } = await http.get('/user/me/profile')
  return data
}

export async function changePassword(oldPassword, newPassword) {
  const { data } = await http.patch('/user/me/password', { oldPassword, newPassword })
  return data
}

export async function saveWatchHistory(payload) {
  const { data } = await http.post('/user/me/watch-history', payload)
  return data
}

export async function fetchWatchHistory({ page = 1, pageSize = 20 } = {}) {
  const { data } = await http.get('/user/me/watch-history', { params: { page, pageSize } })
  return data
}

export async function clearWatchHistoryApi() {
  const { data } = await http.delete('/user/me/watch-history')
  return data
}
