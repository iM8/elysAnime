import axios from 'axios'

const TOKEN_KEY = 'af_admin_access_token'

export function getAccessToken() {
  return localStorage.getItem(TOKEN_KEY) || ''
}

export function setAccessToken(token) {
  if (!token) {
    localStorage.removeItem(TOKEN_KEY)
    return
  }
  localStorage.setItem(TOKEN_KEY, token)
}

export const http = axios.create({
  baseURL: '/api/v1/admin',
  timeout: 20000,
  withCredentials: true,
})

http.interceptors.request.use((config) => {
  const token = getAccessToken()
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

http.interceptors.response.use(
  response => response,
  async (error) => {
    const status = error?.response?.status
    const originalRequest = error?.config || {}
    const requestUrl = String(originalRequest?.url || '')

    if (
      status === 401
      && !originalRequest._retry
      && !requestUrl.includes('/auth/refresh')
      && !requestUrl.includes('/auth/login')
    ) {
      originalRequest._retry = true

      try {
        const refreshResponse = await http.post('/auth/refresh')
        const nextToken = refreshResponse?.data?.accessToken || ''
        if (nextToken) {
          setAccessToken(nextToken)
          originalRequest.headers = {
            ...(originalRequest.headers || {}),
            Authorization: `Bearer ${nextToken}`,
          }
          return http(originalRequest)
        }
      } catch (_refreshError) {
        setAccessToken('')
      }
    }

    return Promise.reject(error)
  }
)
