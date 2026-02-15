const { createHttpError } = require('../shared/errors')
const { getUserWithRolesAndPermissions } = require('../rbac/rbacService')
const { verifyAccessToken, ACCESS_TOKEN_COOKIE } = require('./tokenService')

function getTokenFromRequest(req) {
  const authHeader = String(req.headers.authorization || '').trim()
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim()
  }

  const cookieToken = req.cookies?.[ACCESS_TOKEN_COOKIE]
  if (cookieToken) return String(cookieToken).trim()

  return ''
}

function authenticate({ optional = false } = {}) {
  return async (req, _res, next) => {
    const token = getTokenFromRequest(req)

    if (!token) {
      if (optional) return next()
      return next(createHttpError(401, '未登录或登录状态失效'))
    }

    try {
      const payload = verifyAccessToken(token)
      if (payload.type !== 'access') {
        throw createHttpError(401, '访问令牌类型错误')
      }

      const bundle = await getUserWithRolesAndPermissions(payload.sub)
      if (!bundle) {
        throw createHttpError(401, '用户不存在或已被删除')
      }

      if (bundle.user.status !== 'ACTIVE') {
        throw createHttpError(403, '账号已被禁用')
      }

      req.auth = {
        userId: bundle.user.id,
        username: bundle.user.username,
        email: bundle.user.email,
        roleCodes: bundle.roleCodes,
        permissions: bundle.permissions,
      }

      return next()
    } catch (error) {
      if (optional) return next()

      if (error.status) return next(error)
      return next(createHttpError(401, '未登录或登录状态失效'))
    }
  }
}

async function loadAuthFromUserId(userId) {
  const bundle = await getUserWithRolesAndPermissions(userId)
  if (!bundle) return null
  return {
    userId: bundle.user.id,
    username: bundle.user.username,
    roleCodes: bundle.roleCodes,
    permissions: bundle.permissions,
  }
}

module.exports = {
  authenticate,
  loadAuthFromUserId,
}
