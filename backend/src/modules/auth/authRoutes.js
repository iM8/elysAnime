const express = require('express')
const {
  register,
  login,
  refreshAuth,
  logout,
  listInviteCodes,
  createInviteCode,
  batchCreateInviteCodes,
} = require('./authService')
const {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  buildAccessCookieOptions,
  buildRefreshCookieOptions,
} = require('./tokenService')
const { authenticate } = require('./authMiddleware')
const { requirePermissions } = require('../rbac/rbacMiddleware')

const router = express.Router()

function readRefreshToken(req) {
  return String(
    req.cookies?.[REFRESH_TOKEN_COOKIE]
    || req.body?.refreshToken
    || ''
  ).trim()
}

function writeAuthCookies(res, accessToken, refreshToken) {
  res.cookie(ACCESS_TOKEN_COOKIE, accessToken, buildAccessCookieOptions())
  res.cookie(REFRESH_TOKEN_COOKIE, refreshToken, buildRefreshCookieOptions())
}

function clearAuthCookies(res) {
  res.clearCookie(ACCESS_TOKEN_COOKIE, { path: '/' })
  res.clearCookie(REFRESH_TOKEN_COOKIE, { path: '/' })
}

router.post('/register', async (req, res, next) => {
  try {
    const result = await register({
      username: req.body?.username,
      email: req.body?.email,
      password: req.body?.password,
      inviteCode: req.body?.inviteCode,
      defaultRoleCode: 'EDITOR',
    })

    writeAuthCookies(res, result.accessToken, result.refreshToken)

    res.status(201).json({
      user: result.user,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
    })
  } catch (error) {
    next(error)
  }
})

router.post('/login', async (req, res, next) => {
  try {
    const result = await login({
      account: req.body?.account,
      password: req.body?.password,
    })

    writeAuthCookies(res, result.accessToken, result.refreshToken)

    res.json({
      user: result.user,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
    })
  } catch (error) {
    next(error)
  }
})

router.post('/refresh', async (req, res, next) => {
  try {
    const refreshToken = readRefreshToken(req)
    const result = await refreshAuth(refreshToken)

    writeAuthCookies(res, result.accessToken, result.refreshToken)

    res.json({
      user: result.user,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
    })
  } catch (error) {
    next(error)
  }
})

router.post('/logout', async (req, res, next) => {
  try {
    await logout(readRefreshToken(req))
    clearAuthCookies(res)
    res.json({ ok: true })
  } catch (error) {
    next(error)
  }
})

router.get('/me', authenticate(), (req, res) => {
  res.json({
    user: {
      id: req.auth.userId,
      username: req.auth.username,
      email: req.auth.email,
      roles: req.auth.roleCodes,
      permissions: req.auth.permissions,
    },
  })
})

router.get('/invite-codes', authenticate(), requirePermissions(['user.manage']), async (req, res, next) => {
  try {
    const data = await listInviteCodes({
      page: req.query?.page,
      pageSize: req.query?.pageSize,
    })
    res.json(data)
  } catch (error) {
    next(error)
  }
})

router.post('/invite-codes', authenticate(), requirePermissions(['user.manage']), async (req, res, next) => {
  try {
    const code = await createInviteCode({
      code: req.body?.code,
      maxUses: req.body?.maxUses,
      expiresAt: req.body?.expiresAt,
      createdById: req.auth.userId,
    })
    res.status(201).json(code)
  } catch (error) {
    next(error)
  }
})

router.post('/invite-codes/batch', authenticate(), requirePermissions(['user.manage']), async (req, res, next) => {
  try {
    const codes = await batchCreateInviteCodes({
      count: req.body?.count,
      maxUses: req.body?.maxUses,
      expiresAt: req.body?.expiresAt,
      createdById: req.auth.userId,
    })
    res.status(201).json({ items: codes })
  } catch (error) {
    next(error)
  }
})

module.exports = router
