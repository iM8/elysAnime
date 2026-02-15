const axios = require('axios')
const { appConfig } = require('./config')

const JIKAN_BASE = 'https://api.jikan.moe/v4'
const JIKAN_CACHE_TTL = 10 * 60 * 1000 // 10 minutes
const cache = new Map()

function getCached(key) {
    const entry = cache.get(key)
    if (entry && entry.expireAt > Date.now()) return entry.value
    return null
}

function setCache(key, value) {
    cache.set(key, { value, expireAt: Date.now() + JIKAN_CACHE_TTL })
}

/**
 * Normalize a Jikan anime object into our internal format
 */
function normalizeJikanItem(anime) {
    return {
        malId: anime.mal_id,
        title: anime.title || '',
        titleJa: anime.title_japanese || '',
        titleEn: anime.title_english || '',
        cover: anime.images?.jpg?.large_image_url || anime.images?.jpg?.image_url || '',
        score: anime.score || 0,
        rank: anime.rank || 0,
        status: anime.status || '',
        episodes: anime.episodes,
        type: anime.type || '',
        synopsis: anime.synopsis || '',
        broadcast: {
            day: anime.broadcast?.day || null,
            time: anime.broadcast?.time || null,
            timezone: anime.broadcast?.timezone || null,
            string: anime.broadcast?.string || '',
        },
        genres: (anime.genres || []).map(g => g.name),
        season: anime.season || '',
        year: anime.year || null,
        airing: anime.airing || false,
    }
}

/**
 * Fetch currently airing seasonal anime (TV only)
 */
async function getSeasonNow() {
    const cacheKey = 'jikan:season:now'
    const cached = getCached(cacheKey)
    if (cached) return cached

    const response = await axios.get(`${JIKAN_BASE}/seasons/now`, {
        params: { filter: 'tv', limit: 25 },
        timeout: appConfig.requestTimeout,
    })

    const items = (response.data?.data || []).map(normalizeJikanItem)
    setCache(cacheKey, items)
    return items
}

/**
 * Fetch anime schedule for all days of the week
 * Returns array of { day: 0-6, label, items }
 */
async function getSchedule() {
    const cacheKey = 'jikan:schedule:all'
    const cached = getCached(cacheKey)
    if (cached) return cached

    const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
    const dayLabels = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

    // Fetch all days in parallel
    const results = await Promise.all(
        dayNames.map(day =>
            axios
                .get(`${JIKAN_BASE}/schedules`, {
                    params: { filter: day, limit: 25 },
                    timeout: appConfig.requestTimeout,
                })
                .then(res => res.data?.data || [])
                .catch(() => [])
        )
    )

    const schedule = results.map((dayData, index) => ({
        day: index, // 0=Sunday, 1=Monday ... 6=Saturday
        label: dayLabels[index],
        items: dayData.map(normalizeJikanItem),
    }))

    setCache(cacheKey, schedule)
    return schedule
}

module.exports = {
    getSeasonNow,
    getSchedule,
    normalizeJikanItem,
}
