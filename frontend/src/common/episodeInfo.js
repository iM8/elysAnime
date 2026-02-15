function parsePositiveInt(value) {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return 0
  return Math.floor(num)
}

function extractTotalEpisodeCount(item) {
  return parsePositiveInt(item?.totalEpisodes)
}

export function extractEpisodeCount(item) {
  return parsePositiveInt(item?.episodes)
}

export function inferEpisodeStatus(item) {
  const rawFinished = String(item?.isFinished ?? '').trim().toLowerCase()
  const hasExplicitFinished = item?.isFinished === true || rawFinished === '1' || rawFinished === 'true'
  const episodes = extractEpisodeCount(item)
  const totalEpisodes = extractTotalEpisodeCount(item)

  if (hasExplicitFinished) {
    return 'finished'
  }

  if (totalEpisodes > 0 && episodes >= totalEpisodes && episodes > 0) {
    return 'finished'
  }
  if (episodes > 0) return 'airing'
  if (totalEpisodes > 0) return 'airing'

  return 'upcoming'
}

export function formatEpisodeInfo(item) {
  const episodes = extractEpisodeCount(item)
  const totalEpisodes = extractTotalEpisodeCount(item)
  const status = inferEpisodeStatus(item)

  if (status === 'finished') {
    if (totalEpisodes > 0) {
      return `全${totalEpisodes}集 已完结`
    }
    if (episodes > 0) {
      return `全${episodes}集 已完结`
    }
    return '已完结'
  }
  if (episodes > 0) {
    return `更新至${episodes}集`
  }
  if (totalEpisodes > 0) {
    return `共${totalEpisodes}集`
  }

  return '更新中'
}
