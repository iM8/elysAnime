const express = require('express')
const { authenticate } = require('../auth/authMiddleware')
const { requirePermissions } = require('../rbac/rbacMiddleware')
const {
  listResourceApis,
  createResourceApi,
  updateResourceApi,
  setResourceApiStatus,
  testResourceApi,
} = require('./resourceApiService')

const router = express.Router()

router.use(authenticate())

router.get('/', requirePermissions(['resource.api.read']), async (req, res, next) => {
  try {
    const data = await listResourceApis({
      page: req.query.page,
      pageSize: req.query.pageSize,
      enabled: req.query.enabled,
    })
    res.json(data)
  } catch (error) {
    next(error)
  }
})

router.post('/', requirePermissions(['resource.api.write']), async (req, res, next) => {
  try {
    const item = await createResourceApi(req.body || {}, req.auth.userId)
    res.status(201).json(item)
  } catch (error) {
    next(error)
  }
})

router.put('/:id', requirePermissions(['resource.api.write']), async (req, res, next) => {
  try {
    const item = await updateResourceApi(String(req.params.id || ''), req.body || {}, req.auth.userId)
    res.json(item)
  } catch (error) {
    next(error)
  }
})

router.patch('/:id/status', requirePermissions(['resource.api.write']), async (req, res, next) => {
  try {
    const item = await setResourceApiStatus(
      String(req.params.id || ''),
      req.body?.enabled === true,
      req.auth.userId
    )
    res.json(item)
  } catch (error) {
    next(error)
  }
})

router.post('/:id/test', requirePermissions(['resource.api.test']), async (req, res, next) => {
  try {
    const result = await testResourceApi(String(req.params.id || ''), req.body || {})
    res.json(result)
  } catch (error) {
    next(error)
  }
})

module.exports = router
