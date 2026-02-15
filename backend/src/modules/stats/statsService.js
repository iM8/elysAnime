const { prisma } = require('../../db/prisma')
const { getContentFollowupStatus } = require('../content/contentFollowupService')

async function getOverviewStats() {
  const followupStatus = getContentFollowupStatus()
  const minSyncIntervalMinutes = Math.max(1, Number(followupStatus?.config?.minSyncIntervalMinutes) || 180)
  const dueBefore = new Date(Date.now() - minSyncIntervalMinutes * 60 * 1000)
  const last24HoursAt = new Date(Date.now() - 24 * 60 * 60 * 1000)

  const [
    total,
    published,
    pendingReview,
    blocked,
    hasResource,
    needsReview,
    recentJobs,
    publishedOngoing,
    followupDueCount,
    followupUpdated24h,
  ] = await Promise.all([
    prisma.animeSubject.count(),
    prisma.animeSubject.count({ where: { workflowStatus: 'PUBLISHED' } }),
    prisma.animeSubject.count({ where: { workflowStatus: 'PENDING_REVIEW' } }),
    prisma.animeSubject.count({ where: { workflowStatus: 'BLOCKED' } }),
    prisma.animeSubject.count({ where: { hasResource: true } }),
    prisma.resourceCandidate.count({ where: { decision: 'PENDING_REVIEW' } }),
    prisma.resourceMatchJob.findMany({
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        status: true,
      },
    }),
    prisma.animeSubject.count({
      where: {
        workflowStatus: 'PUBLISHED',
        isFinished: false,
      },
    }),
    prisma.animeSubject.count({
      where: {
        workflowStatus: 'PUBLISHED',
        isFinished: false,
        updatedAt: { lte: dueBefore },
      },
    }),
    prisma.animeSubject.count({
      where: {
        workflowStatus: 'PUBLISHED',
        isFinished: false,
        updatedAt: { gte: last24HoursAt },
      },
    }),
  ])

  const autoBoundRate = published > 0 ? Number(((hasResource / published) * 100).toFixed(2)) : 0
  const jobDone = recentJobs.filter((item) => item.status === 'DONE').length
  const jobPartial = recentJobs.filter((item) => item.status === 'PARTIAL').length
  const jobFailed = recentJobs.filter((item) => item.status === 'FAILED').length

  return {
    total,
    published,
    pendingReview,
    blocked,
    hasResource,
    needsReview,
    autoBoundRate,
    recentJobSummary: {
      done: jobDone,
      partial: jobPartial,
      failed: jobFailed,
      total: recentJobs.length,
    },
    followup: {
      enabled: followupStatus.enabled === true,
      processing: followupStatus.processing === true,
      pendingCount: Math.max(0, Number(followupStatus.pendingCount) || 0),
      pendingMax: Math.max(0, Number(followupStatus.pendingMax) || 0),
      lastRunAt: followupStatus.lastRunAt || null,
      publishedOngoing,
      dueCount: followupDueCount,
      updated24h: followupUpdated24h,
      failedLastRun: Math.max(0, Number(followupStatus?.lastSummary?.failedCount) || 0),
      updatedLastRun: Math.max(0, Number(followupStatus?.lastSummary?.updatedCount) || 0),
      consecutiveFailures: Math.max(0, Number(followupStatus.consecutiveFailures) || 0),
      circuitBreakerActive: followupStatus.circuitBreakerActive === true,
      circuitBreakerUntil: followupStatus.circuitBreakerUntil || null,
      minSyncIntervalMinutes,
    },
  }
}

module.exports = {
  getOverviewStats,
}
