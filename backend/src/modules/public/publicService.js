const { prisma } = require('../../db/prisma')
const { createHttpError } = require('../shared/errors')
const { getBangumiRelatedSeasons } = require('../../bangumiService')

const RECENT_UPDATES_SLUG = 'recent-updates'
const HOME_SWIPER_SLUG = 'home-swiper'
const SYSTEM_SLUGS = new Set([RECENT_UPDATES_SLUG, HOME_SWIPER_SLUG])

function formatAnimeCard(item) {
  return {
    id: `bgm-${item.bangumiId}`,
    bangumiId: item.bangumiId,
    title: item.title,
    originalTitle: item.originalTitle,
    cover: item.cover,
    remarks: item.remarks,
    episodes: item.episodes,
    totalEpisodes: item.totalEpisodes,
    isFinished: item.isFinished,
    updateTime: item.updateTime ? item.updateTime.toISOString().slice(0, 10) : '',
    typeName: item.typeName,
    platform: item.platform,
    area: item.area,
    year: item.year,
    score: item.score,
    rank: item.rank,
    views: item.views,
    genres: Array.isArray(item.genres) ? item.genres : [],
    summary: item.summary,
    hasResource: item.hasResource,
    resourceStatus: item.resourceStatus,
  }
}

function looksLikeInternalSourceKey(value) {
  const text = String(value || '').trim()
  if (!text) return false
  if (/[^\x20-\x7E]/.test(text)) return false
  return /^[a-z0-9_-]+$/i.test(text)
}

function buildPlaySourceDisplayName(source, sourceIndex) {
  const providerName = String(source?.providerName || '').trim()
  const sourceName = String(source?.name || '').trim()

  if (!providerName) return sourceName || `线路${sourceIndex + 1}`
  if (!sourceName || sourceName === providerName) return providerName

  if (looksLikeInternalSourceKey(sourceName)) {
    return `${providerName} · 线路${sourceIndex + 1}`
  }

  return `${providerName} · ${sourceName}`
}

function normalizeProviderName(value) {
  return String(value || '')
    .trim()
    .replace(/\s*[·•]\s*$/g, '')
    .trim()
}

function normalizeSourceName(value) {
  return String(value || '')
    .trim()
    .replace(/^[·•\-\s]+|[·•\-\s]+$/g, '')
    .trim()
}

function normalizePlayUrlForSignature(value) {
  const raw = String(value || '').trim()
  if (!raw) return ''

  try {
    if (!/^https?:\/\//i.test(raw)) {
      return raw.split('#')[0].split('?')[0].trim()
    }

    const parsed = new URL(raw)
    const pathname = parsed.pathname.replace(/\/+$/, '')
    const host = parsed.host.toLowerCase()
    return `${parsed.protocol}//${host}${pathname}`.trim()
  } catch (_error) {
    return raw.split('#')[0].split('?')[0].trim()
  }
}

function buildSourceEpisodesSignature(episodes = []) {
  return episodes
    .map((episode) => normalizePlayUrlForSignature(episode?.playUrl))
    .filter(Boolean)
    .join('||')
}

function dedupePlaySourcesByProvider(rawSources = []) {
  const grouped = new Map()

  rawSources.forEach((source) => {
    const providerName = normalizeProviderName(source?.providerName)
    const sourceName = normalizeSourceName(source?.name)
    const apiId = String(source?.apiId || '').trim()
    const episodes = Array.isArray(source?.episodes) ? source.episodes : []
    const signature = buildSourceEpisodesSignature(episodes)

    const providerKey = apiId
      ? `api:${apiId}`
      : `provider:${providerName || sourceName || ''}`
    const normalizedSource = {
      ...source,
      providerName,
      name: sourceName,
    }

    if (!grouped.has(providerKey)) {
      grouped.set(providerKey, {
        signatures: new Set(),
        best: normalizedSource,
      })
    }

    const bucket = grouped.get(providerKey)
    if (signature) {
      if (bucket.signatures.has(signature)) return
      bucket.signatures.add(signature)
    }

    const currentEpisodes = Array.isArray(normalizedSource.episodes) ? normalizedSource.episodes.length : 0
    const bestEpisodes = Array.isArray(bucket.best?.episodes) ? bucket.best.episodes.length : 0
    if (currentEpisodes > bestEpisodes) {
      bucket.best = normalizedSource
    }
  })

  return [...grouped.values()].map((bucket) => bucket.best).filter(Boolean)
}

function buildTimeline(items) {
  const skeleton = [
    { day: 0, label: '周日', items: [] },
    { day: 1, label: '周一', items: [] },
    { day: 2, label: '周二', items: [] },
    { day: 3, label: '周三', items: [] },
    { day: 4, label: '周四', items: [] },
    { day: 5, label: '周五', items: [] },
    { day: 6, label: '周六', items: [] },
  ]

  const map = new Map(skeleton.map((item) => [item.day, item]))

  items.forEach((item) => {
    if (!item.updateTime) return
    const day = new Date(item.updateTime).getDay()
    const target = map.get(day)
    if (!target) return
    target.items.push(formatAnimeCard(item))
  })

  map.forEach((entry) => {
    entry.items = entry.items.slice(0, 20)
  })

  return skeleton
}

function buildPublishedAnimeWhere({
  hasResource = '',
  resourceStatus = '',
  state = '',
  keyword = '',
  year = '',
  category = '',
  area = '',
  season = '',
  letter = '',
} = {}) {
  const animeWhere = {
    workflowStatus: 'PUBLISHED',
  }

  if (hasResource === 'true' || hasResource === true) animeWhere.hasResource = true
  if (hasResource === 'false' || hasResource === false) animeWhere.hasResource = false

  const normalizedResourceStatus = String(resourceStatus || '').trim().toUpperCase()
  if (normalizedResourceStatus) animeWhere.resourceStatus = normalizedResourceStatus

  const normalizedState = String(state || '').trim()
  if (normalizedState === '连载' || normalizedState.toLowerCase() === 'ongoing') {
    animeWhere.isFinished = false
  }
  if (normalizedState === '完结' || normalizedState.toLowerCase() === 'completed') {
    animeWhere.isFinished = true
  }

  const cleanKeyword = String(keyword || '').trim()
  if (cleanKeyword) {
    animeWhere.OR = [
      { title: { contains: cleanKeyword } },
      { originalTitle: { contains: cleanKeyword } },
      { bangumiId: { contains: cleanKeyword } },
    ]
  }

  // 年份筛选
  const cleanYear = String(year || '').trim()
  if (cleanYear) {
    animeWhere.year = cleanYear
  }

  // 分类筛选 (tv/movie/ova/web -> typeName)
  const cleanCategory = String(category || '').trim().toLowerCase()
  if (cleanCategory) {
    const categoryMap = {
      tv: 'TV',
      movie: '剧场版',
      ova: 'OVA',
      web: 'WEB',
    }
    const mapped = categoryMap[cleanCategory]
    if (mapped) {
      animeWhere.typeName = mapped
    } else {
      animeWhere.typeName = { contains: cleanCategory }
    }
  }

  // 地区筛选
  const cleanArea = String(area || '').trim()
  if (cleanArea) {
    animeWhere.area = { contains: cleanArea }
  }

  // 季度筛选 (1/4/7/10 月番)
  const cleanSeason = String(season || '').trim()
  if (cleanSeason && cleanYear) {
    const monthNum = Number(cleanSeason)
    if ([1, 4, 7, 10].includes(monthNum)) {
      const seasonStart = new Date(`${cleanYear}-${String(monthNum).padStart(2, '0')}-01`)
      const nextMonth = monthNum + 3
      const seasonEnd = nextMonth > 12
        ? new Date(`${Number(cleanYear) + 1}-01-01`)
        : new Date(`${cleanYear}-${String(nextMonth).padStart(2, '0')}-01`)
      animeWhere.updateTime = {
        gte: seasonStart,
        lt: seasonEnd,
      }
    }
  }

  // 首字母筛选 (A-Z, 匹配 title 首字母)
  const cleanLetter = String(letter || '').trim().toUpperCase()
  if (cleanLetter && /^[A-Z]$/.test(cleanLetter)) {
    animeWhere.title = { startsWith: cleanLetter }
  }

  return animeWhere
}

function buildOrderBy(by) {
  const sortKey = String(by || '').trim().toLowerCase()
  if (sortKey === 'hits') return [{ views: 'desc' }, { rank: 'asc' }]
  if (sortKey === 'score') return [{ score: 'desc' }, { rank: 'asc' }]
  return [{ updateTime: 'desc' }, { updatedAt: 'desc' }]
}

async function queryAutoRecentUpdates(query = {}) {
  const safePage = Math.max(1, Number(query.page) || 1)
  const safeSize = Math.max(1, Math.min(100, Number(query.pageSize) || 24))
  const skip = (safePage - 1) * safeSize
  const where = buildPublishedAnimeWhere(query)

  const [total, rows] = await Promise.all([
    prisma.animeSubject.count({ where }),
    prisma.animeSubject.findMany({
      where,
      skip,
      take: safeSize,
      orderBy: buildOrderBy(query.by),
    }),
  ])

  return {
    page: safePage,
    pageSize: safeSize,
    total,
    pageCount: Math.max(1, Math.ceil(total / safeSize)),
    items: rows.map(formatAnimeCard),
  }
}

async function getPublishedColumnBySlug(slug) {
  return prisma.column.findUnique({ where: { slug } })
}

async function getAutoRecentColumnMeta() {
  const configured = await prisma.column.findUnique({
    where: { slug: RECENT_UPDATES_SLUG },
  })

  if (!configured) {
    return {
      id: '',
      slug: RECENT_UPDATES_SLUG,
      name: '最近更新',
      description: '系统自动分配：按已发布内容的更新优先级自动展示',
      allowNoResource: true,
    }
  }

  return {
    id: configured.id,
    slug: RECENT_UPDATES_SLUG,
    name: configured.name || '最近更新',
    description: configured.description || '系统自动分配：按已发布内容的更新优先级自动展示',
    allowNoResource: configured.allowNoResource !== false,
  }
}

async function queryPublishedColumnItems(columnId, {
  page = 1,
  pageSize = 24,
  hasResource = '',
  resourceStatus = '',
  state = '',
  keyword = '',
  year = '',
  category = '',
  area = '',
  season = '',
  letter = '',
  by = '',
} = {}) {
  const safePage = Math.max(1, Number(page) || 1)
  const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 24))
  const skip = (safePage - 1) * safeSize

  const animeWhere = buildPublishedAnimeWhere({
    hasResource,
    resourceStatus,
    state,
    keyword,
    year,
    category,
    area,
    season,
    letter,
  })

  const where = {
    columnId,
    anime: animeWhere,
  }

  const sortKey = String(by || '').trim().toLowerCase()
  let orderBy
  if (sortKey === 'hits') {
    orderBy = [{ pinned: 'desc' }, { anime: { views: 'desc' } }]
  } else if (sortKey === 'score') {
    orderBy = [{ pinned: 'desc' }, { anime: { score: 'desc' } }]
  } else {
    orderBy = [{ pinned: 'desc' }, { sortOrder: 'asc' }, { anime: { updateTime: 'desc' } }]
  }

  const [total, rows] = await Promise.all([
    prisma.columnItem.count({ where }),
    prisma.columnItem.findMany({
      where,
      skip,
      take: safeSize,
      orderBy,
      include: {
        anime: true,
      },
    }),
  ])

  return {
    page: safePage,
    pageSize: safeSize,
    total,
    pageCount: Math.max(1, Math.ceil(total / safeSize)),
    items: rows.map((row) => formatAnimeCard(row.anime)),
  }
}

async function queryHomeSwiperItems(limit = 10) {
  const safeLimit = Math.max(1, Math.min(20, Number(limit) || 10))
  const column = await prisma.column.findUnique({
    where: { slug: HOME_SWIPER_SLUG },
    select: {
      id: true,
      enabled: true,
      allowNoResource: true,
    },
  })

  if (!column || column.enabled === false) return []

  const now = new Date()
  const where = {
    columnId: column.id,
    OR: [
      { publishAt: null },
      { publishAt: { lte: now } },
    ],
    anime: {
      workflowStatus: 'PUBLISHED',
    },
  }

  if (column.allowNoResource === false) {
    where.anime.hasResource = true
  }

  const rows = await prisma.columnItem.findMany({
    where,
    take: safeLimit,
    orderBy: [
      { pinned: 'desc' },
      { sortOrder: 'asc' },
      { anime: { updateTime: 'desc' } },
    ],
    include: {
      anime: true,
    },
  })

  return rows.map((row) => formatAnimeCard(row.anime))
}

async function getPublicHome() {
  const latestWhere = buildPublishedAnimeWhere()
  const [latestAnime, hotAnime] = await Promise.all([
    prisma.animeSubject.findMany({
      where: latestWhere,
      orderBy: [{ updateTime: 'desc' }, { updatedAt: 'desc' }],
      take: 80,
    }),
    queryHomeSwiperItems(10),
  ])

  const latest = latestAnime.slice(0, 60).map(formatAnimeCard)
  const timeline = buildTimeline(latestAnime)

  return {
    provider: {
      id: 'elysanime',
      name: 'elysAnime',
    },
    hot: hotAnime,
    latest,
    timeline,
  }
}

async function getPublicHomeColumns(limit = 12) {
  const safeLimit = Math.max(1, Math.min(24, Number(limit) || 12))

  const columns = await prisma.column.findMany({
    where: {
      enabled: true,
      slug: { notIn: [...SYSTEM_SLUGS] },
    },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  })

  const results = []

  for (const column of columns) {
    const animeWhere = { workflowStatus: 'PUBLISHED' }
    if (column.allowNoResource === false) {
      animeWhere.hasResource = true
    }

    const rows = await prisma.columnItem.findMany({
      where: {
        columnId: column.id,
        anime: animeWhere,
      },
      take: safeLimit,
      orderBy: [
        { pinned: 'desc' },
        { sortOrder: 'asc' },
        { anime: { updateTime: 'desc' } },
      ],
      include: {
        anime: true,
      },
    })

    if (rows.length === 0) continue

    results.push({
      column: {
        id: column.id,
        slug: column.slug,
        name: column.name,
        description: column.description,
      },
      items: rows.map((row) => formatAnimeCard(row.anime)),
    })
  }

  return results
}

async function getPublicColumn(slug, query = {}) {
  const normalizedSlug = String(slug || '').trim().toLowerCase()
  if (normalizedSlug === RECENT_UPDATES_SLUG) {
    const [column, data] = await Promise.all([
      getAutoRecentColumnMeta(),
      queryAutoRecentUpdates(query),
    ])

    return {
      column,
      ...data,
    }
  }

  const column = await getPublishedColumnBySlug(slug)
  if (!column || !column.enabled) {
    throw createHttpError(404, '栏目不存在或未启用')
  }

  const data = await queryPublishedColumnItems(column.id, query)

  return {
    column: {
      id: column.id,
      slug: column.slug,
      name: column.name,
      description: column.description,
      allowNoResource: column.allowNoResource,
    },
    ...data,
  }
}

async function getPublicAnime(animeId) {
  const raw = String(animeId || '').trim()
  const cleanBangumiId = raw.replace(/^bgm-/i, '')

  const where = /^\d+$/.test(cleanBangumiId)
    ? { bangumiId: cleanBangumiId }
    : { id: raw }

  const anime = await prisma.animeSubject.findFirst({
    where,
    include: {
      playSources: {
        orderBy: { sourceIndex: 'asc' },
        include: {
          episodes: {
            orderBy: { episodeIndex: 'asc' },
          },
        },
      },
    },
  })

  if (!anime) {
    throw createHttpError(404, '内容不存在')
  }

  if (anime.workflowStatus !== 'PUBLISHED') {
    throw createHttpError(404, '内容未发布')
  }

  const dedupedSources = dedupePlaySourcesByProvider(anime.playSources)

  const sources = dedupedSources.map((source, sourceIndex) => {
    const name = String(source.name || '').trim()
    const providerName = normalizeProviderName(source.providerName)

    return {
      index: sourceIndex,
      name,
      providerName,
      displayName: buildPlaySourceDisplayName({ name, providerName }, sourceIndex),
      episodes: source.episodes.map((episode, episodeIndex) => ({
        index: episodeIndex,
        title: episode.title,
        playUrl: episode.playUrl,
      })),
    }
  })

  return {
    provider: {
      id: 'elysanime',
      name: 'elysAnime',
    },
    detail: {
      id: `bgm-${anime.bangumiId}`,
      bangumiId: anime.bangumiId,
      title: anime.title,
      cover: anime.cover,
      remarks: anime.remarks,
      episodes: anime.episodes,
      isFinished: anime.isFinished,
      content: anime.content,
      actor: anime.actor,
      director: anime.director,
      area: anime.area,
      year: anime.year,
      score: anime.score,
      updateTime: anime.updateTime ? anime.updateTime.toISOString().slice(0, 10) : '',
      summary: anime.summary,
      hasResource: anime.hasResource,
      resourceStatus: anime.resourceStatus,
      sources,
      resourceProviders: (() => {
        const providerSeen = new Set()
        return dedupedSources
          .map((source) => ({
            id: String(source.apiId || '').trim(),
            name: normalizeProviderName(source.providerName) || String(source.name || '').trim(),
          }))
          .filter((provider) => {
            const key = `${provider.id}:${provider.name}`
            if (!provider.name || providerSeen.has(key)) return false
            providerSeen.add(key)
            return true
          })
      })(),
    },
  }
}

async function searchPublicAnime({ keyword, page = 1, pageSize = 20 }) {
  const cleanKeyword = String(keyword || '').trim()
  if (!cleanKeyword) {
    throw createHttpError(400, 'keyword 不能为空')
  }

  const safePage = Math.max(1, Number(page) || 1)
  const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20))
  const skip = (safePage - 1) * safeSize

  const where = {
    workflowStatus: 'PUBLISHED',
    OR: [
      { title: { contains: cleanKeyword } },
      { originalTitle: { contains: cleanKeyword } },
      { bangumiId: { contains: cleanKeyword } },
    ],
  }

  const [total, items] = await Promise.all([
    prisma.animeSubject.count({ where }),
    prisma.animeSubject.findMany({
      where,
      skip,
      take: safeSize,
      orderBy: { updateTime: 'desc' },
    }),
  ])

  return {
    provider: {
      id: 'elysanime',
      name: 'elysAnime',
    },
    keyword: cleanKeyword,
    page: safePage,
    pageCount: Math.max(1, Math.ceil(total / safeSize)),
    total,
    items: items.map(formatAnimeCard),
  }
}

function normalizeBangumiNumericId(value) {
  const raw = String(value || '').trim()
  return raw.replace(/^bgm-/i, '').trim()
}

function normalizeRecommendationLimit(value, fallback = 8) {
  const raw = Number(value)
  if (!Number.isFinite(raw)) return fallback
  return Math.max(1, Math.min(20, Math.floor(raw)))
}

async function getPublicRelatedRecommendations(animeId, { limit = 8 } = {}) {
  const cleanBangumiId = normalizeBangumiNumericId(animeId)
  if (!/^\d+$/.test(cleanBangumiId)) return []

  const current = await prisma.animeSubject.findUnique({
    where: { bangumiId: cleanBangumiId },
    select: { bangumiId: true, workflowStatus: true },
  })

  if (!current || current.workflowStatus !== 'PUBLISHED') return []

  const safeLimit = normalizeRecommendationLimit(limit, 8)
  const candidates = await getBangumiRelatedSeasons(cleanBangumiId, {
    limit: Math.max(safeLimit * 2, 12),
  })

  const candidateIds = candidates
    .map(item => normalizeBangumiNumericId(item?.id))
    .filter(id => /^\d+$/.test(id) && id !== cleanBangumiId)

  if (!candidateIds.length) return []

  const publishedRows = await prisma.animeSubject.findMany({
    where: {
      bangumiId: { in: candidateIds },
      workflowStatus: 'PUBLISHED',
    },
  })

  const rowByBangumiId = new Map(
    publishedRows.map(row => [String(row.bangumiId || '').trim(), row])
  )

  return candidates
    .map((candidate) => {
      const relatedId = normalizeBangumiNumericId(candidate?.id)
      const row = rowByBangumiId.get(relatedId)
      if (!row) return null
      return {
        ...formatAnimeCard(row),
        relation: String(candidate?.relation || '').trim(),
      }
    })
    .filter(Boolean)
    .slice(0, safeLimit)
}

module.exports = {
  getPublicHome,
  getPublicColumn,
  getPublicAnime,
  searchPublicAnime,
  getPublicRelatedRecommendations,
  getPublicHomeColumns,
}
