const express = require('express')
const { authenticate } = require('../auth/authMiddleware')
const {
  getProfile,
  changePassword,
  saveWatchProgress,
  listWatchHistory,
  clearWatchHistory,
} = require('./frontendUserService')

const router = express.Router()

router.use(authenticate())

router.get('/me/profile', async (req, res, next) => {
  try {
    const profile = await getProfile(req.auth.userId)
    res.json(profile)
  } catch (error) {
    next(error)
  }
})

router.patch('/me/password', async (req, res, next) => {
  try {
    const result = await changePassword(
      req.auth.userId,
      req.body?.oldPassword,
      req.body?.newPassword,
    )
    res.json(result)
  } catch (error) {
    next(error)
  }
})

router.post('/me/watch-history', async (req, res, next) => {
  try {
    const item = await saveWatchProgress(req.auth.userId, req.body || {})
    res.json(item)
  } catch (error) {
    next(error)
  }
})

router.get('/me/watch-history', async (req, res, next) => {
  try {
    const data = await listWatchHistory(req.auth.userId, {
      page: req.query?.page,
      pageSize: req.query?.pageSize,
    })
    res.json(data)
  } catch (error) {
    next(error)
  }
})

router.delete('/me/watch-history', async (req, res, next) => {
  try {
    const result = await clearWatchHistory(req.auth.userId)
    res.json(result)
  } catch (error) {
    next(error)
  }
})

module.exports = router
