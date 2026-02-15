const bcrypt = require('bcryptjs')
const { prisma } = require('../../db/prisma')
const { createHttpError } = require('../shared/errors')

async function getProfile(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      username: true,
      email: true,
      status: true,
      createdAt: true,
    },
  })

  if (!user) throw createHttpError(404, '用户不存在')
  return user
}

async function changePassword(userId, oldPassword, newPassword) {
  const normalizedOld = String(oldPassword || '')
  const normalizedNew = String(newPassword || '')

  if (!normalizedOld) throw createHttpError(400, '旧密码不能为空')
  if (!normalizedNew || normalizedNew.length < 6) throw createHttpError(400, '新密码至少 6 位')

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, passwordHash: true },
  })

  if (!user) throw createHttpError(404, '用户不存在')

  const match = await bcrypt.compare(normalizedOld, user.passwordHash)
  if (!match) throw createHttpError(400, '旧密码不正确')

  const passwordHash = await bcrypt.hash(normalizedNew, 10)
  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash },
  })

  return { ok: true }
}

async function saveWatchProgress(userId, payload) {
  const animeId = String(payload.animeId || '').trim()
  if (!animeId) throw createHttpError(400, 'animeId 不能为空')

  const provider = String(payload.provider || '').trim()
  const sourceIndex = Math.max(0, Number(payload.sourceIndex) || 0)
  const episodeIndex = Math.max(0, Number(payload.episodeIndex) || 0)
  const title = String(payload.title || '').trim()
  const cover = String(payload.cover || '').trim()
  const episodeTitle = String(payload.episodeTitle || '').trim()
  const lastEpisodeNumber = Math.max(0, Number(payload.lastEpisodeNumber) || 0)

  return prisma.watchHistory.upsert({
    where: {
      userId_animeId: { userId, animeId },
    },
    create: {
      userId,
      animeId,
      provider,
      sourceIndex,
      episodeIndex,
      title,
      cover,
      episodeTitle,
      lastEpisodeNumber,
    },
    update: {
      provider,
      sourceIndex,
      episodeIndex,
      title,
      cover,
      episodeTitle,
      lastEpisodeNumber,
    },
  })
}

async function listWatchHistory(userId, { page = 1, pageSize = 20 } = {}) {
  const safePage = Math.max(1, Number(page) || 1)
  const safeSize = Math.max(1, Math.min(50, Number(pageSize) || 20))
  const skip = (safePage - 1) * safeSize

  const [total, items] = await Promise.all([
    prisma.watchHistory.count({ where: { userId } }),
    prisma.watchHistory.findMany({
      where: { userId },
      skip,
      take: safeSize,
      orderBy: { updatedAt: 'desc' },
    }),
  ])

  return {
    page: safePage,
    pageSize: safeSize,
    total,
    pageCount: Math.max(1, Math.ceil(total / safeSize)),
    items: items.map((item) => ({
      id: item.id,
      animeId: item.animeId,
      provider: item.provider,
      sourceIndex: item.sourceIndex,
      episodeIndex: item.episodeIndex,
      title: item.title,
      cover: item.cover,
      episodeTitle: item.episodeTitle,
      lastEpisodeNumber: item.lastEpisodeNumber,
      updatedAt: item.updatedAt,
    })),
  }
}

async function clearWatchHistory(userId) {
  await prisma.watchHistory.deleteMany({ where: { userId } })
  return { ok: true }
}

module.exports = {
  getProfile,
  changePassword,
  saveWatchProgress,
  listWatchHistory,
  clearWatchHistory,
}
