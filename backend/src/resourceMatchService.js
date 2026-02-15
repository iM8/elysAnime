const {
  getProviders,
  fetchMacCms,
  parsePlaySources,
  cleanTitle,
} = require('./providerService')

const MATCH_CACHE_TTL = 10 * 60 * 1000
const matchCache = new Map()

function getCached(key) {
  const entry = matchCache.get(key)
  if (entry && entry.expireAt > Date.now()) {
    return entry.value
  }
  return null
}

function setCached(key, value) {
  matchCache.set(key, {
    value,
    expireAt: Date.now() + MATCH_CACHE_TTL,
  })
}

function normalizeTitle(title) {
  if (!title) return ''
  return String(title)
    .toLowerCase()
    .replace(/[\s\-_·・:：!！?？。、，,.;；()（）\[\]【】「」『』"'\/～~]/g, '')
    .trim()
}

function extractCjk(text) {
  if (!text) return ''
  return String(text).replace(/[^\u4e00-\u9fff\u3400-\u4dbf]/g, '')
}

function removeSeasonSuffix(title) {
  if (!title) return ''

  return String(title)
    .replace(/\s*(第[0-9一二三四五六七八九十]+[期季]|[0-9]+nd|[0-9]+rd|[0-9]+th|[0-9]+st)\s*/gi, '')
    .replace(/\s*(season\s*\d+|\d+\s*season)/gi, '')
    .replace(/\s*第?\d+期?\s*$/g, '')
    .trim()
}

function buildSubjectTitles(detail) {
  const titles = []
  const seen = new Set()

  function add(title) {
    const value = String(title || '').trim()
    if (!value || seen.has(value)) return
    seen.add(value)
    titles.push(value)
  }

  add(detail?.title)
  add(detail?.originalTitle)

  if (Array.isArray(detail?.aliases)) {
    detail.aliases.forEach(add)
  }

  return titles
}

function buildSearchKeywords(titles) {
  const keywords = []
  const seen = new Set()

  function add(value) {
    const text = String(value || '').trim()
    if (!text || text.length < 2 || seen.has(text)) return
    seen.add(text)
    keywords.push(text)
  }

  titles.forEach((title) => {
    add(title)
    add(removeSeasonSuffix(title))
    add(extractCjk(title))
    add(extractCjk(removeSeasonSuffix(title)))
  })

  return keywords.slice(0, 10)
}

function scoreMatch(titles, providerItem) {
  const providerName = String(providerItem?.vod_name || '')
  const providerNorm = normalizeTitle(providerName)
  const providerCjk = extractCjk(providerName)
  let best = 0

  for (const title of titles) {
    const titleNorm = normalizeTitle(title)
    const titleCjk = extractCjk(title)
    const baseNorm = normalizeTitle(removeSeasonSuffix(title))
    const providerBaseNorm = normalizeTitle(removeSeasonSuffix(providerName))

    if (titleNorm && providerNorm && titleNorm === providerNorm) {
      best = Math.max(best, 100)
      continue
    }

    if (titleNorm && providerNorm && (titleNorm.includes(providerNorm) || providerNorm.includes(titleNorm))) {
      best = Math.max(best, 84)
    }

    if (baseNorm && providerBaseNorm && baseNorm === providerBaseNorm) {
      best = Math.max(best, 80)
    }

    if (titleCjk && providerCjk && titleCjk.length >= 2) {
      if (providerCjk.includes(titleCjk) || titleCjk.includes(providerCjk)) {
        best = Math.max(best, 72)
      }
    }
  }

  if (best > 0 && /动漫|番剧|日韩|动画/i.test(String(providerItem?.type_name || ''))) {
    best += 8
  }

  return best
}

async function searchProvider(provider, keyword) {
  if (!keyword) return []

  try {
    const data = await fetchMacCms(provider, {
      ac: 'detail',
      wd: keyword,
      pg: 1,
    })

    return Array.isArray(data?.list) ? data.list : []
  } catch (error) {
    console.warn(`搜索资源站失败 (${provider.name}): ${error.message}`)
    return []
  }
}

async function getMatchDetail(provider, vodId, fallbackItem) {
  if (fallbackItem?.vod_play_url) return fallbackItem

  try {
    const data = await fetchMacCms(provider, {
      ac: 'detail',
      ids: vodId,
    })

    return Array.isArray(data?.list) ? data.list[0] || fallbackItem : fallbackItem
  } catch (error) {
    console.warn(`拉取资源站详情失败 (${provider.name}): ${error.message}`)
    return fallbackItem
  }
}

async function matchOneProvider(detail, provider, titles, keywords) {
  let bestScore = 0
  let bestItem = null

  for (const keyword of keywords) {
    const results = await searchProvider(provider, keyword)
    if (!results.length) continue

    for (const item of results) {
      const score = scoreMatch(titles, item)
      if (score > bestScore) {
        bestScore = score
        bestItem = item
      }
    }

    if (bestScore >= 90) break
  }

  if (!bestItem || bestScore < 42) {
    return {
      provider: {
        id: provider.id,
        name: provider.name,
      },
      matched: false,
      score: bestScore,
      vodId: '',
      title: '',
      remarks: '',
      updateTime: '',
      sourceCount: 0,
      sources: [],
    }
  }

  const vodId = String(bestItem.vod_id || '')
  const detailItem = await getMatchDetail(provider, vodId, bestItem)
  const rawSources = parsePlaySources(detailItem?.vod_play_from, detailItem?.vod_play_url)

  const sources = rawSources.map((source, sourceIndex) => ({
    index: sourceIndex,
    name: source.name || `线路${sourceIndex + 1}`,
    episodes: Array.isArray(source.episodes)
      ? source.episodes
          .map((episode, episodeIndex) => ({
            index: episodeIndex,
            title: episode.title || `第${episodeIndex + 1}集`,
            playUrl: episode.playUrl,
          }))
          .filter((episode) => Boolean(episode.playUrl))
      : [],
  }))

  return {
    provider: {
      id: provider.id,
      name: provider.name,
    },
    matched: sources.length > 0,
    score: bestScore,
    vodId,
    title: cleanTitle(detailItem?.vod_name) || detailItem?.vod_name || detail.title,
    remarks: detailItem?.vod_remarks || '',
    updateTime: detailItem?.vod_time || '',
    sourceCount: sources.length,
    sources,
  }
}

function sortMatches(matches, preferredProviderId) {
  const list = [...matches]

  return list.sort((a, b) => {
    if (a.matched !== b.matched) return a.matched ? -1 : 1

    if (preferredProviderId) {
      const aPreferred = a.provider.id === preferredProviderId
      const bPreferred = b.provider.id === preferredProviderId
      if (aPreferred !== bPreferred) return aPreferred ? -1 : 1
    }

    return b.score - a.score
  })
}

function mergeSources(matches) {
  const merged = []

  matches.forEach((match) => {
    if (!match.matched) return

    match.sources.forEach((source) => {
      merged.push({
        index: merged.length,
        name: `${match.provider.name} · ${source.name}`,
        providerId: match.provider.id,
        providerName: match.provider.name,
        episodes: source.episodes,
      })
    })
  })

  return merged
}

async function findBangumiResources(detail, preferredProviderId = '') {
  const subjectId = String(detail?.id || '').trim()
  if (!subjectId) {
    return {
      hasResource: false,
      matches: [],
      sources: [],
      resourceProviders: [],
    }
  }

  const cacheKey = `bangumi:resource:${subjectId}`
  const cached = getCached(cacheKey)

  let rawMatches = cached
  if (!rawMatches) {
    const providers = getProviders()
    const titles = buildSubjectTitles(detail)
    const keywords = buildSearchKeywords(titles)

    rawMatches = await Promise.all(
      providers.map((provider) => matchOneProvider(detail, provider, titles, keywords))
    )

    setCached(cacheKey, rawMatches)
  }

  const orderedMatches = sortMatches(rawMatches, preferredProviderId)
  const sources = mergeSources(orderedMatches)

  return {
    hasResource: sources.length > 0,
    matches: orderedMatches,
    sources,
    resourceProviders: orderedMatches
      .filter((item) => item.matched)
      .map((item) => item.provider),
  }
}

module.exports = {
  findBangumiResources,
}
