const express = require('express')
const { authenticate } = require('../auth/authMiddleware')
const { requirePermissions } = require('../rbac/rbacMiddleware')
const { getOverviewStats } = require('./statsService')

const router = express.Router()

router.use(authenticate())
router.use(requirePermissions(['stats.view']))

router.get('/overview', async (_req, res, next) => {
  try {
    const data = await getOverviewStats()
    res.json(data)
  } catch (error) {
    next(error)
  }
})

module.exports = router
