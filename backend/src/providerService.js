const axios = require('axios')
const { defaultProviders, appConfig } = require('./config')

const cache = new Map()
const CLASS_CACHE_TTL = 3600 * 1000 // 1 hour for class list
const LIST_CACHE_TTL = 10 * 60 * 1000 // 10 mins for lists
const CACHE_MAX_ENTRIES = 2000
const CACHE_CLEANUP_INTERVAL_MS = 10 * 60 * 1000 // 10 mins

function cleanExpiredCache() {
  const now = Date.now()
  for (const [key, entry] of cache) {
    if (entry.expireAt <= now) {
      cache.delete(key)
    }
  }
  // If still over limit after expiry cleanup, evict oldest entries
  if (cache.size > CACHE_MAX_ENTRIES) {
    const entries = [...cache.entries()]
      .sort((a, b) => a[1].expireAt - b[1].expireAt)
    const toRemove = entries.slice(0, cache.size - CACHE_MAX_ENTRIES)
    for (const [key] of toRemove) {
      cache.delete(key)
    }
  }
}

const _cacheCleanupTimer = setInterval(cleanExpiredCache, CACHE_CLEANUP_INTERVAL_MS)
if (typeof _cacheCleanupTimer.unref === 'function') {
  _cacheCleanupTimer.unref()
}

function getProviders() {
  return defaultProviders
    .filter((provider) => provider.enabled && provider.baseUrl)
    .map((provider) => ({
      id: provider.id,
      name: provider.name,
      baseUrl: provider.baseUrl,
    }))
}

function getProviderOrThrow(providerId) {
  const providers = getProviders()
  const fallback = providers[0]
  const normalizedProviderId = String(providerId || '').trim().toLowerCase()
  const localProviderAliases = new Set(['animeflux', 'elysanime', 'elysanime-local'])

  if (!providers.length) {
    const error = new Error('当前没有可用的资源路线，请检查后端 .env 配置')
    error.status = 500
    throw error
  }

  if (!normalizedProviderId || localProviderAliases.has(normalizedProviderId)) {
    return fallback
  }

  const provider = providers.find((item) => item.id === normalizedProviderId)
  if (!provider) {
    const error = new Error(`资源路线不存在: ${providerId}`)
    error.status = 400
    throw error
  }

  return provider
}

function buildCacheKey(providerId, context, params) {
  return `${providerId}:${context}:${JSON.stringify(params)}`
}

async function fetchMacCms(provider, params) {
  const cacheKey = buildCacheKey(provider.id, 'raw', params)
  const now = Date.now()
  const cached = cache.get(cacheKey)

  if (cached && cached.expireAt > now) {
    return cached.value
  }

  try {
    const response = await axios.get(provider.baseUrl, {
      params,
      timeout: appConfig.requestTimeout,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        Referer: provider.baseUrl,
        Origin: new URL(provider.baseUrl).origin,
      },
    })

    if (!response.data || typeof response.data !== 'object') {
      throw new Error('Invalid response format')
    }

    cache.set(cacheKey, {
      expireAt: now + LIST_CACHE_TTL,
      value: response.data,
    })

    return response.data
  } catch (err) {
    console.error(`MacCMS fetch error (${provider.name}):`, err.message)
    throw err
  }
}

/**
 * Clean messy titles from MacCMS
 * e.g. "【04月新番】怪兽8号[01]..." -> "怪兽8号"
 */
function cleanTitle(title) {
  if (!title) return ''
  return title
    .replace(/^【.*?】/, '') // Remove leading 【...】
    .replace(/^\[.*?\]/, '') // Remove leading [...]
    .replace(/\s*\[.*?\]$/, '') // Remove trailing [...] (often episode count)
    .replace(/\s*（.*?）$/, '') // Remove trailing （...）
    .replace(/\s*\(.*?\)$/, '') // Remove trailing (...)
    .replace(/\s*第\S+集$/, '') // Remove episode number suffix
    .replace(/\s*更新至\S+$/, '')
    .trim()
}

function parsePositiveInt(value) {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return 0
  return Math.floor(num)
}

function extractEpisodeCountFromText(text) {
  const value = String(text || '')
  const patterns = [
    /全\s*(\d+)\s*[集话]/i,
    /共\s*(\d+)\s*[集话]/i,
    /(?:更新至|更至|更新到|已更新至)\s*第?\s*(\d+)\s*[集话]/i,
    /第?\s*(\d+)\s*[集话]\s*(?:完|完结)/i,
    /第?\s*(\d+)\s*[集话]/i,
  ]

  for (const pattern of patterns) {
    const match = value.match(pattern)
    const count = parsePositiveInt(match?.[1])
    if (count > 0) return count
  }

  return 0
}

function parseEpisodes(item) {
  return (
    parsePositiveInt(item.vod_total) ||
    extractEpisodeCountFromText(item.vod_serial) ||
    extractEpisodeCountFromText(item.vod_remarks)
  )
}

function parseIsFinished(item) {
  if (String(item.vod_isend || '') === '1') return true

  const merged = `${item.vod_remarks || ''} ${item.vod_state || ''} ${item.vod_serial || ''}`
  return /完结|已完结|全\s*\d+\s*[集话]/i.test(merged)
}

function normalizeVodItem(item) {
  const episodes = parseEpisodes(item)
  const isFinished = parseIsFinished(item)

  return {
    id: String(item.vod_id || ''),
    title: cleanTitle(item.vod_name) || item.vod_name || '未知标题',
    originalTitle: item.vod_name || '',
    cover: item.vod_pic || '',
    remarks: item.vod_remarks || '',
    episodes,
    isFinished,
    updateTime: item.vod_time || '',
    typeName: item.type_name || '',
    area: item.vod_area || '',
    year: item.vod_year || '',
    score: item.vod_score || '',
    // Add these for Jikan compatibility if needed by frontend
    hasResource: true,
  }
}

/**
 * Get IDs for Anime categories dynamically
 * Returns object with 'all' and 'japanese' lists
 */
async function getAnimeClassIds(provider) {
  const cacheKey = `class:${provider.id}`
  const now = Date.now()
  const cached = cache.get(cacheKey)

  if (cached && cached.expireAt > now) {
    return cached.value
  }

  // Fetch full category list
  const data = await fetchMacCms(provider, { ac: 'list' })
  const classes = data.class || []

  // Filter for '动漫', '动画', 'Anime'
  const allAnimeClasses = classes.filter(c =>
    /动漫|动画|Anime/i.test(c.type_name)
  )

  // Specific filter for Japanese anime
  const japaneseAnimeClasses = allAnimeClasses.filter(c =>
    /日韩|日本|Japan/i.test(c.type_name)
  )

  const result = {
    all: allAnimeClasses.map(c => c.type_id),
    japanese: japaneseAnimeClasses.map(c => c.type_id)
  }

  // Cache for longer duration (classes rarely change)
  cache.set(cacheKey, {
    expireAt: now + CLASS_CACHE_TTL,
    value: result
  })

  return result
}

/**
 * Get full list of Anime categories (id, name)
 */
async function getAnimeCategories(providerId) {
  const provider = getProviderOrThrow(providerId)
  const cacheKey = `categories:${provider.id}`
  const now = Date.now()
  const cached = cache.get(cacheKey)

  if (cached && cached.expireAt > now) {
    return cached.value
  }

  const data = await fetchMacCms(provider, { ac: 'list' })
  const classes = data.class || []

  // Filter for anime
  const animeClasses = classes.filter(c =>
    /动漫|动画|Anime/i.test(c.type_name)
  )

  const result = animeClasses.map(c => ({
    type_id: c.type_id,
    type_name: c.type_name
  }))

  cache.set(cacheKey, {
    expireAt: now + CLASS_CACHE_TTL,
    value: result
  })

  return result
}

/**
 * Fetch latest anime updates (Direct logic)
 * Prioritizes Japanese anime for the main list unless specific filters provided
 */
async function getLatestAnime(providerId, page = 1, filters = {}) {
  const provider = getProviderOrThrow(providerId)

  let typeParam = ''

  // If a specific category is requested, use it
  if (filters.type) {
    typeParam = filters.type
  } else {
    // Otherwise use default logic (Japanese priority)
    const ids = await getAnimeClassIds(provider)
    const targetIds = ids.japanese.length > 0 ? ids.japanese : ids.all
    if (!targetIds.length) {
      return { items: [], total: 0, page: 1, pageCount: 0 }
    }
    typeParam = targetIds.join(',')
  }

  // Construct params
  const apiParams = {
    ac: 'detail',
    t: typeParam,
    pg: page,
    ...filters // Merge other filters (year, area, etc. if provider supports)
  }

  // Remove our internal 'type' from apiParams if it conflicts with 't'
  // But standard MacCMS uses 't' for type_id. filters.type maps to 't'.
  // We already handled 't' via typeParam. delete filters.type if present to clean up?
  // Actually we used filters.type above. Let's make sure we don't duplicate.
  delete apiParams.type

  const data = await fetchMacCms(provider, apiParams)

  return {
    items: (data.list || []).map(normalizeVodItem),
    total: Number(data.total || 0),
    page: Number(data.page || page),
    pageCount: Number(data.pagecount || 1),
    class: data.class // pass full class list if needed
  }
}

/**
 * Fetch schedule-like data (grouped by update time)
 * Prioritizes Japanese anime
 */
async function getAnimeSchedule(providerId) {
  const provider = getProviderOrThrow(providerId)
  const ids = await getAnimeClassIds(provider)

  // Use Japanese IDs for schedule too
  const targetIds = ids.japanese.length > 0 ? ids.japanese : ids.all

  if (!targetIds.length) return []

  const typeParam = targetIds.join(',')
  const data = await fetchMacCms(provider, {
    ac: 'detail',
    t: typeParam,
    pg: 1,
    limit: 100
  })

  const rawItems = (data.list || []).map(normalizeVodItem)

  // Group by day of week
  const weekdayLabels = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const groups = new Array(7).fill(null).map(() => [])

  rawItems.forEach(item => {
    const date = new Date(item.updateTime.replace(/-/g, '/'))
    if (!isNaN(date.getTime())) {
      const day = date.getDay() // 0 = Sunday
      groups[day].push(item)
    }
  })

  return weekdayLabels.map((label, i) => ({
    day: i,
    label,
    items: groups[i].slice(0, 20)
  }))
}

// Keep legacy functions for backward compatibility if needed
function parsePlaySources(vodPlayFrom, vodPlayUrl) {
  const fromList = (vodPlayFrom || '').split('$$$').filter(Boolean)
  const urlGroups = (vodPlayUrl || '').split('$$$')

  return fromList
    .map((lineName, lineIndex) => {
      const episodesRaw = (urlGroups[lineIndex] || '').split('#').filter(Boolean)
      const episodes = episodesRaw
        .map((episodeRaw, episodeIndex) => {
          const delimiterIndex = episodeRaw.lastIndexOf('$')
          if (delimiterIndex === -1) {
            return {
              index: episodeIndex,
              title: `第${episodeIndex + 1}集`,
              playUrl: episodeRaw,
            }
          }
          const title = episodeRaw.slice(0, delimiterIndex).trim() || `第${episodeIndex + 1}集`
          const playUrl = episodeRaw.slice(delimiterIndex + 1).trim()
          return { index: episodeIndex, title, playUrl }
        })
        .filter((episode) => Boolean(episode.playUrl))
      return { index: lineIndex, name: lineName, episodes }
    })
    .filter((line) => line.episodes.length > 0)
}

async function getHomeData(providerId) {
  // Legacy support - re-route to new logic internally if you want, 
  // or keep as-is if strictly used by old code. 
  // For pivot, we prioritize getLatestAnime.
  // We can just reuse getLatestAnime logic here for the 'latest' part.

  const latestData = await getLatestAnime(providerId, 1)
  const timeline = await getAnimeSchedule(providerId)

  return {
    provider: { id: providerId || 'default', name: '' },
    hot: latestData.items.slice(0, 10), // Reuse latest as hot for now
    latest: latestData.items,
    japanese: [], // Deprecated
    newSeason: [], // Deprecated
    western: [], // Deprecated
    timeline,
  }
}

async function getDetailData(providerId, vodId) {
  const provider = getProviderOrThrow(providerId)
  const detailData = await fetchMacCms(provider, { ac: 'detail', ids: vodId })
  const detail = (detailData.list || [])[0]

  if (!detail) {
    const error = new Error('未找到该视频详情')
    error.status = 404
    throw error
  }

  const sources = parsePlaySources(detail.vod_play_from, detail.vod_play_url)

  return {
    provider: {
      id: provider.id,
      name: provider.name,
    },
    detail: {
      id: String(detail.vod_id),
      title: cleanTitle(detail.vod_name) || detail.vod_name,
      cover: detail.vod_pic || '',
      remarks: detail.vod_remarks || '',
      episodes: parseEpisodes(detail),
      isFinished: parseIsFinished(detail),
      content: detail.vod_content || detail.vod_blurb || '',
      actor: detail.vod_actor || '',
      director: detail.vod_director || '',
      area: detail.vod_area || '',
      year: detail.vod_year || '',
      score: detail.vod_score || '',
      updateTime: detail.vod_time || '',
      sources,
    },
  }
}

async function searchAnime(providerId, keyword, page = 1) {
  const provider = getProviderOrThrow(providerId)
  const listData = await fetchMacCms(provider, { ac: 'detail', wd: keyword, pg: page })

  return {
    provider: {
      id: provider.id,
      name: provider.name,
    },
    keyword,
    page: Number(listData.page || page),
    pageCount: Number(listData.pagecount || 1),
    total: Number(listData.total || 0),
    items: (listData.list || []).map(normalizeVodItem),
  }
}

module.exports = {
  getProviders,
  getProviderOrThrow,
  getHomeData,
  getDetailData,
  searchAnime,
  getLatestAnime,
  getAnimeSchedule,
  getAnimeCategories,
  fetchMacCms,
  parsePlaySources,
  cleanTitle,
  normalizeVodItem,
  appConfig,
}
