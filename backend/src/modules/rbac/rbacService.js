const { prisma } = require('../../db/prisma')

async function getUserWithRolesAndPermissions(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      roles: {
        include: {
          role: {
            include: {
              rolePermissions: {
                include: {
                  permission: true,
                },
              },
            },
          },
        },
      },
    },
  })

  if (!user) return null

  const roleCodes = []
  const permissionSet = new Set()

  user.roles.forEach((userRole) => {
    const role = userRole.role
    if (!role) return

    roleCodes.push(role.code)
    role.rolePermissions.forEach((item) => {
      if (item.permission?.key) {
        permissionSet.add(item.permission.key)
      }
    })
  })

  return {
    user,
    roleCodes,
    permissions: [...permissionSet],
  }
}

function hasAllPermissions(owned = [], required = []) {
  const set = new Set(owned)
  return required.every((key) => set.has(key))
}

function hasAnyRole(owned = [], required = []) {
  if (!required.length) return true
  const set = new Set(owned)
  return required.some((role) => set.has(role))
}

module.exports = {
  getUserWithRolesAndPermissions,
  hasAllPermissions,
  hasAnyRole,
}
