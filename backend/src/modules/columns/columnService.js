const { prisma } = require('../../db/prisma')
const { createHttpError } = require('../shared/errors')
const { writeAuditLog } = require('../audit/auditService')

const RECENT_UPDATES_SLUG = 'recent-updates'
const HOME_SWIPER_SLUG = 'home-swiper'
const SYSTEM_MANAGED_EDIT_LOCKED_SLUGS = new Set([RECENT_UPDATES_SLUG, HOME_SWIPER_SLUG])

function normalizeSlug(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

async function listColumns() {
  return prisma.column.findMany({
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    include: {
      _count: {
        select: { items: true },
      },
    },
  })
}

async function createColumn(payload = {}, actorId = null) {
  const name = String(payload.name || '').trim()
  if (!name) throw createHttpError(400, '栏目名称不能为空')

  const slug = normalizeSlug(payload.slug || name)
  if (!slug) throw createHttpError(400, '栏目 slug 无效')

  const maxRow = await prisma.column.aggregate({ _max: { sortOrder: true } })
  const nextSort = (maxRow._max.sortOrder ?? -1) + 1

  const created = await prisma.column.create({
    data: {
      name,
      slug,
      description: String(payload.description || '').trim(),
      enabled: payload.enabled !== false,
      sortOrder: nextSort,
      allowNoResource: payload.allowNoResource !== false,
    },
  })

  await writeAuditLog({
    userId: actorId,
    action: 'column.create',
    resource: 'column',
    resourceId: created.id,
    detail: created,
  })

  return created
}

async function updateColumn(id, payload = {}, actorId = null) {
  const existing = await prisma.column.findUnique({ where: { id } })
  if (!existing) throw createHttpError(404, '栏目不存在')
  if (SYSTEM_MANAGED_EDIT_LOCKED_SLUGS.has(existing.slug)) {
    if (existing.slug === RECENT_UPDATES_SLUG) {
      throw createHttpError(400, '最近更新为系统自动栏目，不支持后台编辑')
    }
    if (existing.slug === HOME_SWIPER_SLUG) {
      throw createHttpError(400, '首页轮播为系统栏目，不支持后台编辑')
    }
    throw createHttpError(400, '系统栏目不支持后台编辑')
  }

  const data = {}
  if (payload.name !== undefined) {
    const name = String(payload.name || '').trim()
    if (!name) throw createHttpError(400, '栏目名称不能为空')
    data.name = name
  }
  if (payload.slug !== undefined) {
    const slug = normalizeSlug(payload.slug)
    if (!slug) throw createHttpError(400, '栏目 slug 无效')
    data.slug = slug
  }
  if (payload.description !== undefined) data.description = String(payload.description || '').trim()
  if (payload.enabled !== undefined) data.enabled = payload.enabled === true
  if (payload.sortOrder !== undefined) data.sortOrder = Math.max(0, Number(payload.sortOrder) || 0)
  if (payload.allowNoResource !== undefined) data.allowNoResource = payload.allowNoResource === true

  const updated = await prisma.column.update({
    where: { id },
    data,
  })

  await writeAuditLog({
    userId: actorId,
    action: 'column.update',
    resource: 'column',
    resourceId: updated.id,
    detail: data,
  })

  return updated
}

async function deleteColumn(id, actorId = null) {
  const existing = await prisma.column.findUnique({ where: { id } })
  if (!existing) throw createHttpError(404, '栏目不存在')
  if (SYSTEM_MANAGED_EDIT_LOCKED_SLUGS.has(existing.slug)) {
    throw createHttpError(400, '系统托管栏目不能删除')
  }

  await prisma.column.delete({ where: { id } })

  await writeAuditLog({
    userId: actorId,
    action: 'column.delete',
    resource: 'column',
    resourceId: id,
    detail: { name: existing.name, slug: existing.slug },
  })

  return { success: true }
}

async function batchAssignColumnItems(columnId, payload = {}, actorId = null) {
  const column = await prisma.column.findUnique({ where: { id: columnId } })
  if (!column) throw createHttpError(404, '栏目不存在')
  if (column.slug === RECENT_UPDATES_SLUG) {
    throw createHttpError(400, '最近更新为系统自动栏目，不支持手动分配')
  }

  const animeIds = Array.isArray(payload.animeIds)
    ? payload.animeIds.map((id) => String(id || '').trim()).filter(Boolean)
    : []

  if (!animeIds.length) throw createHttpError(400, 'animeIds 不能为空')

  const pinned = payload.pinned === true
  const baseSort = Math.max(0, Number(payload.sortOrder) || 0)
  const publishAt = payload.publishAt ? new Date(payload.publishAt) : null

  const rows = animeIds.map((animeId, index) => ({
    columnId,
    animeId,
    pinned,
    sortOrder: baseSort + index,
    publishAt,
  }))

  const result = await prisma.$transaction(
    rows.map((row) => prisma.columnItem.upsert({
      where: {
        columnId_animeId: {
          columnId: row.columnId,
          animeId: row.animeId,
        },
      },
      update: {
        pinned: row.pinned,
        sortOrder: row.sortOrder,
        publishAt: row.publishAt,
      },
      create: row,
    }))
  )

  await writeAuditLog({
    userId: actorId,
    action: 'column.batch.assign',
    resource: 'column',
    resourceId: columnId,
    detail: {
      animeIds,
      pinned,
      sortOrder: baseSort,
      publishAt,
    },
  })

  return {
    count: result.length,
  }
}

async function reorderColumns(orderedIds = [], actorId = null) {
  if (!Array.isArray(orderedIds) || !orderedIds.length) {
    throw createHttpError(400, '排序列表不能为空')
  }

  await prisma.$transaction(
    orderedIds.map((id, index) =>
      prisma.column.update({
        where: { id: String(id) },
        data: { sortOrder: index },
      })
    )
  )

  await writeAuditLog({
    userId: actorId,
    action: 'column.reorder',
    resource: 'column',
    resourceId: null,
    detail: { orderedIds },
  })

  return { success: true }
}

module.exports = {
  listColumns,
  createColumn,
  updateColumn,
  deleteColumn,
  batchAssignColumnItems,
  reorderColumns,
}
