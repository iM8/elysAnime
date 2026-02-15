import { getAccessToken } from '../services/http'
import { saveWatchHistory, fetchWatchHistory, clearWatchHistoryApi } from '../services/authApi'

const STORAGE_KEY = 'af:player-progress:v1'
const MAX_HISTORY_ITEMS = 50

function isLoggedIn() {
  return !!getAccessToken()
}

function canUseStorage() {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
}

function parseStore(rawValue) {
  if (!rawValue) return {}

  try {
    const parsed = JSON.parse(rawValue)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch (_error) {
    return {}
  }
}

function readStore() {
  if (!canUseStorage()) return {}

  try {
    return parseStore(window.localStorage.getItem(STORAGE_KEY))
  } catch (_error) {
    return {}
  }
}

function writeStore(store) {
  if (!canUseStorage()) return

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store))
  } catch (_error) {
    // Ignore quota or security errors.
  }
}

function toEntryKey(provider, id) {
  const safeProvider = String(provider || '').trim()
  const safeId = String(id || '').trim()
  if (!safeProvider || !safeId) return ''
  return `${safeProvider}::${safeId}`
}

function parseNonNegativeInt(value) {
  const number = Number(value)
  if (!Number.isInteger(number) || number < 0) return null
  return number
}

function parsePositiveInt(value) {
  const number = Number(value)
  if (!Number.isInteger(number) || number <= 0) return null
  return number
}

function normalizeText(value) {
  const text = String(value || '').trim()
  return text ? text : ''
}

function parseEntryKey(entryKey) {
  const key = String(entryKey || '')
  const separatorIndex = key.indexOf('::')
  if (separatorIndex <= 0) return null

  const provider = key.slice(0, separatorIndex).trim()
  const id = key.slice(separatorIndex + 2).trim()
  if (!provider || !id) return null

  return { provider, id }
}

function createStorableEntry(entry) {
  const storable = {
    sourceIndex: entry.sourceIndex,
    episodeIndex: entry.episodeIndex,
    updatedAt: entry.updatedAt,
  }

  if (entry.title) storable.title = entry.title
  if (entry.cover) storable.cover = entry.cover
  if (entry.episodeTitle) storable.episodeTitle = entry.episodeTitle
  if (entry.lastEpisodeNumber) storable.lastEpisodeNumber = entry.lastEpisodeNumber

  return storable
}

function normalizeProgress(entry) {
  if (!entry || typeof entry !== 'object') return null

  const sourceIndex = parseNonNegativeInt(entry.sourceIndex)
  const episodeIndex = parseNonNegativeInt(entry.episodeIndex)
  if (sourceIndex === null || episodeIndex === null) return null

  const updatedAt = Number(entry.updatedAt)
  const title = normalizeText(entry.title)
  const cover = normalizeText(entry.cover)
  const episodeTitle = normalizeText(entry.episodeTitle)
  const lastEpisodeNumber = parsePositiveInt(entry.lastEpisodeNumber) ?? (episodeIndex + 1)

  return {
    sourceIndex,
    episodeIndex,
    updatedAt: Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : Date.now(),
    title,
    cover,
    episodeTitle,
    lastEpisodeNumber,
  }
}

function normalizeHistoryEntry(entryKey, entry) {
  const identity = parseEntryKey(entryKey)
  if (!identity) return null

  const normalized = normalizeProgress(entry)
  if (!normalized) return null

  return {
    provider: identity.provider,
    id: identity.id,
    ...normalized,
  }
}

function compactStore(store, maxItems = MAX_HISTORY_ITEMS) {
  const normalizedEntries = Object.entries(store)
    .map(([entryKey, entry]) => {
      const normalized = normalizeHistoryEntry(entryKey, entry)
      if (!normalized) return null
      return {
        entryKey,
        entry: normalized,
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.entry.updatedAt - a.entry.updatedAt)
    .slice(0, maxItems)

  return normalizedEntries.reduce((acc, item) => {
    acc[item.entryKey] = createStorableEntry(item.entry)
    return acc
  }, {})
}

function normalizeListLimit(limit) {
  const normalized = parsePositiveInt(limit)
  if (normalized === null) return MAX_HISTORY_ITEMS
  return Math.min(normalized, MAX_HISTORY_ITEMS)
}

export function loadPlayerProgress({ provider, id }) {
  const key = toEntryKey(provider, id)
  if (!key) return null

  const store = readStore()
  return normalizeProgress(store[key])
}

export function savePlayerProgress({
  provider,
  id,
  sourceIndex,
  episodeIndex,
  title,
  cover,
  episodeTitle,
  lastEpisodeNumber,
}) {
  const key = toEntryKey(provider, id)
  if (!key) return

  const normalizedSourceIndex = parseNonNegativeInt(sourceIndex)
  const normalizedEpisodeIndex = parseNonNegativeInt(episodeIndex)
  if (normalizedSourceIndex === null || normalizedEpisodeIndex === null) return

  const normalizedLastEpisodeNumber = parsePositiveInt(lastEpisodeNumber) ?? (normalizedEpisodeIndex + 1)

  // Always save to localStorage (as fallback / for immediate reads)
  const store = readStore()
  store[key] = {
    sourceIndex: normalizedSourceIndex,
    episodeIndex: normalizedEpisodeIndex,
    updatedAt: Date.now(),
    title: normalizeText(title),
    cover: normalizeText(cover),
    episodeTitle: normalizeText(episodeTitle),
    lastEpisodeNumber: normalizedLastEpisodeNumber,
  }

  writeStore(compactStore(store, MAX_HISTORY_ITEMS))

  // If logged in, also save to backend (fire-and-forget)
  if (isLoggedIn()) {
    saveWatchHistory({
      animeId: String(id || '').trim(),
      provider: String(provider || '').trim(),
      sourceIndex: normalizedSourceIndex,
      episodeIndex: normalizedEpisodeIndex,
      title: normalizeText(title),
      cover: normalizeText(cover),
      episodeTitle: normalizeText(episodeTitle),
      lastEpisodeNumber: normalizedLastEpisodeNumber,
    }).catch(() => {
      // Silently ignore backend save errors
    })
  }
}

export function listPlayerProgress({ limit } = {}) {
  const normalizedLimit = normalizeListLimit(limit)

  return Object.entries(readStore())
    .map(([entryKey, entry]) => normalizeHistoryEntry(entryKey, entry))
    .filter(Boolean)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, normalizedLimit)
}

export async function listPlayerProgressAsync({ page = 1, pageSize = 20 } = {}) {
  if (!isLoggedIn()) {
    const items = listPlayerProgress({ limit: pageSize })
    return {
      page: 1,
      pageSize,
      total: items.length,
      pageCount: 1,
      items,
    }
  }

  try {
    const data = await fetchWatchHistory({ page, pageSize })
    return {
      page: data.page,
      pageSize: data.pageSize,
      total: data.total,
      pageCount: data.pageCount,
      items: data.items.map((item) => ({
        provider: item.provider,
        id: item.animeId,
        sourceIndex: item.sourceIndex,
        episodeIndex: item.episodeIndex,
        title: item.title,
        cover: item.cover,
        episodeTitle: item.episodeTitle,
        lastEpisodeNumber: item.lastEpisodeNumber,
        updatedAt: new Date(item.updatedAt).getTime(),
      })),
    }
  } catch (_error) {
    const items = listPlayerProgress({ limit: pageSize })
    return {
      page: 1,
      pageSize,
      total: items.length,
      pageCount: 1,
      items,
    }
  }
}

export async function clearPlayerProgressAsync() {
  // Always clear localStorage
  if (canUseStorage()) {
    try {
      window.localStorage.removeItem(STORAGE_KEY)
    } catch (_error) {
      // Ignore
    }
  }

  // If logged in, also clear backend
  if (isLoggedIn()) {
    try {
      await clearWatchHistoryApi()
    } catch (_error) {
      // Silently ignore
    }
  }
}

export function clearPlayerProgress() {
  if (!canUseStorage()) return

  try {
    window.localStorage.removeItem(STORAGE_KEY)
  } catch (_error) {
    // Ignore quota or security errors.
  }
}
