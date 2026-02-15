import axios from 'axios'

const http = axios.create({
  baseURL: '/api',
  timeout: 15000,
})

export async function fetchProviders() {
  const { data } = await http.get('/providers')
  return data.providers || []
}

export async function fetchHome(provider) {
  try {
    const { data } = await http.get('/v1/public/home')
    return data
  } catch (_error) {
    const { data } = await http.get('/home', {
      params: { provider },
    })
    return data
  }
}

export async function fetchHomeColumns(limit = 12) {
  try {
    const { data } = await http.get('/v1/public/home-columns', {
      params: { limit },
    })
    return data.columns || []
  } catch (_error) {
    console.error('Failed to fetch home columns', _error)
    return []
  }
}

export async function fetchCatalog(page = 1, filters = {}) {
  try {
    const { data } = await http.get('/v1/public/columns/recent-updates', {
      params: { page, ...filters },
    })
    return {
      provider: {
        id: 'elysanime',
        name: 'elysAnime',
      },
      page: data.page || 1,
      pageCount: data.pageCount || 1,
      total: data.total || 0,
      items: data.items || [],
    }
  } catch (_error) {
    const { data } = await http.get('/catalog', {
      params: { page, ...filters },
    })
    return data
  }
}

export async function fetchDetail(id, provider) {
  try {
    const { data } = await http.get(`/v1/public/anime/${id}`, {
      params: { provider },
    })
    return data
  } catch (_error) {
    const { data } = await http.get(`/detail/${id}`, {
      params: { provider },
    })
    return data
  }
}

export async function fetchDetailRecommendations(id, provider, limit = 8) {
  const { data } = await http.get(`/detail/${id}/recommendations`, {
    params: { provider, limit },
  })
  return data
}

export async function searchAnime(keyword, provider, page = 1) {
  try {
    const { data } = await http.get('/v1/public/search', {
      params: { keyword, page },
    })
    return data
  } catch (_error) {
    const { data } = await http.get('/search', {
      params: { keyword, provider, page },
    })
    return data
  }
}

export function buildProxyUrl(target) {
  return `/api/proxy?target=${encodeURIComponent(target)}`
}

export async function fetchLatestUpdates(provider, page = 1, filters = {}) {
  const { data } = await http.get('/vod/latest', {
    params: { provider, page, ...filters },
  })
  return data
}

export async function fetchSchedule(provider) {
  const { data } = await http.get('/vod/schedule', {
    params: { provider },
  })
  return data
}

export async function fetchCategories(provider) {
  const { data } = await http.get('/vod/categories', {
    params: { provider },
  })
  return data.categories || []
}
