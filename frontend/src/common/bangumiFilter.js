import { inferEpisodeStatus } from './episodeInfo'

export const bangumiRegionTabs = [
  { key: 'all', label: '全部' },
  { key: 'jp', label: '日漫' },
  { key: 'cn', label: '国漫' },
  { key: 'other', label: '其他' },
]

export const bangumiStatusTabs = [
  { key: 'all', label: '全部' },
  { key: 'ongoing', label: '连载中' },
  { key: 'finished', label: '已完结' },
]

const JAPAN_KEYWORDS = ['日本', '日漫', 'japan', 'japanese', 'nihon', 'nippon']
const CHINA_KEYWORDS = ['中国', '国漫', '国产', '国创', '大陆', '内地', '中华', 'china', 'chinese']
const OTHER_REGION_KEYWORDS = ['欧美', '美漫', '美国', '英国', '法国', '欧洲', 'western', 'usa', 'british']
const MOVIE_TYPE_KEYWORDS = ['剧场版', '电影', 'movie', 'film', 'theatrical', 'cinema']
const KANA_REGEX = /[\u3040-\u30ff\u31f0-\u31ff\uff66-\uff9f]/
const HANGUL_REGEX = /[\uac00-\ud7af]/
const CJK_REGEX = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/
const LATIN_REGEX = /[a-z]/

function normalizeText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .trim()
}

function includesKeyword(source, keywords) {
  return keywords.some((keyword) => source.includes(keyword))
}

function buildSourceText(item) {
  const genres = Array.isArray(item?.genres) ? item.genres : []
  const values = [
    item?.area,
    item?.typeName,
    item?.title,
    item?.originalTitle,
    ...genres,
  ]
  return normalizeText(values.filter(Boolean).join('|'))
}

function resolveRegionFromArea(area) {
  const normalizedArea = normalizeText(area)
  if (!normalizedArea) return ''
  if (includesKeyword(normalizedArea, CHINA_KEYWORDS)) return 'cn'
  if (includesKeyword(normalizedArea, JAPAN_KEYWORDS)) return 'jp'
  return 'other'
}

function hasKana(text) {
  return KANA_REGEX.test(String(text || ''))
}

function hasHangul(text) {
  return HANGUL_REGEX.test(String(text || ''))
}

function hasCjk(text) {
  return CJK_REGEX.test(String(text || ''))
}

function hasLatin(text) {
  return LATIN_REGEX.test(normalizeText(text))
}

export function resolveBangumiRegion(item) {
  const title = String(item?.title || '').trim()
  const originalTitle = String(item?.originalTitle || '').trim()
  const sourceText = buildSourceText(item)
  const areaRegion = resolveRegionFromArea(item?.area)

  if (!sourceText) return 'other'
  if (areaRegion) return areaRegion
  if (includesKeyword(sourceText, CHINA_KEYWORDS)) return 'cn'
  if (includesKeyword(sourceText, JAPAN_KEYWORDS)) return 'jp'
  if (includesKeyword(sourceText, OTHER_REGION_KEYWORDS)) return 'other'

  // Bangumi calendar commonly omits region tags. Use original title script as fallback.
  if (hasKana(originalTitle)) return 'jp'
  if (hasHangul(originalTitle)) return 'other'

  const originalHasCjk = hasCjk(originalTitle)
  if (originalHasCjk) {
    // Same Chinese title/original title usually indicates domestic animation.
    if (!title || originalTitle === title) return 'cn'
    return 'jp'
  }

  if (hasLatin(originalTitle)) {
    // Many Japanese entries have latinized original title but Chinese localized title.
    if (hasCjk(title) && title !== originalTitle) return 'jp'
    return 'other'
  }

  if (hasCjk(title)) return 'cn'
  return 'other'
}

export function isBangumiMovieEntry(item) {
  const sourceText = normalizeText([
    item?.typeName,
    item?.type,
    ...(Array.isArray(item?.genres) ? item.genres : []),
  ].filter(Boolean).join('|'))

  if (!sourceText) return false
  return includesKeyword(sourceText, MOVIE_TYPE_KEYWORDS)
}

export function matchBangumiRegion(item, filterKey = 'all') {
  if (filterKey === 'all') return true
  return resolveBangumiRegion(item) === filterKey
}

export function resolveBangumiStatus(item) {
  const status = inferEpisodeStatus(item)
  if (status === 'finished') return 'finished'
  return 'ongoing'
}

export function matchBangumiStatus(item, filterKey = 'ongoing') {
  if (filterKey === 'all') return true
  return resolveBangumiStatus(item) === filterKey
}
