const express = require('express')
const { authenticate } = require('../auth/authMiddleware')
const { requirePermissions } = require('./rbacMiddleware')
const {
  listUsers,
  createUser,
  setUserStatus,
  listRolesAndPermissions,
  updateRolePermissions,
  updateUserRoles,
  resetUserPassword,
  getUserDetail,
  deleteUser,
} = require('./rbacAdminService')

const router = express.Router()

router.use(authenticate())

router.get('/users', requirePermissions(['user.manage']), async (req, res, next) => {
  try {
    const data = await listUsers({
      page: req.query.page,
      pageSize: req.query.pageSize,
      keyword: req.query.keyword,
      hasRoles: req.query.hasRoles,
    })
    res.json(data)
  } catch (error) {
    next(error)
  }
})

router.post('/users', requirePermissions(['user.manage']), async (req, res, next) => {
  try {
    const item = await createUser(req.body || {}, req.auth.userId)
    res.status(201).json(item)
  } catch (error) {
    next(error)
  }
})

router.patch('/users/:id/status', requirePermissions(['user.manage']), async (req, res, next) => {
  try {
    const item = await setUserStatus(String(req.params.id || ''), req.body?.status, req.auth.userId)
    res.json(item)
  } catch (error) {
    next(error)
  }
})

router.put('/users/:id/roles', requirePermissions(['user.manage']), async (req, res, next) => {
  try {
    const result = await updateUserRoles(String(req.params.id || ''), req.body?.roleCodes, req.auth.userId)
    res.json(result)
  } catch (error) {
    next(error)
  }
})

router.patch('/users/:id/password', requirePermissions(['user.manage']), async (req, res, next) => {
  try {
    const result = await resetUserPassword(String(req.params.id || ''), req.body?.newPassword, req.auth.userId)
    res.json(result)
  } catch (error) {
    next(error)
  }
})

router.get('/roles', requirePermissions(['role.manage']), async (_req, res, next) => {
  try {
    const data = await listRolesAndPermissions()
    res.json(data)
  } catch (error) {
    next(error)
  }
})

router.delete('/users/:id', requirePermissions(['user.manage']), async (req, res, next) => {
  try {
    const result = await deleteUser(String(req.params.id || ''), req.auth.userId)
    res.json(result)
  } catch (error) {
    next(error)
  }
})

router.get('/users/:id', requirePermissions(['user.manage']), async (req, res, next) => {
  try {
    const data = await getUserDetail(String(req.params.id || ''))
    res.json(data)
  } catch (error) {
    next(error)
  }
})

router.put('/roles/:id/permissions', requirePermissions(['role.manage']), async (req, res, next) => {
  try {
    const result = await updateRolePermissions(String(req.params.id || ''), req.body?.permissionKeys, req.auth.userId)
    res.json(result)
  } catch (error) {
    next(error)
  }
})

module.exports = router
