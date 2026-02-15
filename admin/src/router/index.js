import { createRouter, createWebHistory } from 'vue-router'
import { getAccessToken } from '@/services/http'
import { routes } from './routes'

const router = createRouter({
  history: createWebHistory(),
  routes,
})

router.beforeEach(async (to) => {
  const title = to.meta?.title ? `${to.meta.title} · elysAnime Admin` : 'elysAnime Admin'
  document.title = title

  const token = getAccessToken()
  const isPublic = Boolean(to.meta?.public)

  if (!isPublic && !token) {
    return {
      name: 'login',
      query: {
        redirect: to.fullPath,
      },
    }
  }

  if (to.name === 'login' && token) {
    return {
      path: typeof to.query.redirect === 'string' ? to.query.redirect : '/dashboard',
      replace: true,
    }
  }

  return true
})

export default router
