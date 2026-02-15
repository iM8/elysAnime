const express = require('express')
const { authenticate } = require('../auth/authMiddleware')
const { requirePermissions } = require('../rbac/rbacMiddleware')
const {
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
} = require('./contentService')
const {
  createIngestJob,
  listIngestJobs,
  getIngestJobDetail,
  listIngestJobItems,
  deleteIngestJob,
  batchDeleteIngestJobs,
} = require('./contentIngestService')
const {
  runContentFollowupNow,
  getContentFollowupStatus,
} = require('./contentFollowupService')
const { createResourceMatchJob } = require('../resourceMatch/resourceMatchService')

const router = express.Router()

router.use(authenticate())

router.get('/', requirePermissions(['content.read']), async (req, res, next) => {
  try {
    const data = await listContent({
      page: req.query.page,
      pageSize: req.query.pageSize,
      workflowStatus: req.query.workflowStatus,
      hasResource: req.query.hasResource,
      resourceStatus: req.query.resourceStatus,
      keyword: req.query.keyword,
      minMatchScore: req.query.minMatchScore,
      ingestJobId: req.query.ingestJobId,
      columnId: req.query.columnId,
      scope: req.query.scope,
    })
    res.json(data)
  } catch (error) {
    next(error)
  }
})

router.get('/ops-guard', requirePermissions(['content.read']), async (_req, res, next) => {
  try {
    const data = getContentOpsGuardStatus()
    res.json(data)
  } catch (error) {
    next(error)
  }
})

router.post('/jobs/stop', requirePermissions(['content.reset']), async (req, res, next) => {
  try {
    const result = await stopActiveContentJobs({
      actorId: req.auth.userId,
      reason: req.body?.reason,
    })
    res.json(result)
  } catch (error) {
    next(error)
  }
})

router.post('/reset', requirePermissions(['content.reset']), async (req, res, next) => {
  try {
    const result = await resetContentDomain({
      confirmText: req.body?.confirmText,
      actorId: req.auth.userId,
    })
    res.json(result)
  } catch (error) {
    next(error)
  }
})

router.post('/ingest-jobs', requirePermissions(['content.ingest']), async (req, res, next) => {
  try {
    const job = await createIngestJob({
      mode: req.body?.mode,
      payload: req.body || {},
      triggeredById: req.auth.userId,
    })
    res.status(201).json(job)
  } catch (error) {
    next(error)
  }
})

router.get('/ingest-jobs', requirePermissions(['content.read']), async (req, res, next) => {
  try {
    const data = await listIngestJobs({
      page: req.query.page,
      pageSize: req.query.pageSize,
      status: req.query.status,
    })
    res.json(data)
  } catch (error) {
    next(error)
  }
})

router.get('/ingest-jobs/:id', requirePermissions(['content.read']), async (req, res, next) => {
  try {
    const job = await getIngestJobDetail(String(req.params.id || ''))
    res.json(job)
  } catch (error) {
    next(error)
  }
})

router.get('/ingest-jobs/:id/items', requirePermissions(['content.read']), async (req, res, next) => {
  try {
    const data = await listIngestJobItems(String(req.params.id || ''), {
      page: req.query.page,
      pageSize: req.query.pageSize,
      status: req.query.status,
    })
    res.json(data)
  } catch (error) {
    next(error)
  }
})

router.delete('/ingest-jobs/:id', requirePermissions(['content.ingest']), async (req, res, next) => {
  try {
    const data = await deleteIngestJob(String(req.params.id || ''), req.auth.userId)
    res.json(data)
  } catch (error) {
    next(error)
  }
})

router.post('/ingest-jobs/batch-delete', requirePermissions(['content.ingest']), async (req, res, next) => {
  try {
    const data = await batchDeleteIngestJobs(req.body?.ids, req.auth.userId)
    res.json(data)
  } catch (error) {
    next(error)
  }
})

router.get('/followup/status', requirePermissions(['content.read']), async (_req, res, next) => {
  try {
    const data = getContentFollowupStatus()
    res.json(data)
  } catch (error) {
    next(error)
  }
})

router.post('/followup/run', requirePermissions(['content.batch']), async (req, res, next) => {
  try {
    const result = await runContentFollowupNow({
      ids: req.body?.ids,
      limit: req.body?.limit,
    })
    res.json(result)
  } catch (error) {
    next(error)
  }
})

// Legacy compatibility endpoint.
router.post('/ingest/bangumi', requirePermissions(['content.ingest']), async (req, res, next) => {
  try {
    const result = await ingestBangumiCatalog({
      startPage: req.body?.startPage,
      endPage: req.body?.endPage,
      actorId: req.auth.userId,
    })
    res.json(result)
  } catch (error) {
    next(error)
  }
})

router.get('/:id', requirePermissions(['content.read']), async (req, res, next) => {
  try {
    const item = await getContentDetail(String(req.params.id || ''))
    res.json(item)
  } catch (error) {
    next(error)
  }
})

router.get('/:id/resource-routes', requirePermissions(['content.read']), async (req, res, next) => {
  try {
    const data = await listContentResourceRoutes(String(req.params.id || ''))
    res.json(data)
  } catch (error) {
    next(error)
  }
})

router.delete('/:id/resource-routes/:apiId', requirePermissions(['content.edit']), async (req, res, next) => {
  try {
    const data = await deleteContentResourceRoutesByApi(
      String(req.params.id || ''),
      String(req.params.apiId || ''),
      req.auth.userId
    )
    res.json(data)
  } catch (error) {
    next(error)
  }
})

router.put('/:id', requirePermissions(['content.edit']), async (req, res, next) => {
  try {
    const item = await updateContent(String(req.params.id || ''), req.body || {}, req.auth.userId)
    res.json(item)
  } catch (error) {
    next(error)
  }
})

router.patch('/:id/workflow', requirePermissions(['review.decide']), async (req, res, next) => {
  try {
    const item = await updateContentWorkflow(String(req.params.id || ''), req.body?.workflowStatus, req.auth.userId)
    res.json(item)
  } catch (error) {
    next(error)
  }
})

router.patch('/batch', requirePermissions(['content.batch']), async (req, res, next) => {
  try {
    const result = await batchUpdateContent(req.body || {}, req.auth.userId)
    res.json(result)
  } catch (error) {
    next(error)
  }
})

router.post('/batch-delete', requirePermissions(['content.batch']), async (req, res, next) => {
  try {
    const result = await batchDeleteContent(req.body?.ids, req.auth.userId)
    res.json(result)
  } catch (error) {
    next(error)
  }
})

router.post('/:id/match-resource', requirePermissions(['resource.match.run']), async (req, res, next) => {
  try {
    const job = await createResourceMatchJob({
      mode: 'single',
      animeIds: [String(req.params.id || '')],
      apiIds: req.body?.apiIds,
      triggeredById: req.auth.userId,
    })
    res.status(201).json(job)
  } catch (error) {
    next(error)
  }
})

router.post('/match-resource/batch', requirePermissions(['resource.match.run']), async (req, res, next) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids : []
    const job = await createResourceMatchJob({
      mode: 'batch',
      animeIds: ids,
      apiIds: req.body?.apiIds,
      triggeredById: req.auth.userId,
    })
    res.status(201).json(job)
  } catch (error) {
    next(error)
  }
})

module.exports = router
