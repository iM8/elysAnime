const { prisma } = require('../../db/prisma')
const { getBangumiSubjectDetail } = require('../../bangumiService')

function parseEnvBoolean(value, fallback = false) {
  const text = String(value ?? '').trim().toLowerCase()
  if (!text) return fallback
  return ['1', 'true', 'yes', 'on'].includes(text)
}

function toSafeErrorMessage(error) {
  const message = String(error?.message || '').trim()
  if (!message) return '同步失败'
  return message.length > 500 ? `${message.slice(0, 500)}...` : message
}

function toDateOrNull(value) {
  const text = String(value || '').trim()
  if (!text) return null

  const timestamp = Date.parse(text)
  if (!Number.isFinite(timestamp)) return null
  return new Date(timestamp)
}

function normalizeText(value) {
  return String(value || '').trim()
}

function parseBangumiId(value) {
  return String(value || '').trim().replace(/^bgm-/i, '')
}

function hasDatabaseConfigured() {
  return Boolean(String(process.env.DATABASE_URL || '').trim())
}

function toPositiveInt(value, fallback, { min = 1, max = 1000 } = {}) {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.max(min, Math.min(max, Math.floor(num)))
}

function toPositiveMinutes(value, fallbackMinutes) {
  const safeMinutes = toPositiveInt(value, fallbackMinutes, { min: 1, max: 24 * 60 })
  return safeMinutes * 60 * 1000
}

const FOLLOWUP_ENABLED = parseEnvBoolean(process.env.CONTENT_FOLLOWUP_ENABLED, true)
const FOLLOWUP_INTERVAL_MS = toPositiveMinutes(process.env.CONTENT_FOLLOWUP_INTERVAL_MINUTES, 60)
const FOLLOWUP_BATCH_SIZE = toPositiveInt(process.env.CONTENT_FOLLOWUP_BATCH_SIZE, 40, { min: 1, max: 200 })
const FOLLOWUP_CONCURRENCY = toPositiveInt(process.env.CONTENT_FOLLOWUP_CONCURRENCY, 3, { min: 1, max: 8 })
const FOLLOWUP_MIN_SYNC_INTERVAL_MS = toPositiveMinutes(process.env.CONTENT_FOLLOWUP_MIN_SYNC_INTERVAL_MINUTES, 180)

const PENDING_IDS_MAX = 10000
const CIRCUIT_BREAKER_THRESHOLD = 5
const CIRCUIT_BREAKER_PAUSE_MS = 30 * 60 * 1000 // 30 minutes

const followupState = {
  processing: false,
  pendingAnimeIds: new Set(),
  timer: null,
  lastRunAt: null,
  lastSummary: null,
  consecutiveFailures: 0,
  circuitBreakerUntil: null,
}

function valuesEqual(current, next) {
  if (current instanceof Date || next instanceof Date) {
    const currentTs = current instanceof Date ? current.getTime() : Date.parse(String(current || ''))
    const nextTs = next instanceof Date ? next.getTime() : Date.parse(String(next || ''))
    return Number.isFinite(currentTs) && Number.isFinite(nextTs) && currentTs === nextTs
  }

  if (Array.isArray(current) || Array.isArray(next) || (current && typeof current === 'object') || (next && typeof next === 'object')) {
    return JSON.stringify(current ?? null) === JSON.stringify(next ?? null)
  }

  return current === next
}

function setIfChanged(target, key, currentValue, nextValue) {
  if (!valuesEqual(currentValue, nextValue)) {
    target[key] = nextValue
  }
}

function pickNonEmpty(nextValue, fallbackValue) {
  const cleanNext = normalizeText(nextValue)
  if (cleanNext) return cleanNext
  return normalizeText(fallbackValue)
}

function buildFollowupPatch(anime, detail = {}) {
  const patch = {}

  const currentEpisodes = Math.max(0, Number(anime?.episodes) || 0)
  const currentTotalEpisodes = Math.max(0, Number(anime?.totalEpisodes) || 0)
  const detailEpisodes = Math.max(0, Number(detail?.episodes) || 0)
  const detailTotalEpisodes = Math.max(0, Number(detail?.totalEpisodes || detail?.episodes) || 0)
  const nextEpisodes = detailEpisodes > 0 ? detailEpisodes : currentEpisodes
  let nextTotalEpisodes = detailTotalEpisodes > 0 ? detailTotalEpisodes : currentTotalEpisodes
  if (nextEpisodes > 0 && nextTotalEpisodes > 0 && nextEpisodes > nextTotalEpisodes) {
    nextTotalEpisodes = nextEpisodes
  }

  const nextIsFinished =
    detail?.isFinished === true
    || anime?.isFinished === true
    || (nextTotalEpisodes > 0 && nextEpisodes >= nextTotalEpisodes && nextEpisodes > 0)

  setIfChanged(patch, 'episodes', currentEpisodes, nextEpisodes)
  setIfChanged(patch, 'totalEpisodes', currentTotalEpisodes, nextTotalEpisodes)
  setIfChanged(patch, 'isFinished', anime?.isFinished === true, nextIsFinished)

  const nextUpdateTime = toDateOrNull(detail?.updateTime) || anime?.updateTime || null
  setIfChanged(patch, 'updateTime', anime?.updateTime || null, nextUpdateTime)

  const detailRemarks = normalizeText(detail?.remarks)
  const currentRemarks = normalizeText(anime?.remarks)
  const shouldKeepCurrentRemarks =
    detailEpisodes <= 0
    && currentEpisodes > 0
    && /更新中/i.test(detailRemarks)
    && currentRemarks
  const nextRemarks = shouldKeepCurrentRemarks
    ? currentRemarks
    : pickNonEmpty(detailRemarks, currentRemarks)
  const nextScore = pickNonEmpty(detail?.score, anime?.score)
  const nextYear = pickNonEmpty(detail?.year, anime?.year)
  const nextTypeName = pickNonEmpty(anime?.typeName, detail?.typeName)
  const nextPlatform = pickNonEmpty(anime?.platform, detail?.platform)
  const nextArea = pickNonEmpty(anime?.area, detail?.area)
  const nextCover = pickNonEmpty(anime?.cover, detail?.cover)
  const nextSummary = pickNonEmpty(anime?.summary, detail?.summary)
  const nextContent = pickNonEmpty(anime?.content, detail?.content)
  const nextActor = pickNonEmpty(anime?.actor, detail?.actor)
  const nextDirector = pickNonEmpty(anime?.director, detail?.director)

  setIfChanged(patch, 'remarks', normalizeText(anime?.remarks), nextRemarks)
  setIfChanged(patch, 'score', normalizeText(anime?.score), nextScore)
  setIfChanged(patch, 'year', normalizeText(anime?.year), nextYear)
  setIfChanged(patch, 'typeName', normalizeText(anime?.typeName), nextTypeName)
  setIfChanged(patch, 'platform', normalizeText(anime?.platform), nextPlatform)
  setIfChanged(patch, 'area', normalizeText(anime?.area), nextArea)
  setIfChanged(patch, 'cover', normalizeText(anime?.cover), nextCover)
  setIfChanged(patch, 'summary', normalizeText(anime?.summary), nextSummary)
  setIfChanged(patch, 'content', normalizeText(anime?.content), nextContent)
  setIfChanged(patch, 'actor', normalizeText(anime?.actor), nextActor)
  setIfChanged(patch, 'director', normalizeText(anime?.director), nextDirector)

  const currentRank = Math.max(0, Number(anime?.rank) || 0)
  const currentViews = Math.max(0, Number(anime?.views) || 0)
  const incomingRank = Math.max(0, Number(detail?.rank) || 0)
  const incomingViews = Math.max(0, Number(detail?.views) || 0)
  const nextRank = incomingRank > 0 ? incomingRank : currentRank
  const nextViews = Math.max(currentViews, incomingViews)

  setIfChanged(patch, 'rank', currentRank, nextRank)
  setIfChanged(patch, 'views', currentViews, nextViews)

  if (Array.isArray(detail?.genres) && detail.genres.length) {
    setIfChanged(patch, 'genres', anime?.genres ?? null, detail.genres)
  }

  return patch
}

async function mapWithConcurrency(items, limit, mapper) {
  const safeLimit = Math.max(1, Math.floor(limit))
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

  const workers = Array.from({ length: Math.min(safeLimit, items.length) }, () => runWorker())
  await Promise.all(workers)
  return results
}

async function loadScheduledAnimeRows(limit) {
  const where = {
    workflowStatus: 'PUBLISHED',
    isFinished: false,
  }

  if (FOLLOWUP_MIN_SYNC_INTERVAL_MS > 0) {
    where.updatedAt = {
      lte: new Date(Date.now() - FOLLOWUP_MIN_SYNC_INTERVAL_MS),
    }
  }

  return prisma.animeSubject.findMany({
    where,
    orderBy: { updatedAt: 'asc' },
    take: limit,
    select: {
      id: true,
      bangumiId: true,
      episodes: true,
      totalEpisodes: true,
      isFinished: true,
      updateTime: true,
      remarks: true,
      score: true,
      rank: true,
      views: true,
      year: true,
      typeName: true,
      platform: true,
      area: true,
      cover: true,
      genres: true,
      summary: true,
      content: true,
      actor: true,
      director: true,
    },
  })
}

async function loadAnimeRowsByIds(ids = []) {
  if (!ids.length) return []
  return prisma.animeSubject.findMany({
    where: {
      id: { in: ids },
      workflowStatus: 'PUBLISHED',
      isFinished: false,
    },
    select: {
      id: true,
      bangumiId: true,
      episodes: true,
      totalEpisodes: true,
      isFinished: true,
      updateTime: true,
      remarks: true,
      score: true,
      rank: true,
      views: true,
      year: true,
      typeName: true,
      platform: true,
      area: true,
      cover: true,
      genres: true,
      summary: true,
      content: true,
      actor: true,
      director: true,
    },
  })
}

function summarizeResult(summary = {}) {
  return [
    `scope=${summary.scope || '-'}`,
    `picked=${summary.pickedCount || 0}`,
    `updated=${summary.updatedCount || 0}`,
    `unchanged=${summary.unchangedCount || 0}`,
    `finished=${summary.finishedCount || 0}`,
    `failed=${summary.failedCount || 0}`,
  ].join(' ')
}

async function syncAnimeRows(rows = [], scope = 'scheduled') {
  const summary = {
    scope,
    pickedCount: rows.length,
    updatedCount: 0,
    unchangedCount: 0,
    finishedCount: 0,
    failedCount: 0,
    failedItems: [],
  }

  if (!rows.length) return summary

  await mapWithConcurrency(rows, FOLLOWUP_CONCURRENCY, async (anime) => {
    const cleanBangumiId = parseBangumiId(anime?.bangumiId)
    if (!/^\d+$/.test(cleanBangumiId)) {
      summary.unchangedCount += 1
      return
    }

    try {
      const detail = await getBangumiSubjectDetail(cleanBangumiId)
      const patch = buildFollowupPatch(anime, detail)
      const patchKeys = Object.keys(patch)

      if (!patchKeys.length) {
        summary.unchangedCount += 1
        return
      }

      await prisma.animeSubject.update({
        where: { id: anime.id },
        data: patch,
        select: { id: true },
      })

      summary.updatedCount += 1
      if (anime.isFinished !== true && patch.isFinished === true) {
        summary.finishedCount += 1
      }
    } catch (error) {
      summary.failedCount += 1
      summary.failedItems.push({
        id: anime.id,
        bangumiId: cleanBangumiId || anime?.bangumiId || '',
        message: toSafeErrorMessage(error),
      })
    }
  })

  return summary
}

function takePendingAnimeIds(limit = FOLLOWUP_BATCH_SIZE) {
  const ids = []
  for (const id of followupState.pendingAnimeIds) {
    ids.push(id)
    followupState.pendingAnimeIds.delete(id)
    if (ids.length >= limit) break
  }
  return ids
}

function scheduleQueuedDrain() {
  setImmediate(() => {
    runQueuedFollowup().catch((error) => {
      console.error('[ContentFollowup] queued run failed:', toSafeErrorMessage(error))
    })
  })
}

async function runWithLock(task) {
  if (followupState.processing) {
    return {
      skipped: true,
      reason: 'busy',
    }
  }

  followupState.processing = true
  try {
    try {
      await prisma.$queryRaw`SELECT 1`
    } catch (_error) {
      return {
        skipped: true,
        reason: 'db_unavailable',
      }
    }
    return await task()
  } finally {
    followupState.processing = false
    if (followupState.pendingAnimeIds.size > 0) {
      scheduleQueuedDrain()
    }
  }
}

async function runScheduledFollowup() {
  if (!FOLLOWUP_ENABLED || !hasDatabaseConfigured()) {
    return {
      skipped: true,
      reason: 'disabled',
    }
  }

  return runWithLock(async () => {
    const rows = await loadScheduledAnimeRows(FOLLOWUP_BATCH_SIZE)
    const summary = await syncAnimeRows(rows, 'scheduled')
    followupState.lastRunAt = new Date()
    followupState.lastSummary = summary
    if (summary.pickedCount > 0) {
      console.log('[ContentFollowup]', summarizeResult(summary))
    }
    return summary
  })
}

async function runQueuedFollowup() {
  if (!FOLLOWUP_ENABLED || !hasDatabaseConfigured()) {
    return {
      skipped: true,
      reason: 'disabled',
    }
  }

  return runWithLock(async () => {
    const queuedIds = takePendingAnimeIds(FOLLOWUP_BATCH_SIZE)
    if (!queuedIds.length) {
      return {
        scope: 'event',
        pickedCount: 0,
        updatedCount: 0,
        unchangedCount: 0,
        finishedCount: 0,
        failedCount: 0,
        failedItems: [],
      }
    }

    const rows = await loadAnimeRowsByIds(queuedIds)
    const summary = await syncAnimeRows(rows, 'event')
    followupState.lastRunAt = new Date()
    followupState.lastSummary = summary
    if (summary.pickedCount > 0) {
      console.log('[ContentFollowup]', summarizeResult(summary))
    }
    return summary
  })
}

function normalizeAnimeIds(ids = []) {
  const list = Array.isArray(ids) ? ids : [ids]
  const unique = new Set()
  list.forEach((id) => {
    const clean = String(id || '').trim()
    if (!clean) return
    unique.add(clean)
  })
  return [...unique]
}

function enqueueContentFollowupByAnimeIds(ids = []) {
  if (!FOLLOWUP_ENABLED) return 0
  const normalized = normalizeAnimeIds(ids)
  if (followupState.pendingAnimeIds.size >= PENDING_IDS_MAX) {
    console.warn(`[ContentFollowup] pendingAnimeIds at cap (${PENDING_IDS_MAX}), skipping ${normalized.length} new ids`)
    return 0
  }
  const remaining = PENDING_IDS_MAX - followupState.pendingAnimeIds.size
  const toAdd = normalized.slice(0, remaining)
  toAdd.forEach((id) => followupState.pendingAnimeIds.add(id))
  if (toAdd.length) scheduleQueuedDrain()
  if (toAdd.length < normalized.length) {
    console.warn(`[ContentFollowup] pendingAnimeIds cap reached, added ${toAdd.length}/${normalized.length}`)
  }
  return toAdd.length
}

function enqueueContentFollowupByAnimeId(id) {
  return enqueueContentFollowupByAnimeIds([id])
}

async function runContentFollowupNow({ ids = [], limit = FOLLOWUP_BATCH_SIZE } = {}) {
  if (!FOLLOWUP_ENABLED || !hasDatabaseConfigured()) {
    return {
      skipped: true,
      reason: 'disabled',
    }
  }

  const normalizedIds = normalizeAnimeIds(ids)
  if (normalizedIds.length) {
    const maxIds = Math.max(1, Math.min(200, Number(limit) || FOLLOWUP_BATCH_SIZE))
    return runWithLock(async () => {
      const pickedIds = normalizedIds.slice(0, maxIds)
      const rows = await loadAnimeRowsByIds(pickedIds)
      const summary = await syncAnimeRows(rows, 'manual')
      followupState.lastRunAt = new Date()
      followupState.lastSummary = summary
      return summary
    })
  }

  const safeLimit = Math.max(1, Math.min(200, Number(limit) || FOLLOWUP_BATCH_SIZE))
  return runWithLock(async () => {
    const rows = await loadScheduledAnimeRows(safeLimit)
    const summary = await syncAnimeRows(rows, 'manual')
    followupState.lastRunAt = new Date()
    followupState.lastSummary = summary
    return summary
  })
}

function getContentFollowupStatus() {
  const circuitBreakerActive = isCircuitBreakerOpen()
  return {
    enabled: FOLLOWUP_ENABLED,
    processing: followupState.processing,
    pendingCount: followupState.pendingAnimeIds.size,
    pendingMax: PENDING_IDS_MAX,
    lastRunAt: followupState.lastRunAt,
    lastSummary: followupState.lastSummary,
    consecutiveFailures: followupState.consecutiveFailures,
    circuitBreakerActive,
    circuitBreakerUntil: followupState.circuitBreakerUntil
      ? new Date(followupState.circuitBreakerUntil).toISOString()
      : null,
    config: {
      intervalMinutes: Math.floor(FOLLOWUP_INTERVAL_MS / 60000),
      batchSize: FOLLOWUP_BATCH_SIZE,
      concurrency: FOLLOWUP_CONCURRENCY,
      minSyncIntervalMinutes: Math.floor(FOLLOWUP_MIN_SYNC_INTERVAL_MS / 60000),
    },
  }
}

function handleFollowupSuccess() {
  followupState.consecutiveFailures = 0
  followupState.circuitBreakerUntil = null
}

function handleFollowupFailure(error) {
  followupState.consecutiveFailures += 1
  console.error('[ContentFollowup] scheduled run failed:', toSafeErrorMessage(error))
  if (followupState.consecutiveFailures >= CIRCUIT_BREAKER_THRESHOLD) {
    followupState.circuitBreakerUntil = Date.now() + CIRCUIT_BREAKER_PAUSE_MS
    console.warn(`[ContentFollowup] circuit breaker tripped after ${followupState.consecutiveFailures} failures, pausing for 30 minutes`)
  }
}

function isCircuitBreakerOpen() {
  if (!followupState.circuitBreakerUntil) return false
  if (Date.now() >= followupState.circuitBreakerUntil) {
    followupState.circuitBreakerUntil = null
    followupState.consecutiveFailures = 0
    console.log('[ContentFollowup] circuit breaker reset, resuming')
    return false
  }
  return true
}

function scheduleContentFollowup() {
  if (!FOLLOWUP_ENABLED || !hasDatabaseConfigured()) return
  if (followupState.timer) return

  setImmediate(() => {
    runScheduledFollowup()
      .then(handleFollowupSuccess)
      .catch((error) => {
        console.error('[ContentFollowup] startup run failed:', toSafeErrorMessage(error))
      })
  })

  followupState.timer = setInterval(() => {
    if (isCircuitBreakerOpen()) return
    runScheduledFollowup()
      .then(handleFollowupSuccess)
      .catch(handleFollowupFailure)
  }, FOLLOWUP_INTERVAL_MS)

  if (typeof followupState.timer.unref === 'function') {
    followupState.timer.unref()
  }
}

module.exports = {
  scheduleContentFollowup,
  enqueueContentFollowupByAnimeId,
  enqueueContentFollowupByAnimeIds,
  runContentFollowupNow,
  getContentFollowupStatus,
}
