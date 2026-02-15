const express = require('express')
const { authenticate } = require('../auth/authMiddleware')
const { requirePermissions } = require('../rbac/rbacMiddleware')
const {
  listColumns,
  createColumn,
  updateColumn,
  deleteColumn,
  batchAssignColumnItems,
  reorderColumns,
} = require('./columnService')

const router = express.Router()

router.use(authenticate())

router.get('/', requirePermissions(['content.read']), async (_req, res, next) => {
  try {
    const items = await listColumns()
    res.json({ items })
  } catch (error) {
    next(error)
  }
})

router.put('/reorder', requirePermissions(['column.manage']), async (req, res, next) => {
  try {
    const result = await reorderColumns(req.body.orderedIds, req.auth.userId)
    res.json(result)
  } catch (error) {
    next(error)
  }
})

router.post('/', requirePermissions(['column.manage']), async (req, res, next) => {
  try {
    const item = await createColumn(req.body || {}, req.auth.userId)
    res.status(201).json(item)
  } catch (error) {
    next(error)
  }
})

router.put('/:id', requirePermissions(['column.manage']), async (req, res, next) => {
  try {
    const item = await updateColumn(String(req.params.id || ''), req.body || {}, req.auth.userId)
    res.json(item)
  } catch (error) {
    next(error)
  }
})

router.delete('/:id', requirePermissions(['column.manage']), async (req, res, next) => {
  try {
    const result = await deleteColumn(String(req.params.id || ''), req.auth.userId)
    res.json(result)
  } catch (error) {
    next(error)
  }
})

router.post('/:id/items/batch-assign', requirePermissions(['column.manage']), async (req, res, next) => {
  try {
    const result = await batchAssignColumnItems(String(req.params.id || ''), req.body || {}, req.auth.userId)
    res.json(result)
  } catch (error) {
    next(error)
  }
})

module.exports = router
