const axios = require('axios')
const { prisma } = require('../../db/prisma')
const { parsePlaySources } = require('../../providerService')
const { getBangumiSubjectDetail } = require('../../bangumiService')
const { createHttpError } = require('../shared/errors')
const { writeAuditLog } = require('../audit/auditService')
const { getEnabledResourceApis } = require('../resourceApi/resourceApiService')

const AUTO_BIND_SCORE = Number(process.env.RESOURCE_AUTO_BIND_SCORE || 80)
const REVIEW_SCORE = Number(process.env.RESOURCE_REVIEW_SCORE || 50)

const JOB_TIMEOUT_MS = 30 * 60 * 1000 // 30 minutes
const API_REQUEST_INTERVAL_MS = 200 // min interval per API

function withTimeout(promise, ms, message = 'Operation timed out') {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

const apiLastRequestAt = new Map()

async function enforceRateLimit(apiId) {
  const now = Date.now()
  const last = apiLastRequestAt.get(apiId) || 0
  const elapsed = now - last
  if (elapsed < API_REQUEST_INTERVAL_MS) {
    await new Promise((resolve) => setTimeout(resolve, API_REQUEST_INTERVAL_MS - elapsed))
  }
  apiLastRequestAt.set(apiId, Date.now())
}

const queueState = {
  processing: false,
}

function withComputedJobFields(job) {
  if (!job) return job
  const totalItems = Math.max(0, Number(job.totalItems) || 0)
  const successItems = Math.max(0, Number(job.successItems) || 0)
  const failedItems = Math.max(0, Number(job.failedItems) || 0)
  const completedItems = Math.min(totalItems, successItems + failedItems)
  return {
    ...job,
    completedItems,
  }
}

function hasDatabaseConfigured() {
  return Boolean(String(process.env.DATABASE_URL || '').trim())
}

function normalizeTitle(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\s\-_·・:：!！?？。、，,.;；()（）\[\]【】「」『』"'\/～~]/g, '')
    .trim()
}

function extractCjk(text) {
  return String(text || '').replace(/[^\u4e00-\u9fff\u3400-\u4dbf]/g, '')
}

function extractJpKana(text) {
  return String(text || '').replace(/[^\u3040-\u30ff\u31f0-\u31ff\uff66-\uff9f]/g, '')
}

function cjkOverlapRatio(a, b) {
  if (!a || !b) return 0
  const shorter = a.length <= b.length ? a : b
  const longer = a.length <= b.length ? b : a
  if (!shorter.length) return 0
  let matched = 0
  const longerChars = new Set(longer)
  for (const ch of shorter) {
    if (longerChars.has(ch)) matched += 1
  }
  return matched / shorter.length
}

function stripBracketContent(text) {
  return String(text || '')
    .replace(/[（(【\[][^)）】\]]*[)）】\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function removeSeasonSuffix(title) {
  if (!title) return ''

  return String(title)
    .replace(/\s*(第[0-9一二三四五六七八九十]+[期季]|[0-9]+nd|[0-9]+rd|[0-9]+th|[0-9]+st)\s*/gi, '')
    .replace(/\s*(season\s*\d+|\d+\s*season)/gi, '')
    .replace(/\s*第?\d+期?\s*$/g, '')
    .trim()
}

function extractPrimaryTitle(title) {
  const raw = String(title || '').trim()
  if (!raw) return ''

  const cleaned = removeSeasonSuffix(stripBracketContent(raw))
  const parts = cleaned
    .split(/\s*[-—–:：|｜/·・]\s*/)
    .map((item) => item.trim())
    .filter(Boolean)

  return parts[0] || cleaned
}

function splitTitleSegments(title) {
  return String(title || '')
    .split(/\s*[~～\-—–:：|｜/·・]\s*/)
    .map((item) => item.trim())
    .filter(Boolean)
}

function collectAliasStrings(value, collector) {
  if (value === undefined || value === null) return

  if (Array.isArray(value)) {
    value.forEach((item) => collectAliasStrings(item, collector))
    return
  }

  if (typeof value === 'object') {
    Object.values(value).forEach((item) => collectAliasStrings(item, collector))
    return
  }

  const text = String(value || '').trim()
  if (!text) return

  text
    .split(/[\n/｜|、,，]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .forEach((item) => collector.push(item))
}

function normalizeAliasList(value) {
  const collected = []
  collectAliasStrings(value, collected)

  const aliases = []
  const seen = new Set()
  collected.forEach((item) => {
    if (seen.has(item)) return
    seen.add(item)
    aliases.push(item)
  })

  return aliases
}

function hasDistinctAlias(aliases = [], anime = {}) {
  const baseTitles = [
    String(anime?.title || '').trim(),
    String(anime?.originalTitle || '').trim(),
  ]
  const baseNorms = new Set(
    baseTitles
      .map((title) => normalizeTitle(title))
      .filter(Boolean)
  )

  return aliases.some((alias) => {
    const normalized = normalizeTitle(alias)
    return Boolean(normalized && !baseNorms.has(normalized))
  })
}

async function resolveAnimeAliases(anime) {
  const aliases = normalizeAliasList(anime?.aliases)
  const bangumiId = String(anime?.bangumiId || '').trim()
  if (!/^\d+$/.test(bangumiId)) return aliases
  if (hasDistinctAlias(aliases, anime)) return aliases

  try {
    const detail = await getBangumiSubjectDetail(bangumiId)
    const mergedAliases = normalizeAliasList([
      ...aliases,
      ...normalizeAliasList(detail?.aliases),
    ])

    if (!hasDistinctAlias(mergedAliases, anime)) {
      return mergedAliases
    }

    if (String(anime?.id || '').trim()) {
      await prisma.animeSubject.update({
        where: { id: anime.id },
        data: {
          aliases: mergedAliases,
        },
      }).catch(() => null)
    }

    return mergedAliases
  } catch (_error) {
    return aliases
  }
}

async function buildAnimeTitles(anime) {
  const titles = []
  const seen = new Set()

  function add(value) {
    const text = String(value || '').trim()
    if (!text || seen.has(text)) return
    seen.add(text)
    titles.push(text)
  }

  add(anime.title)
  add(anime.originalTitle)

  const aliases = await resolveAnimeAliases(anime)
  aliases.forEach(add)

  return titles
}

function parseProviderList(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.list)) return payload.list
  if (Array.isArray(payload?.data?.list)) return payload.data.list
  if (Array.isArray(payload?.result?.list)) return payload.result.list

  if (typeof payload === 'string') {
    const text = payload.trim()
    if (text.startsWith('{') || text.startsWith('[')) {
      try {
        const parsed = JSON.parse(text)
        return parseProviderList(parsed)
      } catch (_error) { }
    }
  }

  return []
}

/**
 * Extract short title fragments from a long title by splitting on
 * decorative delimiters like ～, ~, —, etc. Resource sites often only
 * index the short form (e.g. "地狱模式" from "地狱模式 ～….～").
 */
function extractShortTitles(title) {
  const raw = String(title || '').trim()
  if (!raw) return []

  const results = []
  const seen = new Set()

  function add(text) {
    const trimmed = text.trim()
    if (trimmed && trimmed.length >= 2 && !seen.has(trimmed)) {
      seen.add(trimmed)
      results.push(trimmed)
    }
  }

  // Split on common decorative delimiters used in anime titles
  const segments = raw.split(/[～~—–\-]+/)
    .map((s) => s.trim())
    .filter(Boolean)

  // If the title has decorative wrappers, the first segment is usually
  // the short form (e.g. "地狱模式 ～long subtitle～" → "地狱模式")
  if (segments.length > 1) {
    segments.forEach(add)
  }

  // Also split on spaces and pick CJK-heavy segments
  const spaceSegments = raw.split(/\s+/).filter(Boolean)
  if (spaceSegments.length > 1) {
    for (const seg of spaceSegments) {
      const cjk = extractCjk(seg)
      if (cjk.length >= 2) {
        add(seg)
        add(cjk)
      }
    }
  }

  // Strip everything inside ～...～ or 〜...〜 and take outside
  const outsideTilde = raw.replace(/[～〜~].*?[～〜~]/g, '').trim()
  if (outsideTilde && outsideTilde !== raw) {
    add(outsideTilde)
    add(extractCjk(outsideTilde))
  }

  return results
}

function buildSearchKeywords(titles, { maxKeywords = 16 } = {}) {
  const keywords = []
  const seen = new Set()

  function add(value) {
    const text = String(value || '').trim()
    if (!text || text.length < 2 || seen.has(text)) return
    seen.add(text)
    keywords.push(text)
  }

  titles.forEach((title) => {
    const primaryTitle = extractPrimaryTitle(title)
    const primaryCjk = extractCjk(primaryTitle)
    const cleanedTitle = stripBracketContent(title)
    const seasonRemovedTitle = removeSeasonSuffix(title)
    const seasonRemovedCleaned = removeSeasonSuffix(cleanedTitle)
    const titleSegments = splitTitleSegments(cleanedTitle)
    const seasonRemovedSegments = splitTitleSegments(seasonRemovedCleaned)

    // Short titles extracted from decorative delimiters (highest priority
    // for resource site search since they often use abbreviated names)
    const shortTitles = extractShortTitles(title)
    shortTitles.forEach(add)

    add(primaryTitle)
    add(primaryCjk)
    if (primaryCjk.length >= 4) add(primaryCjk.slice(0, 4))
    if (primaryCjk.length >= 8) add(primaryCjk.slice(0, 6))
    if (primaryCjk.length >= 12) add(primaryCjk.slice(0, 8))

    add(cleanedTitle)
    add(seasonRemovedCleaned)
    add(title)
    add(seasonRemovedTitle)
    add(extractCjk(title))
    add(extractCjk(seasonRemovedTitle))

    titleSegments.forEach(add)
    seasonRemovedSegments.forEach(add)

    const compactSegments = [...titleSegments, ...seasonRemovedSegments]
    compactSegments.forEach((segment) => {
      const cjk = extractCjk(segment)
      add(cjk)
      if (cjk.length >= 4) add(cjk.slice(0, 4))
      if (cjk.length >= 6) add(cjk.slice(0, 6))
    })
  })

  return keywords.slice(0, maxKeywords)
}

function scoreMatchSingle(title, providerName) {
  const titleNorm = normalizeTitle(title)
  const providerNorm = normalizeTitle(providerName)
  const titleCjk = extractCjk(title)
  const providerCjk = extractCjk(providerName)
  const titleBase = normalizeTitle(removeSeasonSuffix(title))
  const providerBase = normalizeTitle(removeSeasonSuffix(providerName))

  // Exact normalized match
  if (titleNorm && providerNorm && titleNorm === providerNorm) return 100

  // Season-stripped exact match
  if (titleBase && providerBase && titleBase === providerBase) return 88

  // Full normalized substring containment
  if (titleNorm && providerNorm) {
    if (titleNorm.includes(providerNorm) || providerNorm.includes(titleNorm)) {
      const shorter = Math.min(titleNorm.length, providerNorm.length)
      const longer = Math.max(titleNorm.length, providerNorm.length)
      // Guard against very short substrings matching everything
      if (shorter >= 3 && shorter / longer >= 0.3) return 84
      if (shorter >= 2) return 76
    }
  }

  // Season-stripped substring containment
  if (titleBase && providerBase && titleBase.length >= 3 && providerBase.length >= 3) {
    if (titleBase.includes(providerBase) || providerBase.includes(titleBase)) {
      return 78
    }
  }

  // CJK character exact containment
  if (titleCjk && providerCjk && titleCjk.length >= 2 && providerCjk.length >= 2) {
    if (providerCjk.includes(titleCjk) || titleCjk.includes(providerCjk)) {
      return 72
    }
  }

  // CJK character overlap ratio scoring
  if (titleCjk.length >= 2 && providerCjk.length >= 2) {
    const ratio = cjkOverlapRatio(titleCjk, providerCjk)
    if (ratio >= 0.8) return 68
    if (ratio >= 0.6) return 60
    if (ratio >= 0.4 && Math.min(titleCjk.length, providerCjk.length) >= 3) return 52
  }

  return 0
}

function scoreMatch(titles, providerItem) {
  const providerName = String(providerItem?.vod_name || '')
  // Also check vod_sub (subtitle) since some resource sites store
  // the original Japanese title or an alternative Chinese title there
  const providerSub = String(providerItem?.vod_sub || '')
  let best = 0

  const namesToCompare = [providerName]
  if (providerSub && providerSub !== providerName) {
    namesToCompare.push(providerSub)
  }

  for (const title of titles) {
    for (const pName of namesToCompare) {
      const score = scoreMatchSingle(title, pName)
      if (score > best) best = score
      if (best >= 100) break
    }
    if (best >= 100) break
  }

  // Anime category bonus
  if (best > 0 && /动漫|番剧|动画|日韩/i.test(String(providerItem?.type_name || ''))) {
    best += 8
  }

  return Math.min(100, best)
}

async function searchApi(api, keyword, { maxPages = 1 } = {}) {
  const safeMaxPages = Math.max(1, Math.min(5, Number(maxPages) || 1))
  const merged = []
  const seen = new Set()
  let requestCount = 0
  let errorCount = 0
  let lastError = ''

  for (let page = 1; page <= safeMaxPages; page += 1) {
    requestCount += 1

    try {
      await enforceRateLimit(api.id)
      const response = await axios.get(api.baseUrl, {
        params: {
          ac: 'detail',
          wd: keyword,
          pg: page,
        },
        timeout: api.timeoutMs || 12000,
        headers: {
          'User-Agent': 'elysAnime/1.0',
          ...(api.headersJson && typeof api.headersJson === 'object' ? api.headersJson : {}),
        },
      })

      const pageItems = parseProviderList(response.data)
      if (!pageItems.length) {
        const text = typeof response.data === 'string' ? response.data.trim() : ''
        if (text) lastError = text.slice(0, 80)
        break
      }

      let appended = 0
      for (const item of pageItems) {
        const vodId = String(item?.vod_id || '').trim()
        const title = String(item?.vod_name || '').trim()
        const dedupeKey = vodId || `title:${normalizeTitle(title)}`
        if (!dedupeKey || seen.has(dedupeKey)) continue
        seen.add(dedupeKey)
        merged.push(item)
        appended += 1
      }

      if (appended <= 0) break
      if (pageItems.length < 20) break
    } catch (error) {
      errorCount += 1
      lastError = String(error?.message || '检索失败').trim()
      break
    }
  }

  return {
    items: merged,
    requestCount,
    errorCount,
    lastError,
  }
}

async function fetchDetailByVodId(api, vodId) {
  try {
    const response = await axios.get(api.baseUrl, {
      params: {
        ac: 'detail',
        ids: vodId,
      },
      timeout: api.timeoutMs || 12000,
      headers: {
        'User-Agent': 'elysAnime/1.0',
        ...(api.headersJson && typeof api.headersJson === 'object' ? api.headersJson : {}),
      },
    })

    const list = parseProviderList(response.data)
    return list[0] || null
  } catch (_error) {
    return null
  }
}

async function selectBestMatch(anime, apis) {
  const titles = await buildAnimeTitles(anime)
  const keywords = buildSearchKeywords(titles, { maxKeywords: 20 })

  // Track searched keywords per API for dedup in deep search
  const searchedPerApi = new Map()

  // Per-API results collected in parallel
  const perApiResults = await Promise.all(
    apis.map(async (api) => {
      let apiBest = null
      const searched = new Set()
      searchedPerApi.set(api.id, searched)

      for (const keyword of keywords) {
        searched.add(keyword)
        const { items } = await searchApi(api, keyword, { maxPages: 2 })
        if (!items.length) continue

        for (const item of items) {
          const score = scoreMatch(titles, item)
          if (!apiBest || score > apiBest.score) {
            apiBest = { score, api, item }
          }
        }

        // Stop trying more keywords for this API once we have a strong match
        if (apiBest && apiBest.score >= 90) break
      }

      return apiBest
    })
  )

  // Pick overall best from all APIs
  let best = null
  for (const result of perApiResults) {
    if (result && (!best || result.score > best.score)) {
      best = result
    }
  }

  // Deep search fallback: if first pass found nothing or score is too low,
  // try again with more pages and fewer keywords (skipping already-searched ones)
  if (!best || best.score < REVIEW_SCORE) {
    const deepKeywords = keywords.slice(0, 8)

    const deepResults = await Promise.all(
      apis.map(async (api) => {
        let apiBest = null
        const alreadySearched = searchedPerApi.get(api.id) || new Set()
        const unsearchedKeywords = deepKeywords.filter(k => !alreadySearched.has(k))

        // If all keywords were already searched in first pass, skip this API
        if (!unsearchedKeywords.length) return null

        for (const keyword of unsearchedKeywords) {
          const { items } = await searchApi(api, keyword, { maxPages: 3 })
          if (!items.length) continue

          for (const item of items) {
            const score = scoreMatch(titles, item)
            if (!apiBest || score > apiBest.score) {
              apiBest = { score, api, item }
            }
          }

          if (apiBest && apiBest.score >= 90) break
        }

        return apiBest
      })
    )

    for (const result of deepResults) {
      if (result && (!best || result.score > best.score)) {
        best = result
      }
    }
  }

  return best
}

function buildManualKeywordList(rawKeyword, fallbackKeywords = []) {
  const keywords = []
  const seen = new Set()

  function add(value) {
    const text = String(value || '').trim()
    if (!text || text.length < 2 || seen.has(text)) return
    seen.add(text)
    keywords.push(text)
  }

  String(rawKeyword || '')
    .split(/[\n/｜|、,，]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .forEach(add)

  fallbackKeywords.forEach(add)

  return keywords.slice(0, 16)
}

function normalizeSourcesForBinding(rawSources = []) {
  const normalized = []
  const seenEpisodeSignatures = new Set()

  for (let sourceIndex = 0; sourceIndex < rawSources.length; sourceIndex += 1) {
    const source = rawSources[sourceIndex] || {}
    const sourceName = String(source.name || `线路${sourceIndex + 1}`).trim() || `线路${sourceIndex + 1}`
    const rawEpisodes = Array.isArray(source.episodes) ? source.episodes : []

    const episodes = rawEpisodes
      .map((episode, episodeIndex) => ({
        episodeIndex,
        title: String(episode?.title || `第${episodeIndex + 1}集`).trim(),
        playUrl: String(episode?.playUrl || '').trim(),
      }))
      .filter((episode) => Boolean(episode.playUrl))

    if (!episodes.length) continue

    const signature = episodes.map((episode) => episode.playUrl).join('||')
    if (!signature || seenEpisodeSignatures.has(signature)) continue
    seenEpisodeSignatures.add(signature)

    normalized.push({
      name: sourceName,
      episodes,
    })
  }

  return normalized
}

function selectPrimarySourceForBinding(sources = []) {
  if (!Array.isArray(sources) || !sources.length) return null

  let primary = sources[0]
  for (let index = 1; index < sources.length; index += 1) {
    const current = sources[index]
    const currentEpisodes = Array.isArray(current?.episodes) ? current.episodes.length : 0
    const primaryEpisodes = Array.isArray(primary?.episodes) ? primary.episodes.length : 0
    if (currentEpisodes > primaryEpisodes) {
      primary = current
    }
  }

  return primary
}

async function bindProviderMatch(anime, api, matchItem, score) {
  const vodId = String(matchItem?.vod_id || '').trim()
  if (!vodId) {
    throw createHttpError(500, '匹配结果缺少 vodId')
  }

  const detailItem = (matchItem?.vod_play_url ? matchItem : null) || await fetchDetailByVodId(api, vodId)
  if (!detailItem) {
    throw createHttpError(502, '资源站详情拉取失败')
  }

  const rawSources = parsePlaySources(detailItem.vod_play_from, detailItem.vod_play_url)
  const sources = normalizeSourcesForBinding(rawSources)
  const primarySource = selectPrimarySourceForBinding(sources)
  if (!primarySource) {
    throw createHttpError(400, '匹配到条目但无可播放线路')
  }

  return prisma.$transaction(async (tx) => {
    const providerMatch = await tx.providerMatch.upsert({
      where: {
        animeId_apiId: {
          animeId: anime.id,
          apiId: api.id,
        },
      },
      update: {
        score,
        vodId,
        title: String(detailItem.vod_name || anime.title || '').trim(),
        remarks: String(detailItem.vod_remarks || '').trim(),
        sourceCount: 1,
        matchedAt: new Date(),
      },
      create: {
        animeId: anime.id,
        apiId: api.id,
        score,
        vodId,
        title: String(detailItem.vod_name || anime.title || '').trim(),
        remarks: String(detailItem.vod_remarks || '').trim(),
        sourceCount: 1,
      },
    })

    // Replace only sources from the same API; keep sources from other APIs.
    await tx.playSource.deleteMany({
      where: {
        animeId: anime.id,
        apiId: api.id,
      },
    })

    const maxSourceIndexResult = await tx.playSource.aggregate({
      where: { animeId: anime.id },
      _max: { sourceIndex: true },
    })
    const maxSourceIndex = Number(maxSourceIndexResult?._max?.sourceIndex)
    const nextSourceIndexBase = Number.isFinite(maxSourceIndex) && maxSourceIndex >= 0
      ? maxSourceIndex + 1
      : 0

    await tx.playSource.create({
      data: {
        animeId: anime.id,
        providerMatchId: providerMatch.id,
        apiId: api.id,
        name: primarySource.name || '线路1',
        sourceIndex: nextSourceIndexBase,
        providerName: api.name,
        providerVodId: vodId,
        episodes: {
          create: primarySource.episodes.map((episode, episodeIndex) => ({
            episodeIndex,
            title: String(episode.title || `第${episodeIndex + 1}集`).trim(),
            playUrl: String(episode.playUrl || '').trim(),
          })),
        },
      },
    })

    await tx.animeSubject.update({
      where: { id: anime.id },
      data: {
        hasResource: true,
        resourceStatus: 'READY',
        lastMatchAt: new Date(),
      },
    })

    return providerMatch
  })
}

async function createPendingCandidate(anime, api, matchItem, score) {
  const vodId = String(matchItem?.vod_id || '').trim()

  await prisma.resourceCandidate.create({
    data: {
      animeId: anime.id,
      apiId: api.id,
      score,
      vodId,
      title: String(matchItem?.vod_name || '').trim(),
      remarks: String(matchItem?.vod_remarks || '').trim(),
      sourceCount: 0,
      decision: 'PENDING_REVIEW',
    },
  })

  await prisma.animeSubject.update({
    where: { id: anime.id },
    data: {
      resourceStatus: 'NEEDS_REVIEW',
      lastMatchAt: new Date(),
    },
  })
}

async function markNoMatch(anime) {
  const hasResource = anime.hasResource === true

  await prisma.animeSubject.update({
    where: { id: anime.id },
    data: {
      hasResource,
      resourceStatus: hasResource ? 'PARTIAL' : 'NONE',
      lastMatchAt: new Date(),
    },
  })
}

async function processMatchForAnime(anime, apis) {
  const best = await selectBestMatch(anime, apis)

  if (!best || best.score < REVIEW_SCORE) {
    const hasScoredBest = Boolean(best && Number(best.score) > 0)
    await markNoMatch(anime)
    return {
      status: 'NO_MATCH',
      bestScore: hasScoredBest ? best.score : 0,
      bestApiId: hasScoredBest ? best.api.id : null,
      errorMessage: hasScoredBest ? '匹配分低于最低阈值' : '未搜索到可用资源',
    }
  }

  await prisma.resourceCandidate.deleteMany({
    where: {
      animeId: anime.id,
      apiId: best.api.id,
      decision: 'PENDING_REVIEW',
    },
  })

  if (best.score >= AUTO_BIND_SCORE) {
    const providerMatch = await bindProviderMatch(anime, best.api, best.item, best.score)

    await prisma.resourceCandidate.create({
      data: {
        animeId: anime.id,
        apiId: best.api.id,
        providerMatchId: providerMatch.id,
        score: best.score,
        vodId: String(best.item?.vod_id || '').trim(),
        title: String(best.item?.vod_name || '').trim(),
        remarks: String(best.item?.vod_remarks || '').trim(),
        sourceCount: providerMatch.sourceCount,
        decision: 'AUTO_BOUND',
      },
    })

    return {
      status: 'SUCCESS',
      bestScore: best.score,
      bestApiId: best.api.id,
      errorMessage: '',
    }
  }

  await createPendingCandidate(anime, best.api, best.item, best.score)

  return {
    status: 'NEEDS_REVIEW',
    bestScore: best.score,
    bestApiId: best.api.id,
    errorMessage: '匹配分处于人工审核区间',
  }
}

async function processSingleJob(jobId) {
  const job = await prisma.resourceMatchJob.findUnique({
    where: { id: jobId },
    include: {
      items: {
        include: {
          anime: true,
        },
      },
    },
  })

  if (!job) return

  const apiIds = Array.isArray(job.apiIdsJson) ? job.apiIdsJson : []
  const apis = await getEnabledResourceApis(apiIds)

  if (!apis.length) {
    await prisma.resourceMatchJob.update({
      where: { id: job.id },
      data: {
        status: 'FAILED',
        startedAt: new Date(),
        finishedAt: new Date(),
        failedItems: job.items.length,
      },
    })
    return
  }

  await prisma.resourceMatchJob.update({
    where: { id: job.id },
    data: {
      status: 'RUNNING',
      startedAt: new Date(),
      successItems: 0,
      failedItems: 0,
    },
  })

  let successItems = 0
  let failedItems = 0

  for (const item of job.items) {
    try {
      await prisma.resourceMatchJobItem.update({
        where: { id: item.id },
        data: { status: 'RUNNING' },
      })

      const result = await processMatchForAnime(item.anime, apis)
      const status = String(result.status || '').toUpperCase()
      const isSuccess = status === 'SUCCESS' || status === 'NEEDS_REVIEW'

      if (isSuccess) {
        successItems += 1
      } else {
        failedItems += 1
      }

      await prisma.resourceMatchJobItem.update({
        where: { id: item.id },
        data: {
          status: result.status,
          bestScore: result.bestScore,
          bestApiId: result.bestApiId,
          errorMessage: result.errorMessage || null,
          processedAt: new Date(),
        },
      })
    } catch (error) {
      failedItems += 1
      await prisma.resourceMatchJobItem.update({
        where: { id: item.id },
        data: {
          status: 'FAILED',
          errorMessage: error.message || '匹配失败',
          processedAt: new Date(),
        },
      })
    }
  }

  const totalItems = job.items.length
  const status = successItems === totalItems
    ? 'DONE'
    : successItems === 0
      ? 'FAILED'
      : 'PARTIAL'

  await prisma.resourceMatchJob.update({
    where: { id: job.id },
    data: {
      status,
      successItems,
      failedItems,
      finishedAt: new Date(),
    },
  })
}

async function runQueue() {
  if (!hasDatabaseConfigured()) return
  if (queueState.processing) return
  queueState.processing = true

  try {
    try {
      await prisma.$queryRaw`SELECT 1`
    } catch (_error) {
      // Database is not reachable yet. Skip silently and wait next schedule.
      return
    }

    while (true) {
      const nextJob = await prisma.resourceMatchJob.findFirst({
        where: { status: 'PENDING' },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      })

      if (!nextJob) break
      try {
        await withTimeout(
          processSingleJob(nextJob.id),
          JOB_TIMEOUT_MS,
          `Resource match job ${nextJob.id} timed out after 30 minutes`
        )
      } catch (error) {
        console.error('[ResourceMatch] job timeout/error:', nextJob.id, error.message)
        await prisma.resourceMatchJob.update({
          where: { id: nextJob.id },
          data: { status: 'FAILED', finishedAt: new Date() },
        }).catch(() => {})
      }
    }
  } finally {
    queueState.processing = false
  }
}

function scheduleQueue() {
  if (!hasDatabaseConfigured()) return
  setImmediate(() => {
    runQueue().catch((error) => {
      console.error('[ResourceMatch] queue error:', error.message)
    })
  })
}

async function createResourceMatchJob({ mode = 'batch', animeIds = [], apiIds = [], triggeredById = null }) {
  const cleanAnimeIds = [...new Set((Array.isArray(animeIds) ? animeIds : [])
    .map((id) => String(id || '').trim())
    .filter(Boolean))]

  if (!cleanAnimeIds.length) {
    throw createHttpError(400, 'animeIds 不能为空')
  }

  const existingAnimes = await prisma.animeSubject.findMany({
    where: { id: { in: cleanAnimeIds } },
    select: { id: true },
  })

  const validAnimeIds = existingAnimes.map((item) => item.id)
  if (!validAnimeIds.length) {
    throw createHttpError(400, '未找到可匹配内容')
  }

  const selectedApis = await getEnabledResourceApis(Array.isArray(apiIds) && apiIds.length ? apiIds : null)
  if (!selectedApis.length) {
    throw createHttpError(400, '没有可用的已启用资源API')
  }

  const job = await prisma.resourceMatchJob.create({
    data: {
      triggeredById,
      mode: String(mode || 'batch').toUpperCase() === 'SINGLE' ? 'SINGLE' : 'BATCH',
      status: 'PENDING',
      apiIdsJson: selectedApis.map((item) => item.id),
      totalItems: validAnimeIds.length,
      items: {
        create: validAnimeIds.map((animeId) => ({
          animeId,
          status: 'PENDING',
        })),
      },
    },
    include: {
      items: true,
    },
  })

  await writeAuditLog({
    userId: triggeredById,
    action: 'resource.match.job.create',
    resource: 'resource_match_job',
    resourceId: job.id,
    detail: {
      mode: job.mode,
      animeCount: validAnimeIds.length,
      apiIds: selectedApis.map((item) => item.id),
    },
  })

  scheduleQueue()

  return job
}

async function listResourceMatchJobs({ page = 1, pageSize = 20 }) {
  const safePage = Math.max(1, Number(page) || 1)
  const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20))
  const skip = (safePage - 1) * safeSize

  const [total, items] = await Promise.all([
    prisma.resourceMatchJob.count(),
    prisma.resourceMatchJob.findMany({
      skip,
      take: safeSize,
      orderBy: { createdAt: 'desc' },
      include: {
        _count: {
          select: {
            items: true,
          },
        },
      },
    }),
  ])

  return {
    page: safePage,
    pageSize: safeSize,
    total,
    pageCount: Math.max(1, Math.ceil(total / safeSize)),
    items: items.map(withComputedJobFields),
  }
}

async function getResourceMatchJobDetail(jobId) {
  const job = await prisma.resourceMatchJob.findUnique({
    where: { id: jobId },
    include: {
      items: {
        include: {
          anime: {
            select: {
              id: true,
              bangumiId: true,
              title: true,
              cover: true,
            },
          },
        },
        orderBy: { createdAt: 'asc' },
      },
    },
  })

  if (!job) throw createHttpError(404, '任务不存在')

  const apiIds = Array.isArray(job.apiIdsJson)
    ? job.apiIdsJson.map((id) => String(id || '').trim()).filter(Boolean)
    : []

  let selectedApis = []
  if (apiIds.length) {
    const apiRows = await prisma.resourceApi.findMany({
      where: { id: { in: apiIds } },
      select: {
        id: true,
        name: true,
        enabled: true,
      },
    })

    const apiMap = new Map(apiRows.map((item) => [item.id, item]))
    selectedApis = apiIds.map((id) => {
      const matched = apiMap.get(id)
      if (matched) return matched
      return {
        id,
        name: `已删除 API（${id}）`,
        enabled: false,
      }
    })
  }

  return {
    ...withComputedJobFields(job),
    selectedApis,
  }
}

async function retryResourceMatchJob(jobId, actorId = null) {
  const job = await prisma.resourceMatchJob.findUnique({
    where: { id: jobId },
    include: { items: true },
  })

  if (!job) throw createHttpError(404, '任务不存在')

  const retryAnimeIds = job.items
    .filter((item) => ['FAILED', 'NO_MATCH'].includes(item.status))
    .map((item) => item.animeId)

  if (!retryAnimeIds.length) {
    throw createHttpError(400, '当前任务没有可重试的失败项')
  }

  return createResourceMatchJob({
    mode: 'batch',
    animeIds: retryAnimeIds,
    apiIds: Array.isArray(job.apiIdsJson) ? job.apiIdsJson : [],
    triggeredById: actorId,
  })
}

async function manualSearchResourceCandidates({
  animeId = '',
  apiIds = [],
  keyword = '',
  limit = 80,
} = {}) {
  const cleanAnimeId = String(animeId || '').trim()
  if (!cleanAnimeId) throw createHttpError(400, 'animeId 不能为空')

  const anime = await prisma.animeSubject.findUnique({
    where: { id: cleanAnimeId },
    select: {
      id: true,
      bangumiId: true,
      title: true,
      originalTitle: true,
      aliases: true,
      resourceStatus: true,
      hasResource: true,
    },
  })
  if (!anime) throw createHttpError(404, '内容不存在')

  const selectedApis = await getEnabledResourceApis(Array.isArray(apiIds) && apiIds.length ? apiIds : null)
  if (!selectedApis.length) throw createHttpError(400, '没有可用的已启用资源API')

  const titles = await buildAnimeTitles(anime)
  // Manual search uses a higher keyword limit for broader coverage
  const fallbackKeywords = buildSearchKeywords(titles, { maxKeywords: 24 })
  const keywords = buildManualKeywordList(keyword, fallbackKeywords)
  if (!keywords.length) throw createHttpError(400, '缺少可用检索关键词')

  const apiRankMap = new Map(selectedApis.map((api, index) => [api.id, index]))
  const mergedCandidates = new Map()
  const apiDiagnostics = new Map(
    selectedApis.map((api) => [api.id, {
      apiId: api.id,
      apiName: api.name,
      requestCount: 0,
      errorCount: 0,
      rawHitCount: 0,
      lastError: '',
    }])
  )
  const manualDeepSearchPageLimit = 5
  const deepSearchKeywordLimit = 10

  // Search one API with all keywords (sequential within API, skips once high score found)
  async function collectForOneApi(api, maxPages, keywordList) {
    let bestApiScore = 0

    for (const currentKeyword of keywordList) {
      const searchResult = await searchApi(api, currentKeyword, { maxPages })
      const list = Array.isArray(searchResult?.items) ? searchResult.items : []
      const diagnostics = apiDiagnostics.get(api.id)

      if (diagnostics) {
        diagnostics.requestCount += Number(searchResult?.requestCount) || 0
        diagnostics.errorCount += Number(searchResult?.errorCount) || 0
        diagnostics.rawHitCount += list.length
        if (searchResult?.lastError) diagnostics.lastError = searchResult.lastError
      }

      for (const providerItem of list) {
        const vodId = String(providerItem?.vod_id || '').trim()
        if (!vodId) continue

        const score = scoreMatch(titles, providerItem)
        if (score > bestApiScore) bestApiScore = score

        const candidate = {
          apiId: api.id,
          apiName: api.name,
          keyword: currentKeyword,
          vodId,
          score,
          title: String(providerItem?.vod_name || '').trim(),
          remarks: String(providerItem?.vod_remarks || '').trim(),
          typeName: String(providerItem?.type_name || '').trim(),
          cover: String(
            providerItem?.vod_pic
            || providerItem?.vod_pic_thumb
            || providerItem?.vod_pic_url
            || ''
          ).trim(),
        }

        const key = `${api.id}:${vodId}`
        const existing = mergedCandidates.get(key)
        if (!existing || candidate.score > existing.score) {
          mergedCandidates.set(key, candidate)
        }
      }

      // Stop trying more keywords for this API once we have a strong match
      if (bestApiScore >= 90) break
    }
  }

  // Run all APIs in parallel for massive speed improvement
  async function collectCandidatesWith(maxPages, keywordList) {
    await Promise.all(
      selectedApis.map((api) => collectForOneApi(api, maxPages, keywordList))
    )
  }

  // First pass: search 2 pages per keyword (was 1) for broader initial coverage
  await collectCandidatesWith(2, keywords)

  // Determine best match score so far
  let bestScoreSoFar = 0
  for (const candidate of mergedCandidates.values()) {
    if (candidate.score > bestScoreSoFar) bestScoreSoFar = candidate.score
  }

  // Deep search triggers if: no results OR best score is low (< 50)
  // This catches the case where unrelated results prevent the old
  // zero-result-only trigger from firing
  let deepSearchTriggered = false
  if (!mergedCandidates.size || bestScoreSoFar < 50) {
    deepSearchTriggered = true
    await collectCandidatesWith(
      manualDeepSearchPageLimit,
      keywords.slice(0, deepSearchKeywordLimit)
    )
  }

  const safeLimit = Math.max(10, Math.min(200, Number(limit) || 80))
  const items = [...mergedCandidates.values()]
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      const aRank = apiRankMap.get(a.apiId) ?? 999
      const bRank = apiRankMap.get(b.apiId) ?? 999
      if (aRank !== bRank) return aRank - bRank
      return String(a.title || '').localeCompare(String(b.title || ''), 'zh-CN')
    })
    .slice(0, safeLimit)

  return {
    anime: {
      ...anime,
      aliases: normalizeAliasList(anime.aliases),
    },
    keywords,
    totalFound: mergedCandidates.size,
    items,
    apiDiagnostics: selectedApis.map((api) => apiDiagnostics.get(api.id)).filter(Boolean),
    deepSearchTriggered,
  }
}

async function manualBindResourceCandidate({
  animeId = '',
  apiId = '',
  vodId = '',
  score,
  actorId = null,
} = {}) {
  const cleanAnimeId = String(animeId || '').trim()
  const cleanApiId = String(apiId || '').trim()
  const cleanVodId = String(vodId || '').trim()

  if (!cleanAnimeId) throw createHttpError(400, 'animeId 不能为空')
  if (!cleanApiId) throw createHttpError(400, 'apiId 不能为空')
  if (!cleanVodId) throw createHttpError(400, 'vodId 不能为空')

  const [anime, api] = await Promise.all([
    prisma.animeSubject.findUnique({
      where: { id: cleanAnimeId },
      select: {
        id: true,
        bangumiId: true,
        title: true,
        originalTitle: true,
        aliases: true,
      },
    }),
    prisma.resourceApi.findUnique({
      where: { id: cleanApiId },
      select: {
        id: true,
        name: true,
        baseUrl: true,
        headersJson: true,
        timeoutMs: true,
      },
    }),
  ])

  if (!anime) throw createHttpError(404, '内容不存在')
  if (!api) throw createHttpError(404, '资源API不存在')

  const detailItem = await fetchDetailByVodId(api, cleanVodId)
  if (!detailItem) throw createHttpError(502, '资源站详情拉取失败')

  const titles = await buildAnimeTitles(anime)
  const inferredScore = scoreMatch(titles, detailItem)
  const parsedScore = Number(score)
  const finalScore = Number.isFinite(parsedScore)
    ? Math.max(0, Math.min(100, Math.round(parsedScore)))
    : inferredScore

  const providerMatch = await bindProviderMatch(anime, api, detailItem, finalScore)
  const clearedPendingResult = await prisma.resourceCandidate.deleteMany({
    where: {
      animeId: anime.id,
      decision: 'PENDING_REVIEW',
    },
  })

  await writeAuditLog({
    userId: actorId,
    action: 'resource.match.manual.bind',
    resource: 'provider_match',
    resourceId: providerMatch.id,
    detail: {
      animeId: anime.id,
      apiId: api.id,
      vodId: cleanVodId,
      score: finalScore,
      clearedPendingCandidates: clearedPendingResult.count,
    },
  })

  return {
    animeId: anime.id,
    apiId: api.id,
    apiName: api.name,
    providerMatchId: providerMatch.id,
    vodId: cleanVodId,
    title: providerMatch.title,
    score: providerMatch.score,
    sourceCount: providerMatch.sourceCount,
    clearedPendingCandidates: clearedPendingResult.count,
  }
}

async function listReviewQueue({ page = 1, pageSize = 20 }) {
  const safePage = Math.max(1, Number(page) || 1)
  const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20))
  const skip = (safePage - 1) * safeSize

  const where = {
    decision: 'PENDING_REVIEW',
  }

  const [total, items] = await Promise.all([
    prisma.resourceCandidate.count({ where }),
    prisma.resourceCandidate.findMany({
      where,
      skip,
      take: safeSize,
      orderBy: { createdAt: 'desc' },
      include: {
        anime: {
          select: {
            id: true,
            bangumiId: true,
            title: true,
            originalTitle: true,
            cover: true,
            hasResource: true,
            resourceStatus: true,
          },
        },
        api: {
          select: {
            id: true,
            name: true,
            baseUrl: true,
          },
        },
      },
    }),
  ])

  return {
    page: safePage,
    pageSize: safeSize,
    total,
    pageCount: Math.max(1, Math.ceil(total / safeSize)),
    items,
  }
}

async function refreshAnimeResourceStatus(animeId) {
  const anime = await prisma.animeSubject.findUnique({ where: { id: animeId } })
  if (!anime) return

  if (anime.hasResource) {
    await prisma.animeSubject.update({
      where: { id: animeId },
      data: { resourceStatus: 'READY', lastMatchAt: new Date() },
    })
    return
  }

  const pending = await prisma.resourceCandidate.count({
    where: {
      animeId,
      decision: 'PENDING_REVIEW',
    },
  })

  await prisma.animeSubject.update({
    where: { id: animeId },
    data: {
      resourceStatus: pending > 0 ? 'NEEDS_REVIEW' : 'NONE',
      lastMatchAt: new Date(),
    },
  })
}

async function confirmReviewCandidate(candidateId, actorId = null) {
  const candidate = await prisma.resourceCandidate.findUnique({
    where: { id: candidateId },
    include: {
      anime: true,
      api: true,
    },
  })

  if (!candidate) throw createHttpError(404, '候选项不存在')
  if (candidate.decision !== 'PENDING_REVIEW') {
    throw createHttpError(400, '候选项状态不可确认')
  }

  const detailItem = await fetchDetailByVodId(candidate.api, candidate.vodId)
  if (!detailItem) throw createHttpError(502, '无法拉取候选资源详情')

  const providerMatch = await bindProviderMatch(candidate.anime, candidate.api, detailItem, candidate.score)

  const updated = await prisma.resourceCandidate.update({
    where: { id: candidate.id },
    data: {
      decision: 'AUTO_BOUND',
      providerMatchId: providerMatch.id,
      sourceCount: providerMatch.sourceCount,
    },
  })

  await writeAuditLog({
    userId: actorId,
    action: 'resource.match.review.confirm',
    resource: 'resource_candidate',
    resourceId: candidate.id,
    detail: {
      animeId: candidate.animeId,
      apiId: candidate.apiId,
      score: candidate.score,
    },
  })

  return updated
}

async function rejectReviewCandidate(candidateId, actorId = null) {
  const candidate = await prisma.resourceCandidate.findUnique({
    where: { id: candidateId },
  })

  if (!candidate) throw createHttpError(404, '候选项不存在')
  if (candidate.decision !== 'PENDING_REVIEW') {
    throw createHttpError(400, '候选项状态不可驳回')
  }

  const updated = await prisma.resourceCandidate.update({
    where: { id: candidate.id },
    data: {
      decision: 'REJECTED',
    },
  })

  await refreshAnimeResourceStatus(candidate.animeId)

  await writeAuditLog({
    userId: actorId,
    action: 'resource.match.review.reject',
    resource: 'resource_candidate',
    resourceId: candidate.id,
    detail: {
      animeId: candidate.animeId,
      apiId: candidate.apiId,
      score: candidate.score,
    },
  })

  return updated
}

module.exports = {
  createResourceMatchJob,
  listResourceMatchJobs,
  getResourceMatchJobDetail,
  retryResourceMatchJob,
  manualSearchResourceCandidates,
  manualBindResourceCandidate,
  listReviewQueue,
  confirmReviewCandidate,
  rejectReviewCandidate,
  scheduleQueue,
}
