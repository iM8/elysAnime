const axios = require('axios')
const { appConfig } = require('./config')
const { getProviderOrThrow } = require('./providerService')

const matchCache = new Map()
const MATCH_CACHE_TTL = 10 * 60 * 1000 // 10 minutes

function getCached(key) {
    const entry = matchCache.get(key)
    if (entry && entry.expireAt > Date.now()) return entry.value
    return null
}

function setCache(key, value) {
    matchCache.set(key, { value, expireAt: Date.now() + MATCH_CACHE_TTL })
}

/**
 * Normalize a title for comparison
 */
function normalizeTitle(title) {
    if (!title) return ''
    return title
        .toLowerCase()
        .replace(/[\s\-_·・:：!！?？。、，,.;；(（)）\[\]【】「」『』""''"/～~]/g, '')
        .trim()
}

/**
 * Extract CJK ideograph (kanji/hanzi) characters only
 */
function extractKanji(str) {
    if (!str) return ''
    return str.replace(/[^\u4e00-\u9fff\u3400-\u4dbf]/g, '')
}

/**
 * Remove season/sequel suffixes like 第2期, 2nd Season, Season 2, 第二季 etc.
 */
function removeSeasonSuffix(title) {
    if (!title) return ''
    return title
        .replace(/\s*(第[0-9一二三四五六七八九十]+[期季]|[0-9]+nd|[0-9]+rd|[0-9]+th|[0-9]+st)\s*/gi, '')
        .replace(/\s*(season\s*\d+|\d+\s*season)/gi, '')
        .replace(/\s*第?\d+期?\s*$/g, '')
        .trim()
}

/**
 * Build a list of search keywords to try, in priority order
 */
function buildSearchKeywords(jikanItem) {
    const keywords = []
    const seen = new Set()

    function add(kw) {
        const trimmed = (kw || '').trim()
        if (trimmed && trimmed.length >= 2 && !seen.has(trimmed)) {
            seen.add(trimmed)
            keywords.push(trimmed)
        }
    }

    // 1. Full Japanese title
    add(jikanItem.titleJa)

    // 2. Kanji-only from Japanese title (shared CJK chars with Chinese)
    const kanji = extractKanji(jikanItem.titleJa)
    add(kanji)

    // 3. Kanji without season suffix
    const kanjiBase = extractKanji(removeSeasonSuffix(jikanItem.titleJa))
    add(kanjiBase)

    // 4. English title
    add(jikanItem.titleEn)

    // 5. English title without season suffix
    add(removeSeasonSuffix(jikanItem.titleEn))

    // 6. Default/romaji title
    if (jikanItem.title !== jikanItem.titleJa && jikanItem.title !== jikanItem.titleEn) {
        add(jikanItem.title)
        add(removeSeasonSuffix(jikanItem.title))
    }

    return keywords
}

/**
 * Score how well a provider result matches the Jikan item.
 * Higher score = better match. Returns 0 if no match.
 */
function matchScore(jikanItem, providerItem) {
    const pName = providerItem.vod_name || ''
    const pNameNorm = normalizeTitle(pName)
    const pKanji = extractKanji(pName)

    const titles = [jikanItem.titleJa, jikanItem.title, jikanItem.titleEn].filter(Boolean)
    let best = 0

    for (const title of titles) {
        const tNorm = normalizeTitle(title)
        const tKanji = extractKanji(title)

        // Exact (normalized) match - highest score
        if (tNorm && pNameNorm && tNorm === pNameNorm) {
            best = Math.max(best, 100)
            continue
        }

        // Provider name contains full title or vice versa
        if (tNorm && pNameNorm) {
            if (pNameNorm.includes(tNorm) || tNorm.includes(pNameNorm)) {
                best = Math.max(best, 80)
                continue
            }
        }

        // Kanji overlap: provider name contains all kanji from the title
        if (tKanji && pKanji && tKanji.length >= 2) {
            if (pKanji.includes(tKanji)) {
                best = Math.max(best, 70)
                continue
            }
            if (tKanji.includes(pKanji) && pKanji.length >= 2) {
                best = Math.max(best, 60)
                continue
            }
        }

        // Base kanji (without season suffix) overlap
        const tBaseKanji = extractKanji(removeSeasonSuffix(title))
        const pBaseKanji = extractKanji(removeSeasonSuffix(pName))
        if (tBaseKanji && pBaseKanji && tBaseKanji.length >= 2) {
            if (pBaseKanji.includes(tBaseKanji) || tBaseKanji.includes(pBaseKanji)) {
                best = Math.max(best, 55)
                continue
            }
        }
    }

    // Prefer anime-typed results
    if (best > 0 && providerItem.type_name && /动漫|番剧|日韩/.test(providerItem.type_name)) {
        best += 10
    }

    return best
}

/**
 * Search a MacCMS provider for a matching anime
 */
async function searchProvider(provider, keyword) {
    if (!keyword) return []
    try {
        const response = await axios.get(provider.baseUrl, {
            params: { ac: 'detail', wd: keyword },
            timeout: appConfig.requestTimeout,
            headers: {
                'User-Agent':
                    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
                Referer: provider.baseUrl,
                Origin: new URL(provider.baseUrl).origin,
            },
        })
        return response.data?.list || []
    } catch {
        return []
    }
}

/**
 * Match a single Jikan item to a provider's catalog.
 * Tries multiple search keywords and uses scoring to find the best match.
 */
async function matchToProvider(jikanItem, provider) {
    const cacheKey = `match:${provider.id}:${jikanItem.malId}`
    const cached = getCached(cacheKey)
    if (cached) return cached

    const keywords = buildSearchKeywords(jikanItem)
    let bestMatch = null
    let bestScore = 0

    for (const keyword of keywords) {
        const results = await searchProvider(provider, keyword)
        if (!results || results.length === 0) continue

        for (const r of results) {
            const score = matchScore(jikanItem, r)
            if (score > bestScore) {
                bestScore = score
                bestMatch = r
            }
        }

        // If we found a very good match, stop searching
        if (bestScore >= 70) break

        // Small delay between provider requests
        await new Promise(resolve => setTimeout(resolve, 100))
    }

    // Minimum threshold for a match
    if (bestScore < 40) bestMatch = null

    const result = {
        malId: jikanItem.malId,
        title: jikanItem.titleJa || jikanItem.title,
        titleJa: jikanItem.titleJa,
        titleOriginal: jikanItem.title,
        cover: jikanItem.cover,
        score: jikanItem.score,
        broadcast: jikanItem.broadcast,
        genres: jikanItem.genres,
        synopsis: jikanItem.synopsis,
        type: jikanItem.type,
        episodes: jikanItem.episodes,
        airing: jikanItem.airing,
        season: jikanItem.season,
        year: jikanItem.year,
        hasResource: !!bestMatch,
        id: bestMatch ? String(bestMatch.vod_id) : null,
        remarks: bestMatch ? (bestMatch.vod_remarks || '') : '',
        updateTime: bestMatch ? (bestMatch.vod_time || '') : '',
        typeName: bestMatch ? (bestMatch.type_name || '') : '',
    }

    setCache(cacheKey, result)
    return result
}

/**
 * Batch match multiple Jikan items to a provider
 */
async function batchMatch(jikanItems, providerId) {
    const provider = getProviderOrThrow(providerId)
    const results = []

    for (const item of jikanItems) {
        const matched = await matchToProvider(item, provider)
        results.push(matched)
    }

    return results
}

module.exports = {
    matchToProvider,
    batchMatch,
}
