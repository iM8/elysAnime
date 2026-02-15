const axios = require('axios')
const { appConfig } = require('./config')

const BANGUMI_BASE = process.env.BANGUMI_BASE || 'https://api.bgm.tv'
const BANGUMI_CACHE_TTL = 10 * 60 * 1000
const BANGUMI_PROGRESS_CACHE_TTL = 6 * 60 * 60 * 1000
const BANGUMI_EPISODES_CACHE_TTL = 2 * 60 * 60 * 1000
const BANGUMI_PROGRESS_CONCURRENCY = 8
const BANGUMI_SUBJECT_PAGE_SIZE = 100
const BANGUMI_EPISODES_PAGE_SIZE = 100
const BANGUMI_EPISODES_MAX_PAGES = 30
const BANGUMI_HOME_LATEST_LIMIT = Number(process.env.BANGUMI_HOME_LATEST_LIMIT || 60)
const BANGUMI_HOME_HOT_LIMIT = Number(process.env.BANGUMI_HOME_HOT_LIMIT || 10)
const BANGUMI_HOME_MAX_PAGES = Number(process.env.BANGUMI_HOME_MAX_PAGES || 3)
const BANGUMI_SCHEDULE_DAY_LIMIT = Number(process.env.BANGUMI_SCHEDULE_DAY_LIMIT || 20)
const BANGUMI_SCHEDULE_MAX_PAGES = Number(process.env.BANGUMI_SCHEDULE_MAX_PAGES || 3)
const BANGUMI_LATEST_LOOKBACK_DAYS = Number(process.env.BANGUMI_LATEST_LOOKBACK_DAYS || 365)
const BANGUMI_SCHEDULE_LOOKBACK_DAYS = Number(process.env.BANGUMI_SCHEDULE_LOOKBACK_DAYS || 180)
const BANGUMI_MAINSTREAM_MIN_VOTES = Number(process.env.BANGUMI_MAINSTREAM_MIN_VOTES || 120)
const BANGUMI_MAINSTREAM_MAX_RANK = Number(process.env.BANGUMI_MAINSTREAM_MAX_RANK || 8000)
const BANGUMI_MAINSTREAM_MIN_SCORE = Number(process.env.BANGUMI_MAINSTREAM_MIN_SCORE || 6.5)
const BANGUMI_HOME_MIN_MAINSTREAM = Number(process.env.BANGUMI_HOME_MIN_MAINSTREAM || 36)
const BANGUMI_SCHEDULE_MIN_MAINSTREAM = Number(process.env.BANGUMI_SCHEDULE_MIN_MAINSTREAM || 12)
const BANGUMI_HOME_CACHE_TTL_MS = Number(process.env.BANGUMI_HOME_CACHE_TTL_MS || 120000)
const BANGUMI_HOME_CACHE_STALE_MS = Number(process.env.BANGUMI_HOME_CACHE_STALE_MS || 600000)
const BANGUMI_CATALOG_CACHE_TTL_MS = Number(process.env.BANGUMI_CATALOG_CACHE_TTL_MS || 120000)
const BANGUMI_CATALOG_CACHE_STALE_MS = Number(process.env.BANGUMI_CATALOG_CACHE_STALE_MS || 600000)
const BANGUMI_FILTER_ADULT = process.env.BANGUMI_FILTER_ADULT !== 'false'
const BANGUMI_FILTER_MIDDLE_EAST = process.env.BANGUMI_FILTER_MIDDLE_EAST !== 'false'
const ARABIC_HEBREW_REGEX = /[\u0590-\u05ff\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff]/
const ADULT_KEYWORDS = [
  'r18',
  'r-18',
  '18禁',
  '成人',
  '情色',
  '色情',
  '性爱',
  '性行为',
  '裸体',
  '露点',
  '做爱',
  '里番',
  'hentai',
  'ecchi',
  'porn',
  'xxx',
  'nsfw',
  'ero',
  'エロ',
  'アダルト',
]
const MIDDLE_EAST_KEYWORDS = [
  '中东',
  '阿拉伯',
  '阿联酋',
  '沙特',
  '伊朗',
  '伊拉克',
  '以色列',
  '土耳其',
  '埃及',
  '叙利亚',
  '约旦',
  '黎巴嫩',
  '巴勒斯坦',
  '卡塔尔',
  '科威特',
  '巴林',
  '阿曼',
  '也门',
  '迪拜',
  'uae',
  'saudi',
  'arab',
  'arabic',
  'iran',
  'iraq',
  'israel',
  'turkey',
  'egypt',
  'syria',
  'jordan',
  'lebanon',
  'palestine',
  'qatar',
  'kuwait',
  'bahrain',
  'oman',
  'yemen',
  'persian',
  'farsi',
  'hebrew',
]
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
const KANA_REGEX = /[\u3040-\u30ff\u31f0-\u31ff\uff66-\uff9f]/
const CJK_REGEX = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/
const LATIN_REGEX = /[a-z]/
const TYPE_NOISE_REGEX = /^(\d{4}年(\d{1,2}月)?|[12]\d{3}[/-]\d{1,2}|连载|更新中|完结)$/i
const RELATED_SEASON_LIMIT_DEFAULT = 8
const RELATED_SEASON_LIMIT_MAX = 20
const RELATED_SEASON_RELATION_REGEX = /(续集|前传|续编|前篇|后篇|sequel|prequel)/i
const cache = new Map()
const inflightRequests = new Map()

function getCacheEntry(key) {
  const entry = cache.get(key)
  if (!entry) return null

  const now = Date.now()
  const staleUntil = Number(entry.staleUntil || entry.expireAt || 0)
  if (staleUntil > 0 && staleUntil <= now) {
    cache.delete(key)
    return null
  }

  return entry
}

function getCached(key) {
  const entry = getCacheEntry(key)
  if (entry && entry.expireAt > Date.now()) {
    return entry.value
  }

  return null
}

function setCached(key, value, ttl = BANGUMI_CACHE_TTL) {
  const now = Date.now()
  cache.set(key, {
    value,
    expireAt: now + ttl,
    staleUntil: now + ttl,
  })
}

function setCachedWithStale(key, value, ttl, staleMs) {
  const safeTtl = Math.max(0, Number(ttl) || 0)
  const safeStale = Math.max(0, Number(staleMs) || 0)
  const now = Date.now()
  const expireAt = now + safeTtl

  cache.set(key, {
    value,
    expireAt,
    staleUntil: expireAt + safeStale,
  })
}

async function runWithInflight(key, builder) {
  if (inflightRequests.has(key)) {
    return inflightRequests.get(key)
  }

  const task = (async () => {
    try {
      return await builder()
    } finally {
      inflightRequests.delete(key)
    }
  })()

  inflightRequests.set(key, task)
  return task
}

function refreshInBackground(key, builder) {
  runWithInflight(key, builder).catch((error) => {
    console.error(`[Bangumi][SWR] ${key} refresh failed:`, error.message)
  })
}

async function getWithSWRCache(key, { ttlMs, staleMs, builder }) {
  const now = Date.now()
  const entry = getCacheEntry(key)

  if (entry && entry.expireAt > now) {
    return entry.value
  }

  if (entry && (entry.staleUntil || 0) > now) {
    refreshInBackground(key, async () => {
      const value = await builder()
      setCachedWithStale(key, value, ttlMs, staleMs)
      return value
    })
    return entry.value
  }

  return runWithInflight(key, async () => {
    const newest = getCacheEntry(key)
    const currentNow = Date.now()

    if (newest && newest.expireAt > currentNow) {
      return newest.value
    }

    const value = await builder()
    setCachedWithStale(key, value, ttlMs, staleMs)
    return value
  })
}

async function requestBangumi(path, { params = undefined } = {}) {
  const url = `${BANGUMI_BASE}${path}`
  const response = await axios.get(url, {
    params,
    timeout: appConfig.requestTimeout,
    headers: {
      'User-Agent': 'elysAnime/1.0 (+https://github.com/elysanime)',
      Accept: 'application/json',
    },
  })

  if (!response.data || typeof response.data !== 'object') {
    const error = new Error('Bangumi 返回格式无效')
    error.status = 502
    throw error
  }

  return response.data
}

function parsePositiveInt(value) {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return 0
  return Math.floor(num)
}

function extractYear(dateText) {
  const value = String(dateText || '')
  const matched = value.match(/^(\d{4})/)
  return matched ? matched[1] : ''
}

function parseScore(subject) {
  const raw = Number(subject?.rating?.score ?? subject?.score ?? 0)
  if (!Number.isFinite(raw) || raw <= 0) return ''
  return raw.toFixed(1).replace(/\.0$/, '')
}

function parseScoreNumber(subject) {
  const raw = Number(subject?.rating?.score ?? subject?.score ?? 0)
  if (!Number.isFinite(raw) || raw <= 0) return 0
  return raw
}

function parseRank(subject) {
  const rank = parsePositiveInt(subject?.rating?.rank ?? subject?.rank)
  return rank > 0 ? rank : 0
}

function parseViews(subject) {
  const total = parsePositiveInt(subject?.rating?.total)
  return total > 0 ? total : 0
}

function normalizePlatformText(subject) {
  const platform = String(subject?.platform || '').trim()
  const typeName = String(subject?.typeName || '').trim()
  return platform || typeName
}

function isMovieLikePlatformText(platformText) {
  const value = String(platformText || '').toLowerCase()
  if (!value) return false
  return /剧场版|电影|movie|ova|oad|sp|special|短片|mv|cm|特典|其他/.test(value)
}

function isSeriesPlatformText(platformText) {
  const value = String(platformText || '').toLowerCase()
  if (!value) return false
  if (isMovieLikePlatformText(value)) return false
  return /tv|web|网络|网播|番剧|动画|anime/.test(value)
}

function isSeriesAnime(subject) {
  const platformText = normalizePlatformText(subject)
  if (isSeriesPlatformText(platformText)) return true
  if (isMovieLikePlatformText(platformText)) return false

  const episodes =
    parsePositiveInt(subject?.episodes) ||
    parsePositiveInt(subject?.eps) ||
    parsePositiveInt(subject?.total_episodes) ||
    parsePositiveInt(subject?.eps_count)
  return episodes >= 2
}

function isMainstreamSubject(subject) {
  const views = parseViews(subject)
  const rank = parseRank(subject)
  const score = parseScoreNumber(subject)

  if (views >= BANGUMI_MAINSTREAM_MIN_VOTES) return true
  if (rank > 0 && rank <= BANGUMI_MAINSTREAM_MAX_RANK) return true
  if (score >= BANGUMI_MAINSTREAM_MIN_SCORE && views >= Math.max(30, Math.floor(BANGUMI_MAINSTREAM_MIN_VOTES / 2))) {
    return true
  }
  return false
}

function parseDateTimestamp(dateText) {
  const value = String(dateText || '').trim()
  if (!value) return NaN
  const timestamp = Date.parse(`${value}T00:00:00+08:00`)
  return Number.isFinite(timestamp) ? timestamp : NaN
}

function parseYearMonth(dateText) {
  const value = String(dateText || '').trim()
  const matched = value.match(/^(\d{4})-(\d{2})/)
  if (!matched) return null

  const year = Number(matched[1])
  const month = Number(matched[2])
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return null
  }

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

function getSubjectSeasonKey(subject) {
  const parsed = parseYearMonth(subject?.updateTime || subject?.date || subject?.air_date)
  if (!parsed) return ''
  const seasonStart = getSeasonStartMonth(parsed.month)
  return `${parsed.year}-${String(seasonStart).padStart(2, '0')}`
}

function isCurrentSeasonSubject(subject) {
  const seasonKey = getSubjectSeasonKey(subject)
  if (!seasonKey) return false
  return seasonKey === getCurrentSeasonKey()
}

function flattenInfoboxValues(value) {
  if (Array.isArray(value)) {
    return value.flatMap((item) => flattenInfoboxValues(item))
  }
  if (value && typeof value === 'object') {
    const chunks = []
    if (Object.prototype.hasOwnProperty.call(value, 'k')) {
      chunks.push(...flattenInfoboxValues(value.k))
    }
    if (Object.prototype.hasOwnProperty.call(value, 'v')) {
      chunks.push(...flattenInfoboxValues(value.v))
    }
    return chunks
  }
  const text = String(value || '').trim()
  return text ? [text] : []
}

function collectSubjectTextFragments(subject) {
  const fragments = []
  const baseFields = [
    subject?.name,
    subject?.name_cn,
    subject?.title,
    subject?.originalTitle,
    subject?.summary,
    subject?.platform,
    subject?.typeName,
    subject?.area,
  ]

  baseFields.forEach((value) => {
    const text = String(value || '').trim()
    if (text) fragments.push(text)
  })

  const tags = Array.isArray(subject?.tags) ? subject.tags : []
  tags.forEach((tag) => {
    if (typeof tag === 'string') {
      const text = tag.trim()
      if (text) fragments.push(text)
      return
    }
    const name = String(tag?.name || '').trim()
    if (name) fragments.push(name)
  })

  const metaTags = Array.isArray(subject?.meta_tags) ? subject.meta_tags : []
  metaTags.forEach((tag) => {
    const text = String(tag || '').trim()
    if (text) fragments.push(text)
  })

  if (Array.isArray(subject?.infobox)) {
    subject.infobox.forEach((entry) => {
      const key = String(entry?.key || '').trim()
      if (key) fragments.push(key)
      flattenInfoboxValues(entry?.value).forEach((value) => fragments.push(value))
    })
  }

  return fragments
}

function containsAnyKeyword(text, keywords) {
  return keywords.some((keyword) => text.includes(keyword))
}

function hasAdultSignal(subject) {
  if (!BANGUMI_FILTER_ADULT) return false
  if (subject?.nsfw === true || String(subject?.nsfw || '') === 'true') return true

  const text = collectSubjectTextFragments(subject).join('|').toLowerCase()
  if (!text) return false
  return containsAnyKeyword(text, ADULT_KEYWORDS)
}

function hasMiddleEastSignal(subject) {
  if (!BANGUMI_FILTER_MIDDLE_EAST) return false

  const fragments = collectSubjectTextFragments(subject)
  const text = fragments.join('|').toLowerCase()
  if (!text) return false

  if (containsAnyKeyword(text, MIDDLE_EAST_KEYWORDS)) return true
  return ARABIC_HEBREW_REGEX.test(text)
}

function isBlockedBangumiSubject(subject) {
  return hasAdultSignal(subject) || hasMiddleEastSignal(subject)
}

function isSensitiveSearchKeyword(keyword) {
  const value = String(keyword || '').toLowerCase().trim()
  if (!value) return false
  if (containsAnyKeyword(value, ADULT_KEYWORDS)) return true
  if (containsAnyKeyword(value, MIDDLE_EAST_KEYWORDS)) return true
  return ARABIC_HEBREW_REGEX.test(value)
}

function isDateInWindow(dateText, { pastDays = 365, futureDays = 0 } = {}) {
  const timestamp = parseDateTimestamp(dateText)
  if (!Number.isFinite(timestamp)) return false

  const now = Date.now()
  const earliest = now - Math.max(0, pastDays) * 24 * 60 * 60 * 1000
  const latest = now + Math.max(0, futureDays) * 24 * 60 * 60 * 1000
  return timestamp >= earliest && timestamp <= latest
}

function getWeekdayFromDate(dateText) {
  const timestamp = parseDateTimestamp(dateText)
  if (!Number.isFinite(timestamp)) return -1
  return new Date(timestamp).getDay()
}

function parseEpisodes(subject) {
  return (
    parsePositiveInt(subject?.eps_count) ||
    parsePositiveInt(subject?.total_episodes) ||
    parsePositiveInt(subject?.eps) ||
    parsePositiveInt(subject?.ep_status) ||
    parsePositiveInt(subject?.air_eps) ||
    parsePositiveInt(subject?.aired_episodes) ||
    parsePositiveInt(subject?.eps_progress) ||
    parsePositiveInt(subject?.on_air_eps) ||
    parsePositiveInt(subject?.onair_eps) ||
    parsePositiveInt(subject?.ep_count)
  )
}

function getMainEpisodeList(subject) {
  if (!Array.isArray(subject?.eps)) return []
  return subject.eps.filter((episode) => {
    const type = Number(episode?.type)
    if (!Number.isFinite(type)) return true
    return type === 0
  })
}

function getEpisodeAiredCountFromList(episodes, now = Date.now()) {
  if (!Array.isArray(episodes) || !episodes.length) return 0

  let count = 0
  episodes.forEach((episode) => {
    const status = String(episode?.status || '').trim().toUpperCase()
    const airdateTs = parseDateTimestamp(episode?.airdate || episode?.date || '')
    const hasFutureAirdate = Number.isFinite(airdateTs) && airdateTs > now

    if (status === 'NA') return
    if (status === 'TODAY') {
      if (!hasFutureAirdate) count += 1
      return
    }
    if (status === 'AIR' || status === 'WAT' || status === 'WATCHED') {
      if (!hasFutureAirdate) count += 1
      return
    }

    if (Number.isFinite(airdateTs) && airdateTs <= now) {
      count += 1
      return
    }

    if (!Number.isFinite(airdateTs) && status) {
      count += 1
    }
  })

  return count
}

function getTotalEpisodeCount(subject, episodeList = []) {
  const epsCount = parsePositiveInt(subject?.eps_count)
  if (epsCount > 0) return epsCount

  const totalEpisodes = parsePositiveInt(subject?.total_episodes)
  if (totalEpisodes > 0) return totalEpisodes

  const epCount = parsePositiveInt(subject?.ep_count)
  if (epCount > 0) return epCount

  const listedTotal = Array.isArray(episodeList) ? episodeList.length : 0
  return listedTotal
}

function getAiredEpisodeCount(subject, episodeList = []) {
  const fromList = getEpisodeAiredCountFromList(episodeList)
  return fromList
}

function computeEpisodeMeta(subject) {
  const episodeList = getMainEpisodeList(subject)
  let airedEpisodes = getAiredEpisodeCount(subject, episodeList)
  const totalEpisodes = getTotalEpisodeCount(subject, episodeList)
  const date = String(subject?.air_date || subject?.date || '').trim()
  const releaseTimestamp = parseDateTimestamp(date)
  const now = Date.now()
  const isFutureRelease = Number.isFinite(releaseTimestamp) && releaseTimestamp > now
  const isReleased = Number.isFinite(releaseTimestamp) && releaseTimestamp <= now
  if (isFutureRelease && airedEpisodes > 0) airedEpisodes = 0
  const platformText = normalizePlatformText(subject)
  let isFinished = totalEpisodes > 0 && airedEpisodes >= totalEpisodes

  if (!isFinished) {
    if (isMovieLikePlatformText(platformText) && totalEpisodes <= 1 && isReleased) {
      isFinished = true
    } else if (
      airedEpisodes === 0
      && totalEpisodes > 0
      && Number.isFinite(releaseTimestamp)
      && isReleased
    ) {
      const dayMs = 24 * 60 * 60 * 1000
      const expectedRunDays = Math.min(540, Math.max(56, totalEpisodes * 9))
      const safeFinishedAfter = releaseTimestamp + (expectedRunDays + 28) * dayMs
      if (now >= safeFinishedAfter) {
        isFinished = true
      }
    }
  }

  const episodes = airedEpisodes > 0 ? airedEpisodes : (isFinished ? totalEpisodes : 0)

  let remarks = ''
  if (isFinished) {
    remarks = totalEpisodes > 0 ? `全${Math.max(totalEpisodes, airedEpisodes || totalEpisodes)}集` : '已完结'
  } else if (airedEpisodes > 0) {
    remarks = `更新至${airedEpisodes}集`
  } else if (totalEpisodes > 0) {
    remarks = isFutureRelease ? `共${totalEpisodes}集` : '更新中'
  } else if (isFutureRelease) {
    remarks = '即将开播'
  } else {
    remarks = '更新中'
  }

  return {
    airedEpisodes,
    totalEpisodes,
    episodes,
    isFinished,
    remarks,
  }
}

function normalizeCover(subject) {
  if (subject?.images && typeof subject.images === 'object') {
    return (
      subject.images.large ||
      subject.images.common ||
      subject.images.medium ||
      subject.images.grid ||
      subject.images.small ||
      ''
    )
  }
  return String(subject?.image || '')
}

function normalizeTagList(subject, limit = 3) {
  const tags = []
  const seen = new Set()

  if (Array.isArray(subject?.tags)) {
    subject.tags.forEach((tag) => {
      const name = String(tag?.name || '').trim()
      if (name && !seen.has(name) && tags.length < limit) {
        seen.add(name)
        tags.push(name)
      }
    })
  }

  if (Array.isArray(subject?.meta_tags)) {
    subject.meta_tags.forEach((tag) => {
      const name = String(tag || '').trim()
      if (name && !seen.has(name) && tags.length < limit) {
        seen.add(name)
        tags.push(name)
      }
    })
  }

  return tags
}

function normalizeTypeName(subject) {
  const pieces = []
  if (subject?.platform) pieces.push(String(subject.platform))

  normalizeTagList(subject, 2).forEach((tag) => {
    if (TYPE_NOISE_REGEX.test(tag)) return
    if (!pieces.includes(tag)) pieces.push(tag)
  })

  return pieces.join(' / ')
}

function normalizeRemarks(subject) {
  return computeEpisodeMeta(subject).remarks
}

function normalizeSummary(subject) {
  return String(subject?.summary || '').replace(/\s+/g, ' ').trim()
}

function normalizeBangumiItem(subject) {
  const date = String(subject?.air_date || subject?.date || '').trim()
  const title = String(subject?.name_cn || subject?.name || '未知标题').trim()
  const originalTitle = String(subject?.name || '').trim()
  const tags = normalizeTagList(subject)
  const typeName = normalizeTypeName(subject)
  const platform = String(subject?.platform || '')
  const area = resolveCatalogArea({
    title,
    originalTitle,
    typeName,
    platform,
    genres: tags,
    area: '',
  })
  const episodeMeta = computeEpisodeMeta(subject)

  return {
    id: String(subject?.id || ''),
    bangumiId: String(subject?.id || ''),
    title,
    originalTitle,
    cover: normalizeCover(subject),
    remarks: normalizeRemarks(subject),
    episodes: episodeMeta.episodes,
    totalEpisodes: episodeMeta.totalEpisodes,
    isFinished: episodeMeta.isFinished,
    updateTime: date,
    typeName,
    platform,
    area,
    year: extractYear(date),
    score: parseScore(subject),
    rank: parseRank(subject),
    views: parseViews(subject),
    genres: tags,
    hasResource: null,
    summary: normalizeSummary(subject),
    broadcast: {
      day: subject?.air_weekday || null,
      time: null,
      timezone: null,
      string: '',
    },
  }
}

function normalizeInfoboxValue(value) {
  if (Array.isArray(value)) {
    return value
      .map((item) => normalizeInfoboxValue(item))
      .filter(Boolean)
      .join(' / ')
  }

  if (value && typeof value === 'object') {
    if (Object.prototype.hasOwnProperty.call(value, 'v')) {
      return normalizeInfoboxValue(value.v)
    }
    if (Object.prototype.hasOwnProperty.call(value, 'k')) {
      return normalizeInfoboxValue(value.k)
    }
    return ''
  }

  const text = String(value || '').trim()
  return text
}

function getInfoboxText(subject, keys) {
  if (!Array.isArray(subject?.infobox)) return ''

  for (const entry of subject.infobox) {
    const key = String(entry?.key || '').trim()
    if (!key) continue
    if (keys.includes(key)) {
      const normalized = normalizeInfoboxValue(entry.value)
      if (normalized) return normalized
    }
  }

  return ''
}

function getAliasList(subject) {
  const aliases = []
  const seen = new Set()

  function addAlias(name) {
    const value = String(name || '').trim()
    if (!value || seen.has(value)) return
    seen.add(value)
    aliases.push(value)
  }

  addAlias(subject?.name_cn)
  addAlias(subject?.name)

  const directAliases = Array.isArray(subject?.alias)
    ? subject.alias
    : Array.isArray(subject?.aliases)
      ? subject.aliases
      : []
  directAliases.forEach((value) => {
    normalizeInfoboxValue(value)
      .split(/[\n/｜|、,，]+/)
      .map((part) => part.trim())
      .filter(Boolean)
      .forEach(addAlias)
  })

  if (Array.isArray(subject?.infobox)) {
    subject.infobox.forEach((entry) => {
      const key = String(entry?.key || '').trim()
      if (!key || (!key.includes('别名') && !/alias/i.test(key))) return

      if (Array.isArray(entry.value)) {
        entry.value.forEach((row) => {
          const text = normalizeInfoboxValue(row)
          if (!text) return

          text
            .split(/[\n/｜|、,，]+/)
            .map((part) => part.trim())
            .filter(Boolean)
            .forEach(addAlias)
        })
      } else {
        const text = normalizeInfoboxValue(entry.value)
        if (text) addAlias(text)
      }
    })
  }

  return aliases
}

function normalizeBangumiDetail(subject) {
  const basic = normalizeBangumiItem(subject)
  const aliases = getAliasList(subject)
  const director = getInfoboxText(subject, ['导演', '监督'])
  const actor = getInfoboxText(subject, ['声优', '出演'])
  const area = getInfoboxText(subject, ['放送国家', '国家', '地区', '产地']) || basic.area

  return {
    ...basic,
    actor,
    director,
    content: String(subject?.summary || '').trim(),
    sourceName: 'Bangumi',
    bangumiUrl: `https://bgm.tv/subject/${basic.id}`,
    aliases,
    area,
    sources: [],
  }
}

function normalizeSearchPayload(items, keyword, page, pageSize, total) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize))

  return {
    provider: {
      id: 'bangumi',
      name: 'Bangumi',
    },
    keyword,
    page,
    pageCount,
    total,
    items,
  }
}

function toTimelineDay(weekdayId) {
  const value = Number(weekdayId)
  if (value === 7) return 0
  if (value >= 1 && value <= 6) return value
  return 0
}

function buildTimelineSkeleton() {
  return [
    { day: 0, label: '周日', items: [] },
    { day: 1, label: '周一', items: [] },
    { day: 2, label: '周二', items: [] },
    { day: 3, label: '周三', items: [] },
    { day: 4, label: '周四', items: [] },
    { day: 5, label: '周五', items: [] },
    { day: 6, label: '周六', items: [] },
  ]
}

function normalizeRelatedSeasonLimit(limit) {
  const parsed = Number(limit)
  if (!Number.isFinite(parsed) || parsed <= 0) return RELATED_SEASON_LIMIT_DEFAULT
  return Math.max(1, Math.min(RELATED_SEASON_LIMIT_MAX, Math.floor(parsed)))
}

function isRelatedSeasonRelation(relation) {
  const value = String(relation || '').trim()
  if (!value) return false
  return RELATED_SEASON_RELATION_REGEX.test(value)
}

function compareRelatedSeasonItem(a, b) {
  const ta = parseDateTimestamp(a?.updateTime)
  const tb = parseDateTimestamp(b?.updateTime)
  const aHasTime = Number.isFinite(ta)
  const bHasTime = Number.isFinite(tb)

  if (aHasTime && bHasTime && ta !== tb) return ta - tb
  if (aHasTime !== bHasTime) return aHasTime ? -1 : 1

  const aNum = Number(a?.id)
  const bNum = Number(b?.id)
  if (Number.isFinite(aNum) && Number.isFinite(bNum) && aNum !== bNum) return aNum - bNum

  return String(a?.id || '').localeCompare(String(b?.id || ''))
}

async function mapWithConcurrency(items, limit, mapper) {
  const safeLimit = Math.max(1, Number(limit) || 1)
  const results = new Array(items.length)
  let cursor = 0

  async function runWorker() {
    while (true) {
      const index = cursor
      cursor += 1
      if (index >= items.length) return
      results[index] = await mapper(items[index], index)
    }
  }

  const workers = new Array(Math.min(safeLimit, items.length))
    .fill(null)
    .map(() => runWorker())
  await Promise.all(workers)
  return results
}

async function getBangumiSubjectEpisodes(subjectId) {
  const cleanId = String(subjectId || '').trim()
  if (!/^\d+$/.test(cleanId)) return []

  const cacheKey = `bangumi:episodes:${cleanId}`
  const cached = getCached(cacheKey)
  if (cached) return cached

  const episodes = []
  const seen = new Set()
  const limit = BANGUMI_EPISODES_PAGE_SIZE

  try {
    let offset = 0
    for (let page = 0; page < BANGUMI_EPISODES_MAX_PAGES; page += 1) {
      const payload = await requestBangumi('/v0/episodes', {
        params: {
          subject_id: cleanId,
          offset,
          limit,
        },
      })

      const list = Array.isArray(payload?.data)
        ? payload.data
        : Array.isArray(payload)
          ? payload
          : []

      if (!list.length) break

      list.forEach((episode) => {
        const key = String(episode?.id || `${episode?.type || ''}-${episode?.sort || ''}-${episode?.airdate || ''}`).trim()
        if (!key || seen.has(key)) return
        seen.add(key)
        episodes.push(episode)
      })

      if (list.length < limit) break
      offset += limit
    }
  } catch (_error) {
    // Keep detail response resilient even if episode endpoint is temporarily unavailable.
  }

  setCached(cacheKey, episodes, BANGUMI_EPISODES_CACHE_TTL)
  return episodes
}

async function getBangumiSubjectProgress(subjectId) {
  const cleanId = String(subjectId || '').trim()
  if (!/^\d+$/.test(cleanId)) return null

  const cacheKey = `bangumi:progress:${cleanId}`
  const cached = getCached(cacheKey)
  if (cached) return cached

  try {
    const data = await requestBangumi(`/v0/subjects/${cleanId}`)
    const progress = {
      id: cleanId,
      eps: parsePositiveInt(data?.eps),
      total_episodes:
        parsePositiveInt(data?.total_episodes) ||
        parsePositiveInt(data?.eps_count),
      date: data?.date || '',
      air_date: data?.air_date || data?.date || '',
      platform: data?.platform || '',
      nsfw: data?.nsfw === true,
      name: data?.name || '',
      name_cn: data?.name_cn || '',
      summary: data?.summary || '',
      images: data?.images && typeof data.images === 'object' ? data.images : null,
      image: data?.image || '',
      rating: data?.rating && typeof data.rating === 'object' ? data.rating : null,
      score: Number(data?.score) || 0,
      tags: Array.isArray(data?.tags) ? data.tags : [],
      meta_tags: Array.isArray(data?.meta_tags) ? data.meta_tags : [],
    }
    setCached(cacheKey, progress, BANGUMI_PROGRESS_CACHE_TTL)
    return progress
  } catch (_error) {
    return null
  }
}

async function buildProgressMap(ids) {
  const uniqueIds = [...new Set(ids.map((id) => String(id || '').trim()).filter(Boolean))]
  if (!uniqueIds.length) return new Map()

  const entries = await mapWithConcurrency(
    uniqueIds,
    BANGUMI_PROGRESS_CONCURRENCY,
    async (id) => {
      const progress = await getBangumiSubjectProgress(id)
      return [id, progress]
    }
  )

  const progressMap = new Map()
  entries.forEach(([id, progress]) => {
    if (progress) progressMap.set(id, progress)
  })
  return progressMap
}

async function getDateSortedSubjectsPage(offset = 0, limit = BANGUMI_SUBJECT_PAGE_SIZE) {
  const safeOffset = Math.max(0, Number(offset) || 0)
  const safeLimit = Math.max(1, Math.min(BANGUMI_SUBJECT_PAGE_SIZE, Number(limit) || BANGUMI_SUBJECT_PAGE_SIZE))
  const cacheKey = `bangumi:subjects:date:${safeOffset}:${safeLimit}`
  const cached = getCached(cacheKey)
  if (cached) return cached

  const data = await requestBangumi('/v0/subjects', {
    params: {
      type: 2,
      sort: 'date',
      offset: safeOffset,
      limit: safeLimit,
    },
  })

  const subjects = Array.isArray(data?.data) ? data.data : []
  const pageData = {
    total: Number(data?.total || 0),
    subjects,
  }

  setCached(cacheKey, pageData)
  return pageData
}

function mergeUniqueItems(target, incoming) {
  const map = new Map(target.map((item) => [item.id, item]))
  incoming.forEach((item) => {
    if (!item?.id || map.has(item.id)) return
    map.set(item.id, item)
    target.push(item)
  })
}

async function collectRecentDateItems({
  targetCount = 60,
  lookbackDays = 365,
  maxPages = BANGUMI_HOME_MAX_PAGES,
} = {}) {
  const items = []
  const collectGoal = Math.max(targetCount, BANGUMI_HOME_MIN_MAINSTREAM) * 2

  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    const offset = pageIndex * BANGUMI_SUBJECT_PAGE_SIZE
    const page = await getDateSortedSubjectsPage(offset, BANGUMI_SUBJECT_PAGE_SIZE)
    if (!page.subjects.length) break

    const candidates = page.subjects.filter((subject) => (
      isDateInWindow(subject?.date, { pastDays: lookbackDays, futureDays: 0 })
      && isSeriesAnime(subject)
      && !isBlockedBangumiSubject(subject)
    ))
    const normalized = candidates
      .map(normalizeBangumiItem)
      .filter((item) => (
        isSeriesAnime(item)
        && Number(item.episodes || 0) > 0
        && !isBlockedBangumiSubject(item)
      ))

    mergeUniqueItems(items, normalized)
    if (items.length >= collectGoal) {
      break
    }

    if (page.subjects.length < BANGUMI_SUBJECT_PAGE_SIZE) break
  }

  const ordered = [...uniqueById(items)].sort(sortByDateDesc)
  return prioritizeMainstreamItems(ordered, {
    limit: targetCount,
    minMainstream: Math.min(BANGUMI_HOME_MIN_MAINSTREAM, targetCount),
    sortFn: sortBySeasonThenPopularityDate,
  })
}

function enrichTimelineWithRecentItems(timeline, extraItems) {
  const enriched = timeline.map((day) => ({
    ...day,
    items: [...day.items],
  }))

  const dayMap = new Map(enriched.map((day) => [day.day, day]))

  extraItems.forEach((item) => {
    const day = getWeekdayFromDate(item.updateTime)
    if (day < 0 || !dayMap.has(day)) return

    const target = dayMap.get(day)
    if (target.items.some((exist) => exist.id === item.id)) return
    target.items.push(item)
  })

  dayMap.forEach((day) => {
    day.items = prioritizeMainstreamItems(day.items, {
      limit: BANGUMI_SCHEDULE_DAY_LIMIT,
      minMainstream: Math.min(BANGUMI_SCHEDULE_MIN_MAINSTREAM, BANGUMI_SCHEDULE_DAY_LIMIT),
      sortFn: sortBySeasonThenPopularityDate,
    })
  })

  return enriched
}

async function getBangumiTimeline() {
  const cacheKey = 'bangumi:calendar'
  const cached = getCached(cacheKey)
  if (cached) return cached

  const data = await requestBangumi('/calendar')
  const timeline = buildTimelineSkeleton()

  if (Array.isArray(data)) {
    data.forEach((dayData) => {
      const day = toTimelineDay(dayData?.weekday?.id)
      const target = timeline.find((row) => row.day === day)
      if (!target) return

      const items = Array.isArray(dayData?.items)
        ? dayData.items.filter((item) => Number(item?.type) === 2 && !isBlockedBangumiSubject(item))
        : []

      const sliced = items.slice(0, 24)
      target.items = sliced
        .map(normalizeBangumiItem)
        .filter((item) => item && isSeriesAnime(item) && !isBlockedBangumiSubject(item))
    })
  }

  const supplements = await collectRecentDateItems({
    targetCount: BANGUMI_SCHEDULE_DAY_LIMIT * 7,
    lookbackDays: BANGUMI_SCHEDULE_LOOKBACK_DAYS,
    maxPages: BANGUMI_SCHEDULE_MAX_PAGES,
  })
  const enriched = enrichTimelineWithRecentItems(timeline, supplements)

  setCached(cacheKey, enriched)
  return enriched
}

function sortByDateDesc(a, b) {
  const da = Date.parse(a?.updateTime || '')
  const db = Date.parse(b?.updateTime || '')

  if (Number.isFinite(db) && Number.isFinite(da)) {
    return db - da
  }
  if (Number.isFinite(db)) return 1
  if (Number.isFinite(da)) return -1

  return Number(b?.id || 0) - Number(a?.id || 0)
}

function getPopularityScore(item) {
  const views = parsePositiveInt(item?.views)
  const rank = parsePositiveInt(item?.rank)
  const score = parseScoreNumber(item)

  const rankScore = rank > 0
    ? Math.max(0, BANGUMI_MAINSTREAM_MAX_RANK - Math.min(rank, BANGUMI_MAINSTREAM_MAX_RANK))
    : 0
  return views * 3 + rankScore + score * 40
}

function sortByPopularityThenDate(a, b) {
  const diff = getPopularityScore(b) - getPopularityScore(a)
  if (diff !== 0) return diff
  return sortByDateDesc(a, b)
}

function sortBySeasonThenPopularityDate(a, b) {
  const aCurrentSeason = isCurrentSeasonSubject(a)
  const bCurrentSeason = isCurrentSeasonSubject(b)
  if (aCurrentSeason !== bCurrentSeason) {
    return aCurrentSeason ? -1 : 1
  }
  return sortByPopularityThenDate(a, b)
}

function prioritizeMainstreamItems(items, {
  limit = 36,
  minMainstream = 12,
  preferDate = false,
  sortFn = null,
} = {}) {
  const unique = uniqueById(items)
  const sorter = sortFn || (preferDate ? sortByDateDesc : sortByPopularityThenDate)
  const mainstream = unique.filter((item) => isMainstreamSubject(item)).sort(sorter)
  const others = unique.filter((item) => !isMainstreamSubject(item)).sort(sorter)

  const result = []
  const mainstreamTarget = Math.min(limit, Math.max(0, minMainstream))
  result.push(...mainstream.slice(0, mainstreamTarget))

  if (result.length < limit) {
    const mainstreamRemain = mainstream.slice(mainstreamTarget)
    result.push(...mainstreamRemain)
  }

  if (result.length < limit) {
    result.push(...others)
  }

  return result.slice(0, limit)
}

function sortByHot(a, b) {
  const scoreA = Number(a?.score || 0)
  const scoreB = Number(b?.score || 0)
  if (scoreB !== scoreA) return scoreB - scoreA

  const rankA = Number(a?.rank || 0) || Number.MAX_SAFE_INTEGER
  const rankB = Number(b?.rank || 0) || Number.MAX_SAFE_INTEGER
  if (rankA !== rankB) return rankA - rankB

  const viewsA = Number(a?.views || 0)
  const viewsB = Number(b?.views || 0)
  return viewsB - viewsA
}

function uniqueById(items) {
  const map = new Map()
  items.forEach((item) => {
    if (!item?.id) return
    if (!map.has(item.id)) {
      map.set(item.id, item)
    }
  })
  return [...map.values()]
}

function mapCatalogSort(by) {
  if (by === 'time') return 'date'
  return 'rank'
}

function normalizeMatchText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .trim()
}

function buildCatalogSourceText(item) {
  const genres = Array.isArray(item?.genres) ? item.genres : []
  const values = [
    item?.area,
    item?.typeName,
    item?.title,
    item?.originalTitle,
    ...genres,
  ]
  return normalizeMatchText(values.filter(Boolean).join('|'))
}

function hasKana(text) {
  return KANA_REGEX.test(String(text || ''))
}

function hasCjk(text) {
  return CJK_REGEX.test(String(text || ''))
}

function hasLatin(text) {
  return LATIN_REGEX.test(normalizeMatchText(text))
}

function resolveCatalogArea(item) {
  const title = String(item?.title || '').trim()
  const originalTitle = String(item?.originalTitle || '').trim()
  const sourceText = buildCatalogSourceText(item)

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

function resolveCatalogCategory(item) {
  const genres = Array.isArray(item?.genres) ? item.genres : []
  const sourceText = normalizeMatchText([
    item?.platform,
    item?.typeName,
    ...genres,
  ].filter(Boolean).join('|'))

  if (!sourceText) return 'other'
  if (/ova|oad|sp|special|特典/.test(sourceText)) return 'ova'
  if (/剧场版|电影|movie|film|cinema/.test(sourceText)) return 'movie'
  if (/web|网络|网播/.test(sourceText)) return 'web'
  if (/tv|番剧|动画|anime/.test(sourceText)) return 'tv'
  return 'other'
}

function matchCategory(item, category) {
  const target = normalizeMatchText(category)
  if (!target) return true
  return resolveCatalogCategory(item) === target
}

function matchArea(item, area) {
  const target = String(area || '').trim()
  if (!target) return true
  return resolveCatalogArea(item) === target
}

function matchSeason(item, season) {
  const raw = String(season || '').trim()
  if (!raw) return true

  const target = Number(raw)
  if (![1, 4, 7, 10].includes(target)) return false

  const parsed = parseYearMonth(item?.updateTime || item?.date || item?.air_date)
  if (!parsed) return false
  return getSeasonStartMonth(parsed.month) === target
}

function matchLetter(item, letter) {
  const target = String(letter || '').trim().toUpperCase()
  if (!target) return true

  const title = String(item?.title || item?.originalTitle || '').trim()
  if (!title) return false
  const first = title.charAt(0).toUpperCase()

  if (target === '0-9') {
    return /^[0-9]/.test(first)
  }

  return first === target
}

function matchState(item, state) {
  if (!state) return true

  const year = Number(item?.year || 0)
  if (!Number.isFinite(year) || year <= 0) return true

  const currentYear = new Date().getFullYear()
  if (state === '连载') {
    return year >= currentYear
  }
  if (state === '完结') {
    return year < currentYear
  }

  return true
}

function filterCatalogItems(items, filters = {}) {
  const year = String(filters.year || '').trim()
  const category = String(filters.category || '').trim()
  const area = String(filters.area || '').trim()
  const season = String(filters.season || '').trim()
  const letter = String(filters.letter || '').trim()
  const state = String(filters.state || '').trim()

  return items.filter((item) => {
    if (year && item.year !== year) return false
    if (!matchCategory(item, category)) return false
    if (!matchArea(item, area)) return false
    if (!matchSeason(item, season)) return false
    if (!matchLetter(item, letter)) return false
    if (!matchState(item, state)) return false
    return true
  })
}

async function getBangumiHomeData() {
  return getWithSWRCache('bangumi:home', {
    ttlMs: BANGUMI_HOME_CACHE_TTL_MS,
    staleMs: BANGUMI_HOME_CACHE_STALE_MS,
    builder: async () => {
      const [timeline, latest] = await Promise.all([
        getBangumiTimeline(),
        collectRecentDateItems({
          targetCount: BANGUMI_HOME_LATEST_LIMIT,
          lookbackDays: BANGUMI_LATEST_LOOKBACK_DAYS,
          maxPages: BANGUMI_HOME_MAX_PAGES,
        }),
      ])
      const merged = uniqueById([...latest, ...timeline.flatMap((day) => day.items)])
      const hot = [...merged].sort(sortByHot).slice(0, BANGUMI_HOME_HOT_LIMIT)

      return {
        provider: {
          id: 'bangumi',
          name: 'Bangumi',
        },
        hot: hot.length ? hot : latest.slice(0, BANGUMI_HOME_HOT_LIMIT),
        latest,
        timeline,
      }
    },
  })
}

async function getBangumiCatalog(page = 1, filters = {}) {
  const safePage = Math.max(1, Number(page) || 1)
  const pageSize = 24
  const offset = (safePage - 1) * pageSize
  const sort = mapCatalogSort(String(filters.by || 'time'))
  const year = String(filters.year || '').trim()
  const category = String(filters.category || '').trim()
  const area = String(filters.area || '').trim()
  const season = String(filters.season || '').trim()
  const letter = String(filters.letter || '').trim()
  const state = String(filters.state || '').trim()
  const cacheKey = `bangumi:catalog:${safePage}:${sort}:${year}:${category}:${area}:${season}:${letter}:${state}`

  return getWithSWRCache(cacheKey, {
    ttlMs: BANGUMI_CATALOG_CACHE_TTL_MS,
    staleMs: BANGUMI_CATALOG_CACHE_STALE_MS,
    builder: async () => {
      const params = {
        type: 2,
        limit: pageSize,
        offset,
        sort,
      }

      if (/^\d{4}$/.test(year)) {
        params.year = Number(year)
      }

      const data = await requestBangumi('/v0/subjects', { params })
      const rawItems = Array.isArray(data?.data)
        ? data.data.filter((item) => !isBlockedBangumiSubject(item))
        : []
      const normalizedItems = rawItems
        .map(normalizeBangumiItem)
        .filter((item) => !isBlockedBangumiSubject(item))
      const items = filterCatalogItems(normalizedItems, { year, category, area, season, letter, state })
      const total = Number(data?.total || 0)
      const pageCount = Math.max(1, Math.ceil(total / pageSize))

      return {
        provider: {
          id: 'bangumi',
          name: 'Bangumi',
        },
        page: safePage,
        pageCount,
        total,
        items,
      }
    },
  })
}

async function searchBangumiSubjects(keyword, page = 1) {
  const cleanKeyword = String(keyword || '').trim()
  if (!cleanKeyword) {
    const error = new Error('keyword 不能为空')
    error.status = 400
    throw error
  }

  const safePage = Math.max(1, Number(page) || 1)
  const pageSize = 20
  const start = (safePage - 1) * pageSize
  const cacheKey = `bangumi:search:${cleanKeyword}:${safePage}`
  const cached = getCached(cacheKey)
  if (cached) return cached

  if (isSensitiveSearchKeyword(cleanKeyword)) {
    const emptyResult = normalizeSearchPayload([], cleanKeyword, safePage, pageSize, 0)
    setCached(cacheKey, emptyResult)
    return emptyResult
  }

  const data = await requestBangumi(`/search/subject/${encodeURIComponent(cleanKeyword)}`, {
    params: {
      type: 2,
      responseGroup: 'large',
      start,
      max_results: pageSize,
    },
  })

  const rawList = Array.isArray(data?.list) ? data.list : []
  const progressMap = await buildProgressMap(rawList.map((item) => item?.id))
  const safeItems = rawList
    .map((item) => {
      const progress = progressMap.get(String(item?.id || ''))
      if (!progress) return null
      return { ...item, ...progress }
    })
    .filter((item) => item && !isBlockedBangumiSubject(item))
    .map(normalizeBangumiItem)
    .filter((item) => !isBlockedBangumiSubject(item))

  const normalized = normalizeSearchPayload(
    safeItems,
    cleanKeyword,
    safePage,
    pageSize,
    safeItems.length
  )
  setCached(cacheKey, normalized)
  return normalized
}

async function getBangumiSubjectDetail(subjectId) {
  const cleanId = String(subjectId || '').replace(/^bgm-/i, '').trim()
  if (!/^\d+$/.test(cleanId)) {
    const error = new Error('Bangumi 条目 id 无效')
    error.status = 400
    throw error
  }

  const cacheKey = `bangumi:subject:v3:${cleanId}`
  const cached = getCached(cacheKey)
  if (cached) return cached

  try {
    const [subjectLarge, snapshot, episodeList] = await Promise.all([
      requestBangumi(`/v0/subjects/${cleanId}`, {
        params: { responseGroup: 'large' },
      }),
      getBangumiSubjectProgress(cleanId),
      getBangumiSubjectEpisodes(cleanId),
    ])

    if (!snapshot) {
      const blocked = new Error('该条目受内容策略限制')
      blocked.status = 404
      throw blocked
    }

    const merged = snapshot ? { ...snapshot, ...subjectLarge } : subjectLarge
    if ((!Array.isArray(merged.eps) || !merged.eps.length) && episodeList.length) {
      merged.eps = episodeList
    }
    if (isBlockedBangumiSubject(merged)) {
      const blocked = new Error('该条目受内容策略限制')
      blocked.status = 404
      throw blocked
    }

    const normalized = normalizeBangumiDetail(merged)
    if (!normalized.id) {
      const error = new Error('Bangumi 条目不存在')
      error.status = 404
      throw error
    }

    setCached(cacheKey, normalized)
    return normalized
  } catch (error) {
    if (error.response?.status === 404) {
      const notFound = new Error('Bangumi 条目不存在')
      notFound.status = 404
      throw notFound
    }
    throw error
  }
}

async function getBangumiRelatedSeasons(subjectId, { limit = RELATED_SEASON_LIMIT_DEFAULT } = {}) {
  const cleanId = String(subjectId || '').replace(/^bgm-/i, '').trim()
  if (!/^\d+$/.test(cleanId)) {
    const error = new Error('Bangumi 条目 id 无效')
    error.status = 400
    throw error
  }

  const safeLimit = normalizeRelatedSeasonLimit(limit)
  const cacheKey = `bangumi:related-seasons:${cleanId}:${safeLimit}`
  const cached = getCached(cacheKey)
  if (cached) return cached

  const relatedRaw = await requestBangumi(`/v0/subjects/${cleanId}/subjects`)
  const relatedList = Array.isArray(relatedRaw) ? relatedRaw : []
  const relationMap = new Map()

  relatedList.forEach((item) => {
    if (Number(item?.type) !== 2) return

    const relation = String(item?.relation || '').trim()
    if (!isRelatedSeasonRelation(relation)) return

    const id = String(item?.id || '').trim()
    if (!/^\d+$/.test(id) || id === cleanId) return
    if (!relationMap.has(id)) relationMap.set(id, relation)
  })

  const relatedIds = [...relationMap.keys()]
  if (!relatedIds.length) {
    setCached(cacheKey, [])
    return []
  }

  const progressMap = await buildProgressMap(relatedIds)
  const items = relatedIds
    .map((id) => {
      const progress = progressMap.get(id)
      if (!progress || isBlockedBangumiSubject(progress)) return null

      const normalized = normalizeBangumiItem(progress)
      if (!normalized?.id || normalized.id === cleanId || isBlockedBangumiSubject(normalized)) {
        return null
      }

      return {
        ...normalized,
        relation: relationMap.get(id) || '',
      }
    })
    .filter(Boolean)
    .sort(compareRelatedSeasonItem)
    .slice(0, safeLimit)

  setCached(cacheKey, items)
  return items
}

module.exports = {
  getBangumiHomeData,
  getBangumiTimeline,
  getBangumiCatalog,
  searchBangumiSubjects,
  getBangumiSubjectDetail,
  getBangumiRelatedSeasons,
  normalizeBangumiItem,
}
