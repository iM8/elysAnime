const { prisma } = require('../../db/prisma')

async function writeAuditLog({ userId = null, action, resource, resourceId = '', detail = null }) {
  try {
    await prisma.auditLog.create({
      data: {
        userId,
        action,
        resource,
        resourceId,
        detail: detail || undefined,
      },
    })
  } catch (error) {
    console.error('[Audit] write failed:', error.message)
  }
}

module.exports = {
  writeAuditLog,
}
