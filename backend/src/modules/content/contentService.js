const { prisma } = require('../../db/prisma')
const { createHttpError } = require('../shared/errors')
const { writeAuditLog } = require('../audit/auditService')
const { getBangumiCatalog } = require('../../bangumiService')
const {
  enqueueContentFollowupByAnimeId,
  enqueueContentFollowupByAnimeIds,
} = require('./contentFollowupService')

const ACTIVE_JOB_STATUSES = ['PENDING', 'RUNNING']
const ACTIVE_INGEST_ITEM_STATUSES = ['PENDING', 'RUNNING']
const ACTIVE_MATCH_ITEM_STATUSES = ['PENDING', 'RUNNING']

function parseEnvBoolean(value, fallback = false) {
  const text = String(value ?? '').trim().toLowerCase()
  if (!text) return fallback
  return ['1', 'true', 'yes', 'on'].includes(text)
}

function isDangerousContentResetEnabled() {
  return parseEnvBoolean(process.env.CONTENT_RESET_ENABLED, false)
}

function toDateOrNull(value) {
  const text = String(value || '').trim()
  if (!text) return null
  const timestamp = Date.parse(text)
  if (!Number.isFinite(timestamp)) return null
  return new Date(timestamp)
}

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
const TAG_SPLIT_REGEX = /[|｜/／,，、]+/

function normalizeText(value) {
  return String(value || '').trim()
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

function buildDisplayTags(item = {}) {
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
      if (TYPE_NOISE_REGEX.test(part)) return
      if (seen.has(part)) return
      seen.add(part)
      tags.push(part)
    })

  return tags.slice(0, 8)
}

function buildDisplayTypeName(item = {}) {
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
  const tags = buildDisplayTags(item)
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

function parseBangumiId(value) {
  const text = String(value || '').trim().replace(/^bgm-/i, '')
  return text
}

function normalizeAliases(value) {
  const source = Array.isArray(value)
    ? value
    : value && typeof value === 'object'
      ? Object.values(value)
      : value === undefined || value === null
        ? []
        : [value]

  const aliases = []
  const seen = new Set()

  source.forEach((item) => {
    const text = normalizeText(item)
    if (!text) return
    text
      .split(/[\n/｜|、,，]+/)
      .map(part => normalizeText(part))
      .filter(Boolean)
      .forEach((part) => {
        if (seen.has(part)) return
        seen.add(part)
        aliases.push(part)
      })
  })

  return aliases
}

function buildAnimeSubjectDataFromBangumi(item = {}) {
  const normalized = {
    title: normalizeText(item.title) || '未知标题',
    originalTitle: normalizeText(item.originalTitle),
    platform: normalizeText(item.platform),
    typeName: buildDisplayTypeName(item),
    genres: buildDisplayTags(item),
    area: inferArea(item),
  }

  return {
    title: normalized.title,
    originalTitle: normalized.originalTitle,
    cover: normalizeText(item.cover),
    remarks: normalizeText(item.remarks),
    episodes: Math.max(0, Number(item.episodes) || 0),
    totalEpisodes: Math.max(0, Number(item.totalEpisodes || item.episodes) || 0),
    isFinished: item.isFinished === true,
    updateTime: toDateOrNull(item.updateTime),
    typeName: normalized.typeName,
    platform: normalized.platform,
    area: normalized.area,
    year: normalizeText(item.year),
    score: normalizeText(item.score),
    rank: Math.max(0, Number(item.rank) || 0),
    views: Math.max(0, Number(item.views) || 0),
    genres: normalized.genres,
    summary: normalizeText(item.summary),
    content: normalizeText(item.content || item.summary),
    aliases: normalizeAliases(item.aliases),
    workflowStatus: 'PENDING_REVIEW',
  }
}

function normalizeContentPayload(payload = {}) {
  const data = {}

  if (payload.title !== undefined) data.title = String(payload.title || '').trim()
  if (payload.originalTitle !== undefined) data.originalTitle = String(payload.originalTitle || '').trim()
  if (payload.cover !== undefined) data.cover = String(payload.cover || '').trim()
  if (payload.remarks !== undefined) data.remarks = String(payload.remarks || '').trim()
  if (payload.episodes !== undefined) data.episodes = Math.max(0, Number(payload.episodes) || 0)
  if (payload.totalEpisodes !== undefined) data.totalEpisodes = Math.max(0, Number(payload.totalEpisodes) || 0)
  if (payload.isFinished !== undefined) data.isFinished = payload.isFinished === true
  if (payload.typeName !== undefined) data.typeName = String(payload.typeName || '').trim()
  if (payload.platform !== undefined) data.platform = String(payload.platform || '').trim()
  if (payload.area !== undefined) data.area = String(payload.area || '').trim()
  if (payload.year !== undefined) data.year = String(payload.year || '').trim()
  if (payload.score !== undefined) data.score = String(payload.score || '').trim()
  if (payload.summary !== undefined) data.summary = String(payload.summary || '').trim()
  if (payload.content !== undefined) data.content = String(payload.content || '').trim()
  if (payload.actor !== undefined) data.actor = String(payload.actor || '').trim()
  if (payload.director !== undefined) data.director = String(payload.director || '').trim()
  if (payload.aliases !== undefined) data.aliases = normalizeAliases(payload.aliases)
  if (payload.workflowStatus !== undefined) data.workflowStatus = String(payload.workflowStatus || '').trim().toUpperCase()

  if (payload.updateTime !== undefined) {
    data.updateTime = toDateOrNull(payload.updateTime)
  }

  return data
}

const CONTENT_DETAIL_INCLUDE = {
  providerMatches: {
    orderBy: { score: 'desc' },
    take: 1,
    select: {
      score: true,
      api: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  },
  columnItems: {
    orderBy: [{ pinned: 'desc' }, { sortOrder: 'asc' }],
    select: {
      pinned: true,
      sortOrder: true,
      publishAt: true,
      column: {
        select: {
          id: true,
          name: true,
          slug: true,
        },
      },
    },
  },
}

function mapContentItem(item) {
  const match = item?.providerMatches?.[0] || null
  const bestMatchScore = match?.score || 0
  const columns = Array.isArray(item?.columnItems)
    ? item.columnItems.map(columnItem => columnItem?.column?.name).filter(Boolean)
    : []
  const displayTags = buildDisplayTags(item)
  const displayTypeName = buildDisplayTypeName(item)
  const displayArea = inferArea(item)

  return {
    ...item,
    bestMatchScore,
    bestMatchApi: match?.api || null,
    columns,
    displayTags,
    displayTypeName,
    displayArea,
  }
}

async function upsertAnimeSubjectFromBangumi(item) {
  const bangumiId = parseBangumiId(item.id)
  if (!/^\d+$/.test(bangumiId)) return null

  const data = buildAnimeSubjectDataFromBangumi(item)

  try {
    return await prisma.animeSubject.upsert({
      where: { bangumiId },
      update: data,
      create: {
        bangumiId,
        ...data,
        hasResource: false,
        resourceStatus: 'NONE',
      },
    })
  } catch (error) {
    const code = String(error?.code || '').toUpperCase()
    const target = JSON.stringify(error?.meta?.target || '')
    const message = String(error?.message || '')
    const isBangumiUniqueConflict =
      code === 'P2002'
      && (
        /bangumi/i.test(target)
        || /anime_subjects_bangumi_id_key/i.test(message)
      )

    if (!isBangumiUniqueConflict) throw error

    // Handle concurrent ingest collisions: another request created the row first.
    return prisma.animeSubject.update({
      where: { bangumiId },
      data,
    })
  }
}

async function ingestBangumiCatalog({ startPage = 1, endPage = 1, actorId = null }) {
  const start = Math.max(1, Number(startPage) || 1)
  const end = Math.max(start, Number(endPage) || start)

  let totalFetched = 0
  let totalUpserted = 0

  for (let page = start; page <= end; page += 1) {
    const data = await getBangumiCatalog(page, { by: 'time' })
    const items = Array.isArray(data?.items) ? data.items : []
    totalFetched += items.length

    for (const item of items) {
      const upserted = await upsertAnimeSubjectFromBangumi(item)
      if (upserted) totalUpserted += 1
    }
  }

  await writeAuditLog({
    userId: actorId,
    action: 'content.ingest.bangumi',
    resource: 'anime_subject',
    resourceId: '',
    detail: {
      startPage: start,
      endPage: end,
      totalFetched,
      totalUpserted,
    },
  })

  return {
    startPage: start,
    endPage: end,
    totalFetched,
    totalUpserted,
  }
}

async function listContent({
  page = 1,
  pageSize = 20,
  workflowStatus = '',
  hasResource = '',
  resourceStatus = '',
  keyword = '',
  minMatchScore = '',
  ingestJobId = '',
  columnId = '',
  scope = 'ALL',
} = {}) {
  const safePage = Math.max(1, Number(page) || 1)
  const safePageSize = Math.max(1, Math.min(100, Number(pageSize) || 20))
  const skip = (safePage - 1) * safePageSize

  const where = {}

  const normalizedWorkflow = String(workflowStatus || '').trim().toUpperCase()
  if (normalizedWorkflow) where.workflowStatus = normalizedWorkflow

  const normalizedResourceStatus = String(resourceStatus || '').trim().toUpperCase()
  if (normalizedResourceStatus) where.resourceStatus = normalizedResourceStatus

  if (hasResource === 'true' || hasResource === true) where.hasResource = true
  if (hasResource === 'false' || hasResource === false) where.hasResource = false

  const cleanKeyword = String(keyword || '').trim()
  if (cleanKeyword) {
    where.OR = [
      { id: { contains: cleanKeyword } },
      { title: { contains: cleanKeyword } },
      { originalTitle: { contains: cleanKeyword } },
      { bangumiId: { contains: cleanKeyword } },
    ]
  }

  const cleanIngestJobId = String(ingestJobId || '').trim()
  const normalizedScope = String(scope || '').trim().toUpperCase()
  if (cleanIngestJobId && normalizedScope !== 'ALL') {
    where.ingestJobItems = {
      some: {
        jobId: cleanIngestJobId,
      },
    }
  }

  const cleanColumnId = String(columnId || '').trim()
  if (cleanColumnId) {
    where.columnItems = {
      some: {
        columnId: cleanColumnId,
      },
    }
  }

  const [total, items] = await Promise.all([
    prisma.animeSubject.count({ where }),
    prisma.animeSubject.findMany({
      where,
      skip,
      take: safePageSize,
      orderBy: [{ updatedAt: 'desc' }],
      include: CONTENT_DETAIL_INCLUDE,
    }),
  ])

  const threshold = Number(minMatchScore)
  const mapped = items
    .map(mapContentItem)
    .filter((item) => {
      if (!Number.isFinite(threshold)) return true
      return item.bestMatchScore >= threshold
    })

  return {
    page: safePage,
    pageSize: safePageSize,
    total,
    pageCount: Math.max(1, Math.ceil(total / safePageSize)),
    items: mapped,
  }
}

async function getContentDetail(contentId = '') {
  const cleanId = String(contentId || '').trim()
  if (!cleanId) throw createHttpError(400, '内容 ID 不能为空')

  const item = await prisma.animeSubject.findUnique({
    where: { id: cleanId },
    include: CONTENT_DETAIL_INCLUDE,
  })

  if (!item) throw createHttpError(404, '内容不存在')
  return mapContentItem(item)
}

async function updateContent(contentId, payload, actorId = null) {
  const existing = await prisma.animeSubject.findUnique({ where: { id: contentId } })
  if (!existing) throw createHttpError(404, '内容不存在')

  const data = normalizeContentPayload(payload)
  if (data.workflowStatus === 'PUBLISHED' && !existing.publishedAt) {
    data.publishedAt = new Date()
  }

  const updated = await prisma.animeSubject.update({
    where: { id: contentId },
    data,
  })

  await writeAuditLog({
    userId: actorId,
    action: 'content.update',
    resource: 'anime_subject',
    resourceId: contentId,
    detail: data,
  })

  if (updated.workflowStatus === 'PUBLISHED' && updated.isFinished !== true) {
    enqueueContentFollowupByAnimeId(updated.id)
  }

  return updated
}

async function updateContentWorkflow(contentId, workflowStatus, actorId = null) {
  const status = String(workflowStatus || '').trim().toUpperCase()
  if (!['INGESTING', 'PENDING_REVIEW', 'PUBLISHED', 'BLOCKED'].includes(status)) {
    throw createHttpError(400, 'workflowStatus 不合法')
  }

  return updateContent(contentId, {
    workflowStatus: status,
  }, actorId)
}

async function batchUpdateContent(payload = {}, actorId = null) {
  const ids = Array.isArray(payload.ids)
    ? payload.ids.map((id) => String(id || '').trim()).filter(Boolean)
    : []

  if (!ids.length) {
    throw createHttpError(400, 'ids 不能为空')
  }

  const data = normalizeContentPayload(payload)
  if (!Object.keys(data).length) {
    throw createHttpError(400, '缺少可更新字段')
  }

  const result = await prisma.animeSubject.updateMany({
    where: { id: { in: ids } },
    data,
  })

  await writeAuditLog({
    userId: actorId,
    action: 'content.batch.update',
    resource: 'anime_subject',
    resourceId: '',
    detail: {
      ids,
      data,
      count: result.count,
    },
  })

  if (String(data.workflowStatus || '').trim().toUpperCase() === 'PUBLISHED') {
    const publishedRows = await prisma.animeSubject.findMany({
      where: {
        id: { in: ids },
        workflowStatus: 'PUBLISHED',
        isFinished: false,
      },
      select: { id: true },
    })
    enqueueContentFollowupByAnimeIds(publishedRows.map(item => item.id))
  }

  return {
    count: result.count,
  }
}

async function batchDeleteContent(idsInput = [], actorId = null) {
  const ids = Array.isArray(idsInput)
    ? idsInput.map(id => String(id || '').trim()).filter(Boolean)
    : []

  if (!ids.length) {
    throw createHttpError(400, 'ids 不能为空')
  }

  const existing = await prisma.animeSubject.findMany({
    where: { id: { in: ids } },
    select: { id: true },
  })
  const foundIds = existing.map(item => item.id)

  if (!foundIds.length) {
    return { count: 0, ids: [] }
  }

  const result = await prisma.animeSubject.deleteMany({
    where: { id: { in: foundIds } },
  })

  await writeAuditLog({
    userId: actorId,
    action: 'content.batch.delete',
    resource: 'anime_subject',
    resourceId: '',
    detail: {
      requestedCount: ids.length,
      deletedCount: result.count,
      ids: foundIds,
    },
  })

  return {
    count: result.count,
    ids: foundIds,
  }
}

async function listContentResourceRoutes(contentId = '') {
  const cleanContentId = String(contentId || '').trim()
  if (!cleanContentId) throw createHttpError(400, '内容 ID 不能为空')

  const anime = await prisma.animeSubject.findUnique({
    where: { id: cleanContentId },
    select: {
      id: true,
      title: true,
      hasResource: true,
      resourceStatus: true,
    },
  })

  if (!anime) throw createHttpError(404, '内容不存在')

  const [providerMatches, playSources, pendingCandidates] = await Promise.all([
    prisma.providerMatch.findMany({
      where: { animeId: cleanContentId },
      include: {
        api: {
          select: {
            id: true,
            name: true,
            enabled: true,
          },
        },
      },
      orderBy: [{ matchedAt: 'desc' }],
    }),
    prisma.playSource.findMany({
      where: { animeId: cleanContentId },
      orderBy: [{ sourceIndex: 'asc' }],
      include: {
        _count: {
          select: {
            episodes: true,
          },
        },
      },
    }),
    prisma.resourceCandidate.groupBy({
      by: ['apiId'],
      where: {
        animeId: cleanContentId,
        decision: 'PENDING_REVIEW',
      },
      _count: {
        _all: true,
      },
    }),
  ])

  const pendingMap = new Map(
    pendingCandidates
      .map((item) => [String(item.apiId || '').trim(), Number(item?._count?._all || 0)])
      .filter((item) => Boolean(item[0]))
  )

  const routeMap = new Map()

  function ensureRouteRow(routeKey, defaults = {}) {
    if (routeMap.has(routeKey)) return routeMap.get(routeKey)

    const row = {
      routeKey,
      apiId: '',
      apiName: '未知资源API',
      apiEnabled: false,
      vodId: '',
      score: 0,
      title: '',
      remarks: '',
      matchedAt: null,
      sourceCount: 0,
      episodeCount: 0,
      sourceNames: [],
      pendingCandidateCount: 0,
      ...defaults,
    }
    routeMap.set(routeKey, row)
    return row
  }

  providerMatches.forEach((match) => {
    const apiId = String(match.apiId || '').trim()
    if (!apiId) return
    const key = `api:${apiId}`
    const row = ensureRouteRow(key, {
      apiId,
      apiName: String(match?.api?.name || '').trim() || apiId,
      apiEnabled: match?.api?.enabled === true,
    })

    row.vodId = String(match.vodId || '').trim()
    row.score = Math.max(0, Number(match.score) || 0)
    row.title = String(match.title || '').trim()
    row.remarks = String(match.remarks || '').trim()
    row.matchedAt = match.matchedAt || null
    if (Number(match.sourceCount) > row.sourceCount) {
      row.sourceCount = Math.max(0, Number(match.sourceCount) || 0)
    }
  })

  playSources.forEach((source) => {
    const apiId = String(source.apiId || '').trim()
    const providerName = String(source.providerName || '').trim()
    const routeKey = apiId ? `api:${apiId}` : `provider:${providerName || source.id}`
    const row = ensureRouteRow(routeKey, {
      apiId,
      apiName: providerName || apiId || '未知资源API',
      apiEnabled: true,
    })

    const sourceName = String(source.name || '').trim()
    if (sourceName && !row.sourceNames.includes(sourceName) && row.sourceNames.length < 5) {
      row.sourceNames.push(sourceName)
    }

    if (!row.vodId) row.vodId = String(source.providerVodId || '').trim()
    row.sourceCount += 1
    row.episodeCount += Math.max(0, Number(source?._count?.episodes) || 0)
  })

  const rows = [...routeMap.values()]
    .map((row) => ({
      ...row,
      pendingCandidateCount: row.apiId ? (pendingMap.get(row.apiId) || 0) : 0,
    }))
    .sort((a, b) => {
      const scoreDiff = (b.score || 0) - (a.score || 0)
      if (scoreDiff !== 0) return scoreDiff

      const sourceDiff = (b.sourceCount || 0) - (a.sourceCount || 0)
      if (sourceDiff !== 0) return sourceDiff

      const aTime = a.matchedAt ? new Date(a.matchedAt).getTime() : 0
      const bTime = b.matchedAt ? new Date(b.matchedAt).getTime() : 0
      if (bTime !== aTime) return bTime - aTime

      return String(a.apiName || '').localeCompare(String(b.apiName || ''), 'zh-CN')
    })

  return {
    anime,
    items: rows,
  }
}

async function deleteContentResourceRoutesByApi(contentId = '', apiId = '', actorId = null) {
  const cleanContentId = String(contentId || '').trim()
  const cleanApiId = String(apiId || '').trim()

  if (!cleanContentId) throw createHttpError(400, '内容 ID 不能为空')
  if (!cleanApiId) throw createHttpError(400, '资源API ID 不能为空')

  const anime = await prisma.animeSubject.findUnique({
    where: { id: cleanContentId },
    select: {
      id: true,
      title: true,
    },
  })
  if (!anime) throw createHttpError(404, '内容不存在')

  const api = await prisma.resourceApi.findUnique({
    where: { id: cleanApiId },
    select: {
      id: true,
      name: true,
    },
  }).catch(() => null)

  const result = await prisma.$transaction(async (tx) => {
    const [
      sourceCount,
      episodeCount,
      providerMatchCount,
      candidateCount,
    ] = await Promise.all([
      tx.playSource.count({
        where: {
          animeId: cleanContentId,
          apiId: cleanApiId,
        },
      }),
      tx.playEpisode.count({
        where: {
          playSource: {
            animeId: cleanContentId,
            apiId: cleanApiId,
          },
        },
      }),
      tx.providerMatch.count({
        where: {
          animeId: cleanContentId,
          apiId: cleanApiId,
        },
      }),
      tx.resourceCandidate.count({
        where: {
          animeId: cleanContentId,
          apiId: cleanApiId,
        },
      }),
    ])

    if (sourceCount <= 0 && providerMatchCount <= 0 && candidateCount <= 0) {
      throw createHttpError(404, '该内容下未找到对应资源API路线')
    }

    const [
      deletedSources,
      deletedMatches,
      deletedCandidates,
    ] = await Promise.all([
      tx.playSource.deleteMany({
        where: {
          animeId: cleanContentId,
          apiId: cleanApiId,
        },
      }),
      tx.providerMatch.deleteMany({
        where: {
          animeId: cleanContentId,
          apiId: cleanApiId,
        },
      }),
      tx.resourceCandidate.deleteMany({
        where: {
          animeId: cleanContentId,
          apiId: cleanApiId,
        },
      }),
    ])

    const [remainingSourceCount, remainingPendingCount] = await Promise.all([
      tx.playSource.count({
        where: { animeId: cleanContentId },
      }),
      tx.resourceCandidate.count({
        where: {
          animeId: cleanContentId,
          decision: 'PENDING_REVIEW',
        },
      }),
    ])

    const nextHasResource = remainingSourceCount > 0
    const nextResourceStatus = nextHasResource
      ? 'READY'
      : remainingPendingCount > 0
        ? 'NEEDS_REVIEW'
        : 'NONE'

    await tx.animeSubject.update({
      where: { id: cleanContentId },
      data: {
        hasResource: nextHasResource,
        resourceStatus: nextResourceStatus,
        lastMatchAt: new Date(),
      },
    })

    return {
      deletedSourceCount: Number(deletedSources.count || 0),
      deletedEpisodeCount: Math.max(0, Number(episodeCount) || 0),
      deletedMatchCount: Number(deletedMatches.count || 0),
      deletedCandidateCount: Number(deletedCandidates.count || 0),
      hasResource: nextHasResource,
      resourceStatus: nextResourceStatus,
      remainingSourceCount,
    }
  })

  await writeAuditLog({
    userId: actorId,
    action: 'content.resource-route.delete',
    resource: 'anime_subject',
    resourceId: cleanContentId,
    detail: {
      animeId: cleanContentId,
      animeTitle: anime.title,
      apiId: cleanApiId,
      apiName: api?.name || cleanApiId,
      ...result,
    },
  })

  return {
    animeId: cleanContentId,
    animeTitle: anime.title,
    apiId: cleanApiId,
    apiName: api?.name || cleanApiId,
    ...result,
  }
}

function normalizeStopReason(value) {
  const message = String(value || '').trim()
  if (!message) return '管理员手动停止进行中的采集/检索任务'
  return message.slice(0, 300)
}

function getContentOpsGuardStatus() {
  return {
    dangerousResetEnabled: isDangerousContentResetEnabled(),
  }
}

async function stopActiveContentJobs({ actorId = null, reason = '', skipAudit = false } = {}) {
  const stopReason = normalizeStopReason(reason)
  const now = new Date()

  const [ingestJobs, matchJobs] = await Promise.all([
    prisma.contentIngestJob.findMany({
      where: { status: { in: ACTIVE_JOB_STATUSES } },
      select: { id: true },
    }),
    prisma.resourceMatchJob.findMany({
      where: { status: { in: ACTIVE_JOB_STATUSES } },
      select: { id: true },
    }),
  ])

  const ingestJobIds = ingestJobs.map(item => item.id)
  const matchJobIds = matchJobs.map(item => item.id)

  const [
    stoppedIngestItemsResult,
    stoppedIngestJobsResult,
    stoppedMatchItemsResult,
    stoppedMatchJobsResult,
  ] = await Promise.all([
    ingestJobIds.length
      ? prisma.contentIngestJobItem.updateMany({
          where: {
            jobId: { in: ingestJobIds },
            status: { in: ACTIVE_INGEST_ITEM_STATUSES },
          },
          data: {
            status: 'FAILED',
            result: 'NONE',
            processedAt: now,
            errorMessage: stopReason,
          },
        })
      : Promise.resolve({ count: 0 }),
    ingestJobIds.length
      ? prisma.contentIngestJob.updateMany({
          where: { id: { in: ingestJobIds } },
          data: {
            status: 'FAILED',
            startedAt: now,
            finishedAt: now,
          },
        })
      : Promise.resolve({ count: 0 }),
    matchJobIds.length
      ? prisma.resourceMatchJobItem.updateMany({
          where: {
            jobId: { in: matchJobIds },
            status: { in: ACTIVE_MATCH_ITEM_STATUSES },
          },
          data: {
            status: 'FAILED',
            processedAt: now,
            errorMessage: stopReason,
          },
        })
      : Promise.resolve({ count: 0 }),
    matchJobIds.length
      ? prisma.resourceMatchJob.updateMany({
          where: { id: { in: matchJobIds } },
          data: {
            status: 'FAILED',
            startedAt: now,
            finishedAt: now,
          },
        })
      : Promise.resolve({ count: 0 }),
  ])

  const summary = {
    stopReason,
    stoppedIngestJobs: Number(stoppedIngestJobsResult?.count || 0),
    stoppedIngestItems: Number(stoppedIngestItemsResult?.count || 0),
    stoppedMatchJobs: Number(stoppedMatchJobsResult?.count || 0),
    stoppedMatchItems: Number(stoppedMatchItemsResult?.count || 0),
  }

  if (!skipAudit) {
    await writeAuditLog({
      userId: actorId,
      action: 'content.jobs.stop.active',
      resource: 'content_task',
      resourceId: '',
      detail: summary,
    })
  }

  return summary
}

async function resetContentDomain({ confirmText = '', actorId = null } = {}) {
  if (String(confirmText || '').trim() !== 'CLEAR_CONTENT') {
    throw createHttpError(400, '确认词不正确，请输入 CLEAR_CONTENT')
  }

  if (!isDangerousContentResetEnabled()) {
    throw createHttpError(423, '危险操作已锁定，请确认测试通过后设置 CONTENT_RESET_ENABLED=true 并重启后端再执行')
  }

  const stopSummary = await stopActiveContentJobs({
    actorId,
    reason: '执行内容域清空，系统自动停止进行中的采集/检索任务',
    skipAudit: true,
  })

  const summary = await prisma.$transaction(async (tx) => {
    const [
      ingestJobCount,
      ingestItemCount,
      matchJobCount,
      matchItemCount,
      animeCount,
      candidateCount,
      providerMatchCount,
      sourceCount,
      episodeCount,
      columnItemCount,
    ] = await Promise.all([
      tx.contentIngestJob.count(),
      tx.contentIngestJobItem.count(),
      tx.resourceMatchJob.count(),
      tx.resourceMatchJobItem.count(),
      tx.animeSubject.count(),
      tx.resourceCandidate.count(),
      tx.providerMatch.count(),
      tx.playSource.count(),
      tx.playEpisode.count(),
      tx.columnItem.count(),
    ])

    await tx.playEpisode.deleteMany({})
    await tx.playSource.deleteMany({})
    await tx.resourceCandidate.deleteMany({})
    await tx.providerMatch.deleteMany({})
    await tx.resourceMatchJobItem.deleteMany({})
    await tx.resourceMatchJob.deleteMany({})
    await tx.contentIngestJobItem.deleteMany({})
    await tx.contentIngestJob.deleteMany({})
    await tx.columnItem.deleteMany({})
    await tx.animeSubject.deleteMany({})

    return {
      ingestJobCount,
      ingestItemCount,
      matchJobCount,
      matchItemCount,
      animeCount,
      candidateCount,
      providerMatchCount,
      sourceCount,
      episodeCount,
      columnItemCount,
    }
  })

  await writeAuditLog({
    userId: actorId,
    action: 'content.reset.all',
    resource: 'anime_subject',
    resourceId: '',
    detail: {
      ...summary,
      stopped: stopSummary,
    },
  })

  return {
    ...summary,
    stopped: stopSummary,
  }
}

module.exports = {
  ingestBangumiCatalog,
  listContent,
  getContentDetail,
  listContentResourceRoutes,
  deleteContentResourceRoutesByApi,
  updateContent,
  updateContentWorkflow,
  batchUpdateContent,
  batchDeleteContent,
  getContentOpsGuardStatus,
  stopActiveContentJobs,
  resetContentDomain,
}
