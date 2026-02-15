const { createHttpError } = require('../shared/errors')
const { hasAllPermissions } = require('./rbacService')

function requirePermissions(required = []) {
  const requiredList = Array.isArray(required) ? required.filter(Boolean) : [required]

  return (req, _res, next) => {
    if (!req.auth || !req.auth.userId) {
      return next(createHttpError(401, '未登录或登录状态失效'))
    }

    if (!requiredList.length) {
      return next()
    }

    const owned = req.auth.permissions || []
    if (!hasAllPermissions(owned, requiredList)) {
      return next(createHttpError(403, '权限不足'))
    }

    return next()
  }
}

module.exports = {
  requirePermissions,
}
