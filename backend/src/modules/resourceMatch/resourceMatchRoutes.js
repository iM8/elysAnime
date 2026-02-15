const express = require('express')
const { authenticate } = require('../auth/authMiddleware')
const { requirePermissions } = require('../rbac/rbacMiddleware')
const {
  createResourceMatchJob,
  listResourceMatchJobs,
  getResourceMatchJobDetail,
  retryResourceMatchJob,
  manualSearchResourceCandidates,
  manualBindResourceCandidate,
  listReviewQueue,
  confirmReviewCandidate,
  rejectReviewCandidate,
} = require('./resourceMatchService')

const router = express.Router()

router.use(authenticate())

router.post('/jobs', requirePermissions(['resource.match.run']), async (req, res, next) => {
  try {
    const job = await createResourceMatchJob({
      mode: req.body?.mode,
      animeIds: req.body?.animeIds,
      apiIds: req.body?.apiIds,
      triggeredById: req.auth.userId,
    })
    res.status(201).json(job)
  } catch (error) {
    next(error)
  }
})

router.get('/jobs', requirePermissions(['resource.match.view_logs']), async (req, res, next) => {
  try {
    const data = await listResourceMatchJobs({
      page: req.query.page,
      pageSize: req.query.pageSize,
    })
    res.json(data)
  } catch (error) {
    next(error)
  }
})

router.get('/jobs/:id', requirePermissions(['resource.match.view_logs']), async (req, res, next) => {
  try {
    const job = await getResourceMatchJobDetail(String(req.params.id || ''))
    res.json(job)
  } catch (error) {
    next(error)
  }
})

router.post('/jobs/:id/retry', requirePermissions(['resource.match.retry']), async (req, res, next) => {
  try {
    const job = await retryResourceMatchJob(String(req.params.id || ''), req.auth.userId)
    res.status(201).json(job)
  } catch (error) {
    next(error)
  }
})

router.post('/manual/search', requirePermissions(['resource.match.run']), async (req, res, next) => {
  try {
    const data = await manualSearchResourceCandidates({
      animeId: req.body?.animeId,
      apiIds: req.body?.apiIds,
      keyword: req.body?.keyword,
      limit: req.body?.limit,
    })
    res.json(data)
  } catch (error) {
    next(error)
  }
})

router.post('/manual/bind', requirePermissions(['resource.match.run']), async (req, res, next) => {
  try {
    const data = await manualBindResourceCandidate({
      animeId: req.body?.animeId,
      apiId: req.body?.apiId,
      vodId: req.body?.vodId,
      score: req.body?.score,
      actorId: req.auth.userId,
    })
    res.json(data)
  } catch (error) {
    next(error)
  }
})

router.get('/review-queue', requirePermissions(['resource.match.review']), async (req, res, next) => {
  try {
    const data = await listReviewQueue({
      page: req.query.page,
      pageSize: req.query.pageSize,
    })
    res.json(data)
  } catch (error) {
    next(error)
  }
})

router.post('/review-queue/:id/confirm', requirePermissions(['resource.match.review']), async (req, res, next) => {
  try {
    const item = await confirmReviewCandidate(String(req.params.id || ''), req.auth.userId)
    res.json(item)
  } catch (error) {
    next(error)
  }
})

router.post('/review-queue/:id/reject', requirePermissions(['resource.match.review']), async (req, res, next) => {
  try {
    const item = await rejectReviewCandidate(String(req.params.id || ''), req.auth.userId)
    res.json(item)
  } catch (error) {
    next(error)
  }
})

module.exports = router
