const bcrypt = require('bcryptjs')
const crypto = require('crypto')
const { prisma } = require('../../db/prisma')
const { createHttpError } = require('../shared/errors')
const { getUserWithRolesAndPermissions } = require('../rbac/rbacService')
const { writeAuditLog } = require('../audit/auditService')
const {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  hashToken,
} = require('./tokenService')

function parseRefreshExpiry() {
  const value = process.env.JWT_REFRESH_EXPIRES_IN || '30d'
  const match = String(value).trim().match(/^(\d+)\s*([smhd])$/i)
  if (!match) return Date.now() + 30 * 24 * 60 * 60 * 1000

  const amount = Number(match[1])
  const unit = match[2].toLowerCase()
  const unitMs = unit === 's'
    ? 1000
    : unit === 'm'
      ? 60 * 1000
      : unit === 'h'
        ? 60 * 60 * 1000
        : 24 * 60 * 60 * 1000

  return Date.now() + amount * unitMs
}

async function persistRefreshToken(userId, refreshToken) {
  await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash: hashToken(refreshToken),
      expiresAt: new Date(parseRefreshExpiry()),
    },
  })
}

function toPublicUserBundle(bundle) {
  return {
    id: bundle.user.id,
    username: bundle.user.username,
    email: bundle.user.email,
    status: bundle.user.status,
    roles: bundle.roleCodes,
    permissions: bundle.permissions,
    createdAt: bundle.user.createdAt,
  }
}

async function issueTokensAndUser(userId) {
  const bundle = await getUserWithRolesAndPermissions(userId)
  if (!bundle) {
    throw createHttpError(404, '用户不存在')
  }

  if (bundle.user.status !== 'ACTIVE') {
    throw createHttpError(403, '账号已被禁用')
  }

  const accessJti = crypto.randomUUID()
  const refreshJti = crypto.randomUUID()

  const accessToken = signAccessToken({
    sub: bundle.user.id,
    username: bundle.user.username,
    type: 'access',
    jti: accessJti,
  })

  const refreshToken = signRefreshToken({
    sub: bundle.user.id,
    username: bundle.user.username,
    type: 'refresh',
    jti: refreshJti,
  })

  await persistRefreshToken(bundle.user.id, refreshToken)

  return {
    accessToken,
    refreshToken,
    user: toPublicUserBundle(bundle),
  }
}

function normalizeInviteCode(value) {
  return String(value || '').trim().toUpperCase()
}

function ensureInviteUsable(invite) {
  if (!invite) throw createHttpError(400, '邀请码无效')
  if (invite.status !== 'ACTIVE') throw createHttpError(400, '邀请码不可用')
  if (invite.expiresAt && invite.expiresAt.getTime() < Date.now()) throw createHttpError(400, '邀请码已过期')
  if (invite.usedCount >= invite.maxUses) throw createHttpError(400, '邀请码使用次数已达上限')
}

async function consumeInviteCode(inviteCode, userId, tx = prisma) {
  const code = normalizeInviteCode(inviteCode)
  if (!code) {
    throw createHttpError(400, '邀请码不能为空')
  }

  const invite = await tx.inviteCode.findUnique({ where: { code } })
  ensureInviteUsable(invite)

  const nextUsedCount = invite.usedCount + 1
  const nextStatus = nextUsedCount >= invite.maxUses ? 'USED' : invite.status

  await tx.inviteCode.update({
    where: { id: invite.id },
    data: {
      usedCount: nextUsedCount,
      usedById: userId,
      status: nextStatus,
    },
  })
}

async function register({ username, email, password, inviteCode, defaultRoleCode = null }) {
  const normalizedUsername = String(username || '').trim()
  const normalizedEmail = String(email || '').trim().toLowerCase()
  const normalizedPassword = String(password || '')

  if (!normalizedUsername || normalizedUsername.length < 3) {
    throw createHttpError(400, '用户名至少 3 位')
  }
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    throw createHttpError(400, '邮箱格式不正确')
  }
  if (!normalizedPassword || normalizedPassword.length < 6) {
    throw createHttpError(400, '密码至少 6 位')
  }

  const normalizedInviteCode = normalizeInviteCode(inviteCode)
  if (!normalizedInviteCode) {
    throw createHttpError(400, '邀请码不能为空')
  }

  const existing = await prisma.user.findFirst({
    where: {
      OR: [
        { username: normalizedUsername },
        { email: normalizedEmail },
      ],
    },
    select: { id: true },
  })

  if (existing) {
    throw createHttpError(409, '用户名或邮箱已存在')
  }

  const passwordHash = await bcrypt.hash(normalizedPassword, 10)

  const inviteSnapshot = await prisma.inviteCode.findUnique({
    where: { code: normalizedInviteCode },
  })
  ensureInviteUsable(inviteSnapshot)

  let roleConnect
  if (defaultRoleCode) {
    const role = await prisma.role.findFirst({
      where: { code: defaultRoleCode },
      select: { id: true },
    })
    if (role) {
      roleConnect = { create: [{ roleId: role.id }] }
    }
  }

  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        username: normalizedUsername,
        email: normalizedEmail,
        passwordHash,
        status: 'ACTIVE',
        roles: roleConnect,
      },
      select: { id: true },
    })

    await consumeInviteCode(normalizedInviteCode, created.id, tx)

    return created
  })

  await writeAuditLog({
    userId: user.id,
    action: 'auth.register',
    resource: 'user',
    resourceId: user.id,
    detail: {
      username: normalizedUsername,
      email: normalizedEmail,
    },
  })

  return issueTokensAndUser(user.id)
}

async function login({ account, password }) {
  const normalizedAccount = String(account || '').trim()
  const normalizedPassword = String(password || '')

  if (!normalizedAccount || !normalizedPassword) {
    throw createHttpError(400, '账号和密码不能为空')
  }

  const user = await prisma.user.findFirst({
    where: {
      OR: [
        { username: normalizedAccount },
        { email: normalizedAccount.toLowerCase() },
      ],
    },
  })

  if (!user) throw createHttpError(401, '账号或密码错误')
  if (user.status !== 'ACTIVE') throw createHttpError(403, '账号已被禁用')

  const pass = await bcrypt.compare(normalizedPassword, user.passwordHash)
  if (!pass) throw createHttpError(401, '账号或密码错误')

  await writeAuditLog({
    userId: user.id,
    action: 'auth.login',
    resource: 'user',
    resourceId: user.id,
  })

  return issueTokensAndUser(user.id)
}

async function refreshAuth(refreshToken) {
  const token = String(refreshToken || '').trim()
  if (!token) throw createHttpError(401, '刷新令牌缺失')

  let payload
  try {
    payload = verifyRefreshToken(token)
  } catch (_error) {
    throw createHttpError(401, '刷新令牌无效或已过期')
  }

  if (payload.type !== 'refresh') {
    throw createHttpError(401, '刷新令牌类型错误')
  }

  const tokenHash = hashToken(token)
  const record = await prisma.refreshToken.findFirst({
    where: {
      userId: payload.sub,
      tokenHash,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
  })

  if (!record) {
    throw createHttpError(401, '刷新令牌不可用')
  }

  await prisma.refreshToken.update({
    where: { id: record.id },
    data: { revokedAt: new Date() },
  })

  return issueTokensAndUser(payload.sub)
}

async function logout(refreshToken) {
  const token = String(refreshToken || '').trim()
  if (!token) return

  await prisma.refreshToken.updateMany({
    where: {
      tokenHash: hashToken(token),
      revokedAt: null,
    },
    data: {
      revokedAt: new Date(),
    },
  })
}

async function listInviteCodes({ page = 1, pageSize = 20 }) {
  const safePage = Math.max(1, Number(page) || 1)
  const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20))
  const skip = (safePage - 1) * safeSize

  const [total, items] = await Promise.all([
    prisma.inviteCode.count(),
    prisma.inviteCode.findMany({
      skip,
      take: safeSize,
      orderBy: { createdAt: 'desc' },
    }),
  ])

  return {
    page: safePage,
    pageSize: safeSize,
    total,
    pageCount: Math.max(1, Math.ceil(total / safeSize)),
    items,
  }
}

function randomCode(prefix = 'ELYSANIME') {
  const raw = crypto.randomBytes(6).toString('hex').toUpperCase()
  return `${prefix}-${raw}`
}

async function createInviteCode({ code, maxUses = 1, expiresAt = null, createdById = null }) {
  const normalizedCode = normalizeInviteCode(code) || randomCode('EA')
  const safeMaxUses = Math.max(1, Number(maxUses) || 1)

  return prisma.inviteCode.create({
    data: {
      code: normalizedCode,
      maxUses: safeMaxUses,
      status: 'ACTIVE',
      expiresAt: expiresAt ? new Date(expiresAt) : null,
      createdById,
    },
  })
}

async function batchCreateInviteCodes({ count = 5, maxUses = 1, expiresAt = null, createdById = null }) {
  const safeCount = Math.max(1, Math.min(100, Number(count) || 5))
  const safeMaxUses = Math.max(1, Number(maxUses) || 1)
  const parsedExpiry = expiresAt ? new Date(expiresAt) : null

  const codes = []
  for (let i = 0; i < safeCount; i++) {
    codes.push({
      code: randomCode('EA'),
      maxUses: safeMaxUses,
      status: 'ACTIVE',
      expiresAt: parsedExpiry,
      createdById,
    })
  }

  await prisma.inviteCode.createMany({ data: codes })

  return prisma.inviteCode.findMany({
    where: { code: { in: codes.map((c) => c.code) } },
    orderBy: { createdAt: 'desc' },
  })
}

module.exports = {
  register,
  login,
  refreshAuth,
  logout,
  listInviteCodes,
  createInviteCode,
  batchCreateInviteCodes,
  issueTokensAndUser,
}
