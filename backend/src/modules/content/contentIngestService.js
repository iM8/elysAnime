const { prisma } = require('../../db/prisma')
const {
  getBangumiCatalog,
  searchBangumiSubjects,
  getBangumiSubjectDetail,
} = require('../../bangumiService')
const { createHttpError } = require('../shared/errors')
const { writeAuditLog } = require('../audit/auditService')

const KEYWORD_LIMIT_DEFAULT = 20
const KEYWORD_LIMIT_MAX = 100
const IDS_LIMIT_MAX = 500
const CATALOG_LIMIT_MAX = 500
const REGION_LIMIT_DEFAULT = 50
const REGION_LIMIT_MAX = 500
const REGION_MAX_PAGES = 60
const SEASON_MONTHS = new Set([1, 4, 7, 10])
const PRIORITY_POOL_MULTIPLIER = 2
const PRIORITY_POOL_FLOOR = 40
const PRIORITY_POOL_MAX = 240
const PRIORITY_RANK_MAX = 10000
const IDS_DETAIL_PRIORITIZE_MAX = 80
const INGEST_PRIORITY_STRATEGY = 'CURRENT_SEASON_HOT_THEN_RECENT_HOT'

const JOB_MODES = new Set(['IDS', 'KEYWORD', 'CATALOG', 'REGION', 'YEAR', 'RECENT'])
const JOB_STATUSES = new Set(['PENDING', 'RUNNING', 'DONE', 'FAILED', 'PARTIAL'])
const ITEM_STATUSES = new Set(['PENDING', 'RUNNING', 'SUCCESS', 'FAILED'])
const DELETABLE_JOB_STATUSES = new Set(['DONE', 'FAILED', 'PARTIAL'])
const BATCH_DELETE_LIMIT = 100
const MAX_ITEM_RETRIES = 3

function isTransientError(error) {
  const message = String(error?.message || '').toLowerCase()
  const code = String(error?.code || '').toUpperCase()
  const status = Number(error?.response?.status || error?.status || 0)
  if (status === 429 || status === 502 || status === 503 || status === 504) return true
  if (code === 'ECONNRESET' || code === 'ETIMEDOUT' || code === 'ECONNABORTED') return true
  if (message.includes('timeout') || message.includes('econnreset') || message.includes('socket hang up')) return true
  return false
}
const REGION_MAP = new Map([
  ['日本', '日本'],
  ['JP', '日本'],
  ['JAPAN', '日本'],
  ['日漫', '日本'],
  ['中国', '中国'],
  ['CN', '中国'],
  ['CHINA', '中国'],
  ['国漫', '中国'],
  ['国产', '中国'],
  ['欧美', '欧美'],
  ['WEST', '欧美'],
  ['WESTERN', '欧美'],
  ['EUROPE', '欧美'],
  ['EU', '欧美'],
  ['USA', '欧美'],
  ['US', '欧美'],
  ['AMERICAN', '欧美'],
])
const JAPAN_REGION_KEYWORDS = ['日本', '日漫', 'japan', 'japanese', 'nihon', 'nippon']
const CHINA_REGION_KEYWORDS = ['中国', '国漫', '国产', '国创', '大陆', '内地', '中华', 'china', 'chinese']
const WESTERN_REGION_KEYWORDS = [
  '欧美',
  '欧洲',
  '美国',
  '英国',
  '法国',
  '德国',
  '西班牙',
  '意大利',
  '美漫',
  'western',
  'europe',
  'european',
  'usa',
  'american',
  'british',
  'french',
  'german',
]
const TYPE_NOISE_REGEX = /^(\d{4}年(\d{1,2}月)?|[12]\d{3}[/-]\d{1,2}|连载|更新中|完结)$/i
const TAG_SPLIT_REGEX = /[|｜/／,，、]+/
const KANA_REGEX = /[\u3040-\u30ff\u31f0-\u31ff\uff66-\uff9f]/
const CJK_REGEX = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/
const LATIN_REGEX = /[a-z]/

const JOB_TIMEOUT_MS = 30 * 60 * 1000 // 30 minutes

function withTimeout(promise, ms, message = 'Operation timed out') {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

const queueState = {
  processing: false,
}

function hasDatabaseConfigured() {
  return Boolean(String(process.env.DATABASE_URL || '').trim())
}

function toDateOrNull(value) {
  const text = String(value || '').trim()
  if (!text) return null

  const timestamp = Date.parse(text)
  if (!Number.isFinite(timestamp)) return null
  return new Date(timestamp)
}

function parseBangumiId(value) {
  const text = String(value || '').trim().replace(/^bgm-/i, '')
  return text
}

function normalizeText(value) {
  return String(value || '').trim()
}

function normalizeAliases(value) {
  const source = Array.isArray(value)
    ? value
    : value && typeof value === 'object'
      ? Object.values(value)
      : []

  const aliases = []
  const seen = new Set()

  source.forEach((item) => {
    const text = normalizeText(item)
    if (!text) return
    text
      .split(/[\n/｜|、,，]+/)
      .map((part) => normalizeText(part))
      .filter(Boolean)
      .forEach((part) => {
        if (seen.has(part)) return
        seen.add(part)
        aliases.push(part)
      })
  })

  return aliases
}

function normalizeMatchText(value) {
  return normalizeText(value)
    .toLowerCase()
    .replace(/\s+/g, '')
}

function hasKana(text) {
  return KANA_REGEX.test(normalizeText(text))
}

function hasCjk(text) {
  return CJK_REGEX.test(normalizeText(text))
}

function hasLatin(text) {
  return LATIN_REGEX.test(normalizeMatchText(text))
}

function containsAnyKeyword(text, keywords) {
  return keywords.some(keyword => text.includes(keyword))
}

function normalizeGenres(item = {}) {
  const seen = new Set()
  const tags = []

  const fromGenres = Array.isArray(item.genres) ? item.genres : []
  fromGenres.forEach((tag) => {
    const text = normalizeText(tag)
    if (!text || seen.has(text) || TYPE_NOISE_REGEX.test(text)) return
    seen.add(text)
    tags.push(text)
  })

  normalizeText(item.typeName)
    .split(TAG_SPLIT_REGEX)
    .map(part => normalizeText(part))
    .filter(Boolean)
    .forEach((part) => {
      if (TYPE_NOISE_REGEX.test(part) || seen.has(part)) return
      seen.add(part)
      tags.push(part)
    })

  return tags.slice(0, 8)
}

function normalizeTypeName(item = {}) {
  const platform = normalizeText(item.platform)
  if (platform) return platform

  const typeName = normalizeText(item.typeName)
  if (!typeName) return ''

  const pieces = typeName
    .split(TAG_SPLIT_REGEX)
    .map(part => normalizeText(part))
    .filter(Boolean)
  if (!pieces.length) return typeName

  const firstMeaningful = pieces.find(part => !TYPE_NOISE_REGEX.test(part))
  return firstMeaningful || pieces[0]
}

function inferArea(item = {}) {
  const explicit = normalizeText(item.area)
  if (explicit) return explicit

  const title = normalizeText(item.title)
  const originalTitle = normalizeText(item.originalTitle)
  const tags = normalizeGenres(item)
  const sourceText = normalizeMatchText([
    title,
    originalTitle,
    item.platform,
    item.typeName,
    ...tags,
  ].join('|'))

  if (!sourceText) return ''
  if (containsAnyKeyword(sourceText, CHINA_REGION_KEYWORDS)) return '中国'
  if (containsAnyKeyword(sourceText, JAPAN_REGION_KEYWORDS)) return '日本'
  if (containsAnyKeyword(sourceText, WESTERN_REGION_KEYWORDS)) return '欧美'

  if (hasKana(originalTitle)) return '日本'

  const originalHasCjk = hasCjk(originalTitle)
  if (originalHasCjk) {
    if (!title || originalTitle === title) return '中国'
    return '日本'
  }

  if (hasLatin(originalTitle) && !originalHasCjk) {
    if (hasCjk(title) && title !== originalTitle) return '日本'
    return '欧美'
  }

  if (hasCjk(title) && !hasLatin(originalTitle)) return '中国'
  return ''
}

function uniqueBangumiIds(ids = []) {
  const seen = new Set()
  const results = []

  ids.forEach((id) => {
    const cleanId = parseBangumiId(id)
    if (!/^\d+$/.test(cleanId)) return
    if (seen.has(cleanId)) return
    seen.add(cleanId)
    results.push(cleanId)
  })

  return results
}

function buildAnimeSubjectDataFromBangumi(item = {}) {
  const genres = normalizeGenres(item)
  return {
    title: normalizeText(item.title) || '未知标题',
    originalTitle: normalizeText(item.originalTitle),
    cover: normalizeText(item.cover),
    remarks: normalizeText(item.remarks),
    episodes: Math.max(0, Number(item.episodes) || 0),
    totalEpisodes: Math.max(0, Number(item.totalEpisodes || item.episodes) || 0),
    isFinished: item.isFinished === true,
    updateTime: toDateOrNull(item.updateTime),
    typeName: normalizeTypeName(item),
    platform: normalizeText(item.platform),
    area: inferArea(item),
    year: normalizeText(item.year),
    score: normalizeText(item.score),
    rank: Math.max(0, Number(item.rank) || 0),
    views: Math.max(0, Number(item.views) || 0),
    genres,
    summary: normalizeText(item.summary),
    content: normalizeText(item.content || item.summary),
    actor: normalizeText(item.actor),
    director: normalizeText(item.director),
    aliases: normalizeAliases(item.aliases),
    workflowStatus: 'PENDING_REVIEW',
  }
}

function mergeEpisodeMetaWithExisting(incoming = {}, existing = null) {
  const merged = { ...incoming }

  const currentEpisodes = Math.max(0, Number(existing?.episodes) || 0)
  const currentTotalEpisodes = Math.max(0, Number(existing?.totalEpisodes) || 0)
  const incomingEpisodes = Math.max(0, Number(incoming?.episodes) || 0)
  const incomingTotalEpisodes = Math.max(0, Number(incoming?.totalEpisodes || incoming?.episodes) || 0)

  const nextEpisodes = incomingEpisodes > 0 ? incomingEpisodes : currentEpisodes
  let nextTotalEpisodes = incomingTotalEpisodes > 0 ? incomingTotalEpisodes : currentTotalEpisodes
  if (nextEpisodes > 0 && nextTotalEpisodes > 0 && nextEpisodes > nextTotalEpisodes) {
    nextTotalEpisodes = nextEpisodes
  }

  const nextIsFinished =
    incoming?.isFinished === true
    || existing?.isFinished === true
    || (nextTotalEpisodes > 0 && nextEpisodes >= nextTotalEpisodes && nextEpisodes > 0)

  const incomingRemarks = normalizeText(incoming?.remarks)
  const currentRemarks = normalizeText(existing?.remarks)
  const shouldKeepCurrentRemarks =
    incomingEpisodes <= 0
    && currentEpisodes > 0
    && /更新中/i.test(incomingRemarks)
    && currentRemarks

  merged.episodes = nextEpisodes
  merged.totalEpisodes = nextTotalEpisodes
  merged.isFinished = nextIsFinished
  merged.remarks = shouldKeepCurrentRemarks ? currentRemarks : (incomingRemarks || currentRemarks)

  return merged
}

function normalizeJobMode(mode) {
  const normalized = String(mode || '').trim().toUpperCase()
  if (!JOB_MODES.has(normalized)) {
    throw createHttpError(400, '采集模式不合法')
  }
  return normalized
}

function parseIdsText(value) {
  return String(value || '')
    .split(/[\s,，;；|｜]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

async function normalizeIdsFromPayload(payload = {}) {
  const fromArray = Array.isArray(payload.ids) ? payload.ids : []
  const fromText = parseIdsText(payload.idsText)
  const ids = uniqueBangumiIds([...fromArray, ...fromText])

  if (!ids.length) {
    throw createHttpError(400, 'IDS 模式至少需要 1 个有效 Bangumi ID')
  }

  if (ids.length > IDS_LIMIT_MAX) {
    throw createHttpError(400, `IDS 模式最多支持 ${IDS_LIMIT_MAX} 个条目`)
  }

  const prioritizedIds = await prioritizeManualIds(ids)

  return {
    ids: prioritizedIds,
    sourcePayload: {
      mode: 'IDS',
      ids: prioritizedIds,
      priority: INGEST_PRIORITY_STRATEGY,
    },
  }
}

function normalizeKeywordLimit(value) {
  const limit = Number(value)
  if (!Number.isFinite(limit) || limit <= 0) return KEYWORD_LIMIT_DEFAULT
  return Math.min(KEYWORD_LIMIT_MAX, Math.max(1, Math.floor(limit)))
}

function normalizeCatalogLimit(value) {
  if (value === undefined || value === null || value === '') return 0
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0) return 0
  return Math.min(CATALOG_LIMIT_MAX, Math.max(1, Math.floor(parsed)))
}

function normalizeRegionArea(value) {
  const raw = String(value || '').trim()
  if (!raw) {
    throw createHttpError(400, 'REGION 模式缺少区域，支持：日本 / 欧美 / 中国')
  }

  const normalized = REGION_MAP.get(raw.toUpperCase()) || REGION_MAP.get(raw)
  if (!normalized) {
    throw createHttpError(400, `不支持的区域：${raw}，支持：日本 / 欧美 / 中国`)
  }
  return normalized
}

function normalizeRegionLimit(value) {
  const limit = Number(value)
  if (!Number.isFinite(limit) || limit <= 0) return REGION_LIMIT_DEFAULT
  return Math.min(REGION_LIMIT_MAX, Math.max(1, Math.floor(limit)))
}

function normalizeYearValue(value, { required = false, mode = '当前' } = {}) {
  const year = String(value || '').trim()
  if (!year) {
    if (required) {
      throw createHttpError(400, `${mode} 模式缺少年份`)
    }
    return ''
  }

  if (!/^\d{4}$/.test(year)) {
    throw createHttpError(400, `${mode} 模式年份格式不合法，需为 4 位数字`)
  }
  return year
}

function normalizeSeasonMonth(value, { required = false, mode = '当前' } = {}) {
  const raw = String(value || '').trim()
  if (!raw) {
    if (required) {
      throw createHttpError(400, `${mode} 模式缺少季番月份`)
    }
    return ''
  }

  const month = Number(raw)
  if (!Number.isFinite(month) || !SEASON_MONTHS.has(month)) {
    throw createHttpError(400, `${mode} 模式季番仅支持 1 / 4 / 7 / 10 月`)
  }
  return String(month)
}

function parseYearMonth(value) {
  const text = String(value || '').trim()
  const matched = text.match(/^(\d{4})-(\d{2})/)
  if (!matched) return null

  const year = Number(matched[1])
  const month = Number(matched[2])
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) return null
  return { year, month }
}

function getSeasonStartMonth(month) {
  const num = Number(month)
  if (num >= 1 && num <= 3) return 1
  if (num >= 4 && num <= 6) return 4
  if (num >= 7 && num <= 9) return 7
  return 10
}

function getCurrentSeasonKey(now = new Date()) {
  const year = now.getFullYear()
  const month = now.getMonth() + 1
  const seasonStart = getSeasonStartMonth(month)
  return `${year}-${String(seasonStart).padStart(2, '0')}`
}

function getItemSeasonKey(item = {}) {
  const parsed = parseYearMonth(item.updateTime)
  if (!parsed) return ''
  const seasonStart = getSeasonStartMonth(parsed.month)
  return `${parsed.year}-${String(seasonStart).padStart(2, '0')}`
}

function isCurrentSeasonItem(item = {}) {
  const seasonKey = getItemSeasonKey(item)
  if (!seasonKey) return false
  return seasonKey === getCurrentSeasonKey()
}

function parseDateTimestamp(updateTime, fallbackYear = '') {
  const text = String(updateTime || '').trim()
  if (text) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
      const timestamp = Date.parse(`${text}T00:00:00+08:00`)
      if (Number.isFinite(timestamp)) return timestamp
    }

    const timestamp = Date.parse(text)
    if (Number.isFinite(timestamp)) return timestamp
  }

  const year = Number(fallbackYear)
  if (Number.isFinite(year) && year > 0) {
    const fallbackTimestamp = Date.parse(`${year}-01-01T00:00:00+08:00`)
    if (Number.isFinite(fallbackTimestamp)) return fallbackTimestamp
  }

  return NaN
}

function getPopularityScore(item = {}) {
  const views = Math.max(0, Number(item?.views) || 0)
  const rank = Math.max(0, Number(item?.rank) || 0)
  const score = Number(item?.score || 0) || 0
  const rankScore = rank > 0
    ? Math.max(0, PRIORITY_RANK_MAX - Math.min(rank, PRIORITY_RANK_MAX))
    : 0
  return views * 3 + rankScore + score * 40
}

function compareCandidatePriority(a, b) {
  const aCurrentSeason = isCurrentSeasonItem(a)
  const bCurrentSeason = isCurrentSeasonItem(b)
  if (aCurrentSeason !== bCurrentSeason) {
    return aCurrentSeason ? -1 : 1
  }

  const popularityDiff = getPopularityScore(b) - getPopularityScore(a)
  if (popularityDiff !== 0) return popularityDiff

  const dateA = parseDateTimestamp(a?.updateTime, a?.year)
  const dateB = parseDateTimestamp(b?.updateTime, b?.year)
  if (Number.isFinite(dateB) && Number.isFinite(dateA) && dateB !== dateA) {
    return dateB - dateA
  }
  if (Number.isFinite(dateB) !== Number.isFinite(dateA)) {
    return Number.isFinite(dateB) ? 1 : -1
  }

  const rankA = Math.max(0, Number(a?.rank) || 0) || Number.MAX_SAFE_INTEGER
  const rankB = Math.max(0, Number(b?.rank) || 0) || Number.MAX_SAFE_INTEGER
  if (rankA !== rankB) return rankA - rankB

  const sequenceA = Math.max(0, Number(a?.sequence) || 0)
  const sequenceB = Math.max(0, Number(b?.sequence) || 0)
  if (sequenceA !== sequenceB) return sequenceA - sequenceB

  return Number(a?.bangumiId || 0) - Number(b?.bangumiId || 0)
}

function normalizeCandidateItem(item = {}, sequence = 0) {
  const bangumiId = parseBangumiId(item?.bangumiId || item?.id)
  if (!/^\d+$/.test(bangumiId)) return null

  return {
    bangumiId,
    year: normalizeText(item?.year),
    updateTime: normalizeText(item?.updateTime || item?.date || item?.air_date),
    views: Math.max(0, Number(item?.views) || 0),
    rank: Math.max(0, Number(item?.rank) || 0),
    score: Number(item?.score || 0) || 0,
    sequence: Math.max(0, Number(sequence) || 0),
  }
}

function getPriorityPoolTarget(limit) {
  const safeLimit = Math.max(0, Number(limit) || 0)
  if (safeLimit <= 0) return PRIORITY_POOL_MAX
  return Math.min(PRIORITY_POOL_MAX, Math.max(PRIORITY_POOL_FLOOR, safeLimit * PRIORITY_POOL_MULTIPLIER))
}

function resolveCatalogMaxPages({ mode = 'REGION', area = '', year = '', season = '' } = {}) {
  if (mode === 'RECENT') return Math.min(REGION_MAX_PAGES, 24)
  if (mode === 'YEAR') return Math.min(REGION_MAX_PAGES, 28)

  if (mode === 'REGION') {
    if (String(area || '') === '日本' && season) return Math.min(REGION_MAX_PAGES, 16)
    if (String(area || '') === '日本' && year) return Math.min(REGION_MAX_PAGES, 24)
    return Math.min(REGION_MAX_PAGES, 36)
  }

  return REGION_MAX_PAGES
}

function appendCandidateItems(items = [], candidates = [], targetCount = 0) {
  items.forEach((item) => {
    if (targetCount > 0 && candidates.length >= targetCount) return
    const normalized = normalizeCandidateItem(item, candidates.length)
    if (!normalized) return
    candidates.push(normalized)
  })
}

function prioritizeBangumiIds(candidates = [], limit = 0) {
  const bestById = new Map()

  candidates.forEach((item, index) => {
    const normalized = normalizeCandidateItem(item, index)
    if (!normalized) return

    const existing = bestById.get(normalized.bangumiId)
    if (!existing || compareCandidatePriority(normalized, existing) < 0) {
      bestById.set(normalized.bangumiId, normalized)
    }
  })

  const sorted = [...bestById.values()].sort(compareCandidatePriority)
  const ids = sorted.map(item => item.bangumiId)
  return limit > 0 ? ids.slice(0, limit) : ids
}

async function prioritizeManualIds(ids = []) {
  if (!ids.length) return []
  if (ids.length === 1) return ids
  if (ids.length > IDS_DETAIL_PRIORITIZE_MAX) return ids

  const batchSize = 8
  const candidates = []

  for (let index = 0; index < ids.length; index += batchSize) {
    const chunk = ids.slice(index, index + batchSize)
    const batchCandidates = await Promise.all(chunk.map(async (bangumiId, offset) => {
      try {
        const detail = await getBangumiSubjectDetail(bangumiId)
        return normalizeCandidateItem({
          bangumiId,
          year: detail?.year,
          updateTime: detail?.updateTime || detail?.date || detail?.air_date,
          views: detail?.views,
          rank: detail?.rank,
          score: detail?.score,
        }, index + offset)
      } catch (_error) {
        return normalizeCandidateItem({ bangumiId }, index + offset)
      }
    }))

    batchCandidates.forEach((item) => {
      if (!item) return
      candidates.push(item)
    })
  }

  const prioritized = prioritizeBangumiIds(candidates, ids.length)
  return prioritized.length ? prioritized : ids
}

async function collectCatalogCandidatesBySort({
  sort = 'time',
  filters = {},
  targetCount = 0,
  maxPages = REGION_MAX_PAGES,
} = {}) {
  const requestFilters = {
    ...filters,
    by: sort,
  }

  const firstPageData = await getBangumiCatalog(1, requestFilters)
  const candidates = []
  const firstItems = Array.isArray(firstPageData?.items) ? firstPageData.items : []
  appendCandidateItems(firstItems, candidates, targetCount)

  const rawPageCount = Number(firstPageData?.pageCount || 0)
  const maxPage = Number.isFinite(rawPageCount) && rawPageCount > 0
    ? Math.min(maxPages, Math.max(1, Math.floor(rawPageCount)))
    : maxPages

  const batchSize = 4
  let nextPage = 2
  let noGainBatches = 0

  while (nextPage <= maxPage && (targetCount <= 0 || candidates.length < targetCount)) {
    const beforeCount = candidates.length
    const batchPages = []
    while (nextPage <= maxPage && batchPages.length < batchSize) {
      batchPages.push(nextPage)
      nextPage += 1
    }

    const batchResults = await Promise.all(batchPages.map((page) => {
      return getBangumiCatalog(page, requestFilters)
    }))

    let hasAnyItems = false
    batchResults.forEach((data) => {
      const items = Array.isArray(data?.items) ? data.items : []
      if (items.length) hasAnyItems = true
      appendCandidateItems(items, candidates, targetCount)
    })

    if (!hasAnyItems && (!Number.isFinite(rawPageCount) || rawPageCount <= 0)) {
      break
    }

    if (candidates.length === beforeCount) {
      noGainBatches += 1
      if (noGainBatches >= 3) break
    } else {
      noGainBatches = 0
    }
  }

  return candidates
}

async function collectIdsByKeyword(payload = {}) {
  const keyword = String(payload.keyword || '').trim()
  if (!keyword) {
    throw createHttpError(400, 'KEYWORD 模式缺少关键词')
  }

  const limit = normalizeKeywordLimit(payload.limit)
  const targetCount = getPriorityPoolTarget(limit)
  const candidates = []

  for (let page = 1; page <= 20 && candidates.length < targetCount; page += 1) {
    const data = await searchBangumiSubjects(keyword, page)
    const list = Array.isArray(data?.items) ? data.items : []
    if (!list.length) break
    appendCandidateItems(list, candidates, targetCount)
  }

  const normalizedIds = prioritizeBangumiIds(candidates, limit)
  if (!normalizedIds.length) {
    throw createHttpError(404, '关键词未检索到可采集内容')
  }

  return {
    ids: normalizedIds,
    sourcePayload: {
      mode: 'KEYWORD',
      keyword,
      limit,
      priority: INGEST_PRIORITY_STRATEGY,
    },
  }
}

async function collectIdsByCatalog(payload = {}) {
  const startPage = Math.max(1, Number(payload.startPage) || 1)
  const endPage = Math.max(startPage, Number(payload.endPage) || startPage)
  const limit = normalizeCatalogLimit(payload.limit)
  const targetCount = limit > 0 ? getPriorityPoolTarget(limit) : 0
  const candidates = []

  for (let page = startPage; page <= endPage; page += 1) {
    const data = await getBangumiCatalog(page, { by: 'time' })
    const items = Array.isArray(data?.items) ? data.items : []
    appendCandidateItems(items, candidates, targetCount)

    if (targetCount > 0 && candidates.length >= targetCount) break
    if (!items.length) break
  }

  const normalizedIds = prioritizeBangumiIds(candidates, limit > 0 ? limit : 0)
  if (!normalizedIds.length) {
    throw createHttpError(404, '页码范围内未检索到可采集内容')
  }

  return {
    ids: normalizedIds,
    sourcePayload: {
      mode: 'CATALOG',
      startPage,
      endPage,
      limit: limit > 0 ? limit : null,
      by: 'time',
      priority: INGEST_PRIORITY_STRATEGY,
    },
  }
}

async function collectIdsByRegion(payload = {}) {
  const area = normalizeRegionArea(payload.area || payload.region)
  const limit = normalizeRegionLimit(payload.limit)
  const year = area === '日本'
    ? normalizeYearValue(payload.year, { required: false, mode: 'REGION' })
    : ''
  const season = area === '日本'
    ? normalizeSeasonMonth(payload.season, { required: false, mode: 'REGION' })
    : ''

  const filters = { area }
  if (year) filters.year = year
  if (season) filters.season = season

  const targetCount = getPriorityPoolTarget(limit)
  const maxPages = resolveCatalogMaxPages({
    mode: 'REGION',
    area,
    year,
    season,
  })
  const timeCandidates = await collectCatalogCandidatesBySort({
    sort: 'time',
    filters,
    targetCount,
    maxPages,
  })

  const ids = prioritizeBangumiIds(timeCandidates, limit)
  if (!ids.length) {
    throw createHttpError(404, `${area} 区域未检索到可采集内容`)
  }

  return {
    ids,
    sourcePayload: {
      mode: 'REGION',
      area,
      year: year || null,
      season: season || null,
      limit,
      by: 'priority',
      priority: INGEST_PRIORITY_STRATEGY,
    },
  }
}

async function collectIdsByYear(payload = {}) {
  const year = normalizeYearValue(payload.year, { required: true, mode: 'YEAR' })
  const limit = normalizeRegionLimit(payload.limit)
  const targetCount = getPriorityPoolTarget(limit)
  const maxPages = resolveCatalogMaxPages({
    mode: 'YEAR',
    year,
  })
  const timeCandidates = await collectCatalogCandidatesBySort({
    sort: 'time',
    filters: { year },
    targetCount,
    maxPages,
  })

  const ids = prioritizeBangumiIds(timeCandidates, limit)
  if (!ids.length) {
    throw createHttpError(404, `${year} 年未检索到可采集内容`)
  }

  return {
    ids,
    sourcePayload: {
      mode: 'YEAR',
      year,
      limit,
      by: 'priority',
      priority: INGEST_PRIORITY_STRATEGY,
    },
  }
}

async function collectIdsByRecent(payload = {}) {
  const limit = normalizeRegionLimit(payload.limit)
  const targetCount = getPriorityPoolTarget(limit)
  const maxPages = resolveCatalogMaxPages({
    mode: 'RECENT',
  })
  const candidates = await collectCatalogCandidatesBySort({
    sort: 'time',
    filters: {},
    targetCount,
    maxPages,
  })

  const ids = prioritizeBangumiIds(candidates, limit)
  if (!ids.length) {
    throw createHttpError(404, '最近更新未检索到可采集内容')
  }

  return {
    ids,
    sourcePayload: {
      mode: 'RECENT',
      limit,
      by: 'time',
      priority: INGEST_PRIORITY_STRATEGY,
    },
  }
}

async function resolveIdsByMode(mode, payload = {}) {
  if (mode === 'IDS') return normalizeIdsFromPayload(payload)
  if (mode === 'KEYWORD') return collectIdsByKeyword(payload)
  if (mode === 'REGION') return collectIdsByRegion(payload)
  if (mode === 'YEAR') return collectIdsByYear(payload)
  if (mode === 'RECENT') return collectIdsByRecent(payload)
  return collectIdsByCatalog(payload)
}

function toSafeErrorMessage(error) {
  const message = String(error?.message || '').trim()
  if (!message) return '采集失败'
  return message.length > 500 ? `${message.slice(0, 500)}...` : message
}

async function ingestSingleBangumiSubject(bangumiId) {
  const detail = await getBangumiSubjectDetail(bangumiId)
  const cleanId = parseBangumiId(detail?.bangumiId || detail?.id || bangumiId)
  if (!/^\d+$/.test(cleanId)) {
    throw createHttpError(400, 'Bangumi 条目 id 无效')
  }

  const existing = await prisma.animeSubject.findUnique({
    where: { bangumiId: cleanId },
    select: {
      id: true,
      episodes: true,
      totalEpisodes: true,
      isFinished: true,
      remarks: true,
    },
  })
  const data = mergeEpisodeMetaWithExisting(buildAnimeSubjectDataFromBangumi(detail), existing)

  if (existing) {
    const updated = await prisma.animeSubject.update({
      where: { bangumiId: cleanId },
      data,
      select: { id: true },
    })

    return {
      animeId: updated.id,
      result: 'UPDATED',
    }
  }

  try {
    const created = await prisma.animeSubject.create({
      data: {
        bangumiId: cleanId,
        ...data,
        hasResource: false,
        resourceStatus: 'NONE',
      },
      select: { id: true },
    })

    return {
      animeId: created.id,
      result: 'CREATED',
    }
  } catch (error) {
    if (String(error?.code || '').toUpperCase() !== 'P2002') throw error

    const updated = await prisma.animeSubject.update({
      where: { bangumiId: cleanId },
      data,
      select: { id: true },
    })

    return {
      animeId: updated.id,
      result: 'UPDATED',
    }
  }
}

async function processSingleIngestJob(jobId) {
  const job = await prisma.contentIngestJob.findUnique({
    where: { id: jobId },
    include: {
      items: {
        orderBy: { createdAt: 'asc' },
      },
    },
  })

  if (!job) return

  await prisma.contentIngestJob.update({
    where: { id: job.id },
    data: {
      status: 'RUNNING',
      startedAt: new Date(),
      completedItems: 0,
      successItems: 0,
      failedItems: 0,
      createdItems: 0,
      updatedItems: 0,
    },
  })

  let completedItems = 0
  let successItems = 0
  let failedItems = 0
  let createdItems = 0
  let updatedItems = 0

  for (const item of job.items) {
    await prisma.contentIngestJobItem.update({
      where: { id: item.id },
      data: {
        status: 'RUNNING',
        errorMessage: null,
      },
    })

    try {
      const result = await ingestSingleBangumiSubject(item.bangumiId)
      completedItems += 1
      successItems += 1

      if (result.result === 'CREATED') createdItems += 1
      if (result.result === 'UPDATED') updatedItems += 1

      await prisma.contentIngestJobItem.update({
        where: { id: item.id },
        data: {
          animeId: result.animeId,
          status: 'SUCCESS',
          result: result.result,
          processedAt: new Date(),
          errorMessage: null,
        },
      })
    } catch (error) {
      const retryCount = Number(item.retryCount) || 0
      if (isTransientError(error) && retryCount < MAX_ITEM_RETRIES) {
        await prisma.contentIngestJobItem.update({
          where: { id: item.id },
          data: {
            status: 'PENDING',
            retryCount: retryCount + 1,
            errorMessage: `[retry ${retryCount + 1}/${MAX_ITEM_RETRIES}] ${toSafeErrorMessage(error)}`,
          },
        })
        // Don't count as completed - will be retried on next queue run
      } else {
        completedItems += 1
        failedItems += 1

        await prisma.contentIngestJobItem.update({
          where: { id: item.id },
          data: {
            status: 'FAILED',
            result: 'NONE',
            processedAt: new Date(),
            errorMessage: toSafeErrorMessage(error),
          },
        })
      }
    }
  }

  const pendingRetries = await prisma.contentIngestJobItem.count({
    where: { jobId: job.id, status: 'PENDING' },
  })

  const status = pendingRetries > 0
    ? 'PENDING'
    : successItems === job.totalItems
      ? 'DONE'
      : successItems === 0
        ? 'FAILED'
        : 'PARTIAL'

  await prisma.contentIngestJob.update({
    where: { id: job.id },
    data: {
      status,
      completedItems,
      successItems,
      failedItems,
      createdItems,
      updatedItems,
      finishedAt: status === 'PENDING' ? null : new Date(),
    },
  })
}

async function runIngestQueue() {
  if (!hasDatabaseConfigured()) return
  if (queueState.processing) return
  queueState.processing = true

  try {
    try {
      await prisma.$queryRaw`SELECT 1`
    } catch (_error) {
      return
    }

    while (true) {
      const nextJob = await prisma.contentIngestJob.findFirst({
        where: { status: 'PENDING' },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      })

      if (!nextJob) break
      try {
        await withTimeout(
          processSingleIngestJob(nextJob.id),
          JOB_TIMEOUT_MS,
          `Ingest job ${nextJob.id} timed out after 30 minutes`
        )
      } catch (error) {
        console.error('[ContentIngest] job timeout/error:', nextJob.id, error.message)
        await prisma.contentIngestJob.update({
          where: { id: nextJob.id },
          data: { status: 'FAILED', finishedAt: new Date() },
        }).catch(() => {})
      }
    }
  } finally {
    queueState.processing = false
  }
}

function scheduleIngestQueue() {
  if (!hasDatabaseConfigured()) return

  setImmediate(() => {
    runIngestQueue().catch((error) => {
      console.error('[ContentIngest] queue error:', toSafeErrorMessage(error))
    })
  })
}

async function createIngestJob({ mode, payload = {}, triggeredById = null }) {
  const normalizedMode = normalizeJobMode(mode)
  const { ids, sourcePayload } = await resolveIdsByMode(normalizedMode, payload)

  const job = await prisma.contentIngestJob.create({
    data: {
      triggeredById,
      mode: normalizedMode,
      status: 'PENDING',
      sourcePayload,
      totalItems: ids.length,
      items: {
        create: ids.map((bangumiId) => ({
          bangumiId,
          status: 'PENDING',
        })),
      },
    },
    include: {
      triggeredBy: {
        select: {
          id: true,
          username: true,
        },
      },
    },
  })

  await writeAuditLog({
    userId: triggeredById,
    action: 'content.ingest.job.create',
    resource: 'content_ingest_job',
    resourceId: job.id,
    detail: {
      mode: normalizedMode,
      totalItems: ids.length,
      sourcePayload,
    },
  })

  scheduleIngestQueue()
  return job
}

async function listIngestJobs({ page = 1, pageSize = 20, status = '' } = {}) {
  const safePage = Math.max(1, Number(page) || 1)
  const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20))
  const skip = (safePage - 1) * safeSize

  const where = {}
  const normalizedStatus = String(status || '').trim().toUpperCase()
  if (JOB_STATUSES.has(normalizedStatus)) {
    where.status = normalizedStatus
  }

  const [total, items] = await Promise.all([
    prisma.contentIngestJob.count({ where }),
    prisma.contentIngestJob.findMany({
      where,
      skip,
      take: safeSize,
      orderBy: { createdAt: 'desc' },
      include: {
        triggeredBy: {
          select: {
            id: true,
            username: true,
          },
        },
      },
    }),
  ])

  const jobIds = items.map(item => item.id)
  const searchedMap = new Map()

  if (jobIds.length) {
    // Two-step approach: first get items with non-null animeId, then check anime lastMatchAt
    const itemsWithAnime = await prisma.contentIngestJobItem.findMany({
      where: {
        jobId: { in: jobIds },
        animeId: { not: null },
      },
      select: {
        jobId: true,
        animeId: true,
      },
    })

    if (itemsWithAnime.length) {
      const animeIds = [...new Set(itemsWithAnime.map(i => i.animeId))]
      const matchedAnimes = await prisma.animeSubject.findMany({
        where: {
          id: { in: animeIds },
          lastMatchAt: { not: null },
        },
        select: { id: true },
      })

      const matchedAnimeIdSet = new Set(matchedAnimes.map(a => a.id))
      for (const item of itemsWithAnime) {
        if (matchedAnimeIdSet.has(item.animeId)) {
          searchedMap.set(item.jobId, (searchedMap.get(item.jobId) || 0) + 1)
        }
      }
    }
  }

  const mappedItems = items.map((item) => {
    const totalItems = Math.max(0, Number(item.totalItems) || 0)
    const searchedItems = Math.max(0, Number(searchedMap.get(item.id) || 0))
    const unsearchedItems = Math.max(0, totalItems - searchedItems)

    return {
      ...item,
      searchedItems,
      unsearchedItems,
    }
  })

  return {
    page: safePage,
    pageSize: safeSize,
    total,
    pageCount: Math.max(1, Math.ceil(total / safeSize)),
    items: mappedItems,
  }
}

async function getIngestJobDetail(jobId) {
  const cleanId = String(jobId || '').trim()
  if (!cleanId) throw createHttpError(400, '任务ID不能为空')

  const job = await prisma.contentIngestJob.findUnique({
    where: { id: cleanId },
    include: {
      triggeredBy: {
        select: {
          id: true,
          username: true,
        },
      },
      _count: {
        select: {
          items: true,
        },
      },
    },
  })

  if (!job) throw createHttpError(404, '采集任务不存在')
  return job
}

async function listIngestJobItems(jobId, { page = 1, pageSize = 100, status = '' } = {}) {
  const cleanJobId = String(jobId || '').trim()
  if (!cleanJobId) throw createHttpError(400, '任务ID不能为空')

  const exists = await prisma.contentIngestJob.findUnique({
    where: { id: cleanJobId },
    select: { id: true },
  })
  if (!exists) throw createHttpError(404, '采集任务不存在')

  const safePage = Math.max(1, Number(page) || 1)
  const safeSize = Math.max(1, Math.min(200, Number(pageSize) || 100))
  const skip = (safePage - 1) * safeSize

  const where = { jobId: cleanJobId }
  const normalizedStatus = String(status || '').trim().toUpperCase()
  if (ITEM_STATUSES.has(normalizedStatus)) {
    where.status = normalizedStatus
  }

  const [total, items] = await Promise.all([
    prisma.contentIngestJobItem.count({ where }),
    prisma.contentIngestJobItem.findMany({
      where,
      skip,
      take: safeSize,
      orderBy: { createdAt: 'asc' },
      include: {
        anime: {
          select: {
            id: true,
            bangumiId: true,
            title: true,
            workflowStatus: true,
            resourceStatus: true,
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

function normalizeBatchDeleteIds(ids) {
  const list = Array.isArray(ids) ? ids : []
  const unique = new Set()

  list.forEach((item) => {
    const cleanId = String(item || '').trim()
    if (!cleanId) return
    unique.add(cleanId)
  })

  const results = [...unique]
  if (!results.length) {
    throw createHttpError(400, '批量删除至少需要 1 个任务ID')
  }
  if (results.length > BATCH_DELETE_LIMIT) {
    throw createHttpError(400, `单次最多删除 ${BATCH_DELETE_LIMIT} 个任务`)
  }
  return results
}

function canDeleteJobByStatus(status) {
  const normalizedStatus = String(status || '').trim().toUpperCase()
  return DELETABLE_JOB_STATUSES.has(normalizedStatus)
}

async function deleteIngestJob(jobId, actorId = null) {
  const cleanId = String(jobId || '').trim()
  if (!cleanId) throw createHttpError(400, '任务ID不能为空')

  const job = await prisma.contentIngestJob.findUnique({
    where: { id: cleanId },
    select: { id: true, status: true },
  })
  if (!job) throw createHttpError(404, '采集任务不存在')

  if (!canDeleteJobByStatus(job.status)) {
    throw createHttpError(400, '仅支持删除已结束的采集任务')
  }

  await prisma.contentIngestJob.delete({
    where: { id: cleanId },
  })

  await writeAuditLog({
    userId: actorId,
    action: 'content.ingest.job.delete',
    resource: 'content_ingest_job',
    resourceId: cleanId,
    detail: {
      status: job.status,
    },
  })

  return {
    id: cleanId,
    deleted: true,
  }
}

async function batchDeleteIngestJobs(ids, actorId = null) {
  const normalizedIds = normalizeBatchDeleteIds(ids)

  const jobs = await prisma.contentIngestJob.findMany({
    where: { id: { in: normalizedIds } },
    select: { id: true, status: true },
  })

  if (!jobs.length) {
    throw createHttpError(404, '采集任务不存在')
  }

  const jobMap = new Map(jobs.map(item => [item.id, item]))
  const notFoundIds = normalizedIds.filter(id => !jobMap.has(id))
  const deletableIds = jobs.filter(job => canDeleteJobByStatus(job.status)).map(job => job.id)
  const blockedJobs = jobs.filter(job => !canDeleteJobByStatus(job.status))

  let deletedCount = 0
  if (deletableIds.length) {
    const result = await prisma.contentIngestJob.deleteMany({
      where: { id: { in: deletableIds } },
    })
    deletedCount = Number(result?.count || 0)
  }

  await writeAuditLog({
    userId: actorId,
    action: 'content.ingest.job.batch_delete',
    resource: 'content_ingest_job',
    resourceId: '',
    detail: {
      requestedCount: normalizedIds.length,
      deletedCount,
      blockedCount: blockedJobs.length,
      blockedIds: blockedJobs.map(job => job.id),
      notFoundCount: notFoundIds.length,
      notFoundIds,
    },
  })

  return {
    requestedCount: normalizedIds.length,
    deletedCount,
    blockedCount: blockedJobs.length,
    blockedIds: blockedJobs.map(job => job.id),
    notFoundCount: notFoundIds.length,
    notFoundIds,
  }
}

module.exports = {
  createIngestJob,
  listIngestJobs,
  getIngestJobDetail,
  listIngestJobItems,
  deleteIngestJob,
  batchDeleteIngestJobs,
  scheduleIngestQueue,
}
