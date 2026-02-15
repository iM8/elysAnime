const bcrypt = require('bcryptjs')
const { prisma } = require('../../db/prisma')
const { createHttpError } = require('../shared/errors')
const { writeAuditLog } = require('../audit/auditService')

async function listUsers({ page = 1, pageSize = 20, keyword = '', hasRoles } = {}) {
  const safePage = Math.max(1, Number(page) || 1)
  const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20))
  const skip = (safePage - 1) * safeSize
  const cleanKeyword = String(keyword || '').trim()

  const where = {}

  if (cleanKeyword) {
    where.OR = [
      { username: { contains: cleanKeyword } },
      { email: { contains: cleanKeyword } },
    ]
  }

  // hasRoles=true: only users with at least one role (admins)
  // hasRoles=false: only users with no roles (regular users)
  if (hasRoles === true || hasRoles === 'true') {
    where.roles = { some: {} }
  } else if (hasRoles === false || hasRoles === 'false') {
    where.roles = { none: {} }
  }

  const [total, items] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      skip,
      take: safeSize,
      orderBy: { createdAt: 'desc' },
      include: {
        roles: {
          include: {
            role: true,
          },
        },
        _count: {
          select: { watchHistories: true },
        },
      },
    }),
  ])

  return {
    page: safePage,
    pageSize: safeSize,
    total,
    pageCount: Math.max(1, Math.ceil(total / safeSize)),
    items: items.map((item) => ({
      id: item.id,
      username: item.username,
      email: item.email,
      status: item.status,
      createdAt: item.createdAt,
      roles: item.roles.map((userRole) => ({
        id: userRole.role.id,
        code: userRole.role.code,
        name: userRole.role.name,
      })),
      _count: item._count,
    })),
  }
}

async function createUser(payload = {}, actorId = null) {
  const username = String(payload.username || '').trim()
  const email = String(payload.email || '').trim().toLowerCase()
  const password = String(payload.password || '').trim()
  const roleCodes = Array.isArray(payload.roleCodes) ? payload.roleCodes : ['EDITOR']

  if (!username || username.length < 3) throw createHttpError(400, '用户名至少 3 位')
  if (!email || !email.includes('@')) throw createHttpError(400, '邮箱格式不正确')
  if (!password || password.length < 6) throw createHttpError(400, '密码至少 6 位')

  const existing = await prisma.user.findFirst({
    where: {
      OR: [
        { username },
        { email },
      ],
    },
    select: { id: true },
  })

  if (existing) throw createHttpError(409, '用户名或邮箱已存在')

  const roles = await prisma.role.findMany({
    where: {
      code: { in: roleCodes.map((code) => String(code || '').trim().toUpperCase()) },
    },
    select: { id: true },
  })

  if (!roles.length) throw createHttpError(400, '未找到有效角色')

  const passwordHash = await bcrypt.hash(password, 10)

  const user = await prisma.user.create({
    data: {
      username,
      email,
      passwordHash,
      status: 'ACTIVE',
      roles: {
        create: roles.map((role) => ({
          roleId: role.id,
        })),
      },
    },
    include: {
      roles: {
        include: { role: true },
      },
    },
  })

  await writeAuditLog({
    userId: actorId,
    action: 'user.create',
    resource: 'user',
    resourceId: user.id,
    detail: {
      username,
      email,
      roleCodes,
    },
  })

  return {
    id: user.id,
    username: user.username,
    email: user.email,
    status: user.status,
    roles: user.roles.map((item) => ({ code: item.role.code, name: item.role.name })),
  }
}

async function setUserStatus(userId, status, actorId = null) {
  const normalizedStatus = String(status || '').trim().toUpperCase()
  if (!['ACTIVE', 'DISABLED'].includes(normalizedStatus)) {
    throw createHttpError(400, 'status 仅支持 ACTIVE / DISABLED')
  }

  const user = await prisma.user.findUnique({ where: { id: userId } })
  if (!user) throw createHttpError(404, '用户不存在')

  const superRole = await prisma.userRole.findFirst({
    where: {
      userId,
      role: { code: 'SUPER_ADMIN' },
    },
  })

  if (superRole && normalizedStatus !== 'ACTIVE') {
    throw createHttpError(400, '超级管理员不可禁用')
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: { status: normalizedStatus },
  })

  await writeAuditLog({
    userId: actorId,
    action: 'user.status',
    resource: 'user',
    resourceId: userId,
    detail: { status: normalizedStatus },
  })

  return {
    id: updated.id,
    username: updated.username,
    email: updated.email,
    status: updated.status,
  }
}

async function listRolesAndPermissions() {
  const [roles, permissions] = await Promise.all([
    prisma.role.findMany({
      include: {
        rolePermissions: {
          include: {
            permission: true,
          },
        },
      },
      orderBy: { code: 'asc' },
    }),
    prisma.permission.findMany({
      orderBy: { key: 'asc' },
    }),
  ])

  return {
    roles: roles.map((role) => ({
      id: role.id,
      code: role.code,
      name: role.name,
      description: role.description,
      permissions: role.rolePermissions.map((item) => item.permission.key),
    })),
    permissions,
  }
}

async function updateRolePermissions(roleId, permissionKeys = [], actorId = null) {
  const role = await prisma.role.findUnique({ where: { id: roleId } })
  if (!role) throw createHttpError(404, '角色不存在')

  const keys = [...new Set((Array.isArray(permissionKeys) ? permissionKeys : []).map((key) => String(key || '').trim()).filter(Boolean))]
  const permissions = await prisma.permission.findMany({ where: { key: { in: keys } } })

  await prisma.$transaction(async (tx) => {
    await tx.rolePermission.deleteMany({ where: { roleId } })

    if (permissions.length) {
      await tx.rolePermission.createMany({
        data: permissions.map((item) => ({
          roleId,
          permissionId: item.id,
        })),
      })
    }
  })

  await writeAuditLog({
    userId: actorId,
    action: 'role.permissions.update',
    resource: 'role',
    resourceId: roleId,
    detail: {
      permissionKeys: keys,
    },
  })

  return {
    roleId,
    permissionKeys: permissions.map((item) => item.key),
  }
}

async function updateUserRoles(userId, roleCodes = [], actorId = null) {
  const user = await prisma.user.findUnique({ where: { id: userId } })
  if (!user) throw createHttpError(404, '用户不存在')

  const isSuperAdmin = await prisma.userRole.findFirst({
    where: { userId, role: { code: 'SUPER_ADMIN' } },
  })
  if (isSuperAdmin) throw createHttpError(400, '不可修改超级管理员的角色')

  const codes = [...new Set(
    (Array.isArray(roleCodes) ? roleCodes : [])
      .map((c) => String(c || '').trim().toUpperCase())
      .filter(Boolean),
  )]

  // Allow empty codes = set as regular user (remove all roles)
  const roles = codes.length
    ? await prisma.role.findMany({
        where: { code: { in: codes } },
        select: { id: true, code: true },
      })
    : []

  await prisma.$transaction(async (tx) => {
    await tx.userRole.deleteMany({ where: { userId } })
    if (roles.length) {
      await tx.userRole.createMany({
        data: roles.map((r) => ({ userId, roleId: r.id })),
      })
    }
  })

  await writeAuditLog({
    userId: actorId,
    action: 'user.roles.update',
    resource: 'user',
    resourceId: userId,
    detail: { roleCodes: roles.map((r) => r.code) },
  })

  return { userId, roleCodes: roles.map((r) => r.code) }
}

async function resetUserPassword(userId, newPassword, actorId = null) {
  const password = String(newPassword || '').trim()
  if (!password || password.length < 6) throw createHttpError(400, '密码至少 6 位')

  const user = await prisma.user.findUnique({ where: { id: userId } })
  if (!user) throw createHttpError(404, '用户不存在')

  if (actorId !== userId) {
    const isSuperAdmin = await prisma.userRole.findFirst({
      where: { userId, role: { code: 'SUPER_ADMIN' } },
    })
    if (isSuperAdmin) throw createHttpError(400, '不可重置超级管理员密码')
  }

  const passwordHash = await bcrypt.hash(password, 10)
  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash },
  })

  await writeAuditLog({
    userId: actorId,
    action: 'user.password.reset',
    resource: 'user',
    resourceId: userId,
  })

  return { ok: true }
}

async function getUserDetail(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      roles: { include: { role: true } },
      _count: { select: { watchHistories: true } },
    },
  })

  if (!user) throw createHttpError(404, '用户不存在')

  const recentHistory = await prisma.watchHistory.findMany({
    where: { userId },
    orderBy: { updatedAt: 'desc' },
    take: 10,
  })

  return {
    id: user.id,
    username: user.username,
    email: user.email,
    status: user.status,
    createdAt: user.createdAt,
    roles: user.roles.map((ur) => ({
      id: ur.role.id,
      code: ur.role.code,
      name: ur.role.name,
    })),
    watchHistoryCount: user._count.watchHistories,
    recentHistory: recentHistory.map((h) => ({
      animeId: h.animeId,
      title: h.title,
      episodeTitle: h.episodeTitle,
      updatedAt: h.updatedAt,
    })),
  }
}

async function deleteUser(userId, actorId = null) {
  const user = await prisma.user.findUnique({ where: { id: userId } })
  if (!user) throw createHttpError(404, '用户不存在')

  const isSuperAdmin = await prisma.userRole.findFirst({
    where: { userId, role: { code: 'SUPER_ADMIN' } },
  })
  if (isSuperAdmin) throw createHttpError(400, '不可删除超级管理员')

  await prisma.user.delete({ where: { id: userId } })

  await writeAuditLog({
    userId: actorId,
    action: 'user.delete',
    resource: 'user',
    resourceId: userId,
    detail: { username: user.username, email: user.email },
  })

  return { ok: true }
}

module.exports = {
  listUsers,
  createUser,
  setUserStatus,
  listRolesAndPermissions,
  updateRolePermissions,
  updateUserRoles,
  resetUserPassword,
  getUserDetail,
  deleteUser,
}
