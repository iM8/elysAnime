const axios = require('axios')
const { prisma } = require('../../db/prisma')
const { createHttpError } = require('../shared/errors')
const { writeAuditLog } = require('../audit/auditService')

function parseProviderList(payload) {
  if (Array.isArray(payload?.list)) return payload.list

  if (typeof payload === 'string') {
    const text = payload.trim()
    if (text.startsWith('{') || text.startsWith('[')) {
      try {
        const parsed = JSON.parse(text)
        if (Array.isArray(parsed?.list)) return parsed.list
      } catch (_error) {}
    }
  }

  return null
}

function normalizeProtocol(value) {
  const target = String(value || '').trim().toUpperCase()
  if (!target) return 'MAC_CMS'
  if (target === 'MAC_CMS') return target
  throw createHttpError(400, '仅支持 MAC_CMS 协议')
}

function normalizeHeaders(value) {
  if (!value) return null
  if (typeof value === 'object' && !Array.isArray(value)) return value

  try {
    const parsed = JSON.parse(String(value))
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed
    }
  } catch (_error) {}

  throw createHttpError(400, 'headersJson 格式无效，必须是 JSON 对象')
}

function normalizeBaseUrl(value) {
  const baseUrl = String(value || '').trim()
  if (!/^https?:\/\//i.test(baseUrl)) {
    throw createHttpError(400, 'baseUrl 必须是 http(s) 地址')
  }
  return baseUrl
}

async function listResourceApis({ page = 1, pageSize = 20, enabled = '' } = {}) {
  const safePage = Math.max(1, Number(page) || 1)
  const safePageSize = Math.max(1, Math.min(100, Number(pageSize) || 20))
  const skip = (safePage - 1) * safePageSize

  const where = {}
  if (enabled === 'true' || enabled === true) where.enabled = true
  if (enabled === 'false' || enabled === false) where.enabled = false

  const [total, items] = await Promise.all([
    prisma.resourceApi.count({ where }),
    prisma.resourceApi.findMany({
      where,
      skip,
      take: safePageSize,
      orderBy: [{ enabled: 'desc' }, { priority: 'asc' }, { createdAt: 'desc' }],
    }),
  ])

  return {
    page: safePage,
    pageSize: safePageSize,
    total,
    pageCount: Math.max(1, Math.ceil(total / safePageSize)),
    items,
  }
}

async function createResourceApi(payload, actorId = null) {
  const created = await prisma.resourceApi.create({
    data: {
      name: String(payload.name || '').trim() || '未命名资源API',
      protocol: normalizeProtocol(payload.protocol),
      baseUrl: normalizeBaseUrl(payload.baseUrl),
      enabled: payload.enabled !== false,
      priority: Math.max(1, Number(payload.priority) || 100),
      timeoutMs: Math.max(1000, Math.min(30000, Number(payload.timeoutMs) || 12000)),
      headersJson: normalizeHeaders(payload.headersJson),
      createdById: actorId,
      updatedById: actorId,
    },
  })

  await writeAuditLog({
    userId: actorId,
    action: 'resource.api.create',
    resource: 'resource_api',
    resourceId: created.id,
    detail: {
      name: created.name,
      protocol: created.protocol,
      baseUrl: created.baseUrl,
    },
  })

  return created
}

async function updateResourceApi(id, payload, actorId = null) {
  const existing = await prisma.resourceApi.findUnique({ where: { id } })
  if (!existing) throw createHttpError(404, '资源 API 不存在')

  const updated = await prisma.resourceApi.update({
    where: { id },
    data: {
      name: payload.name !== undefined ? String(payload.name || '').trim() : undefined,
      protocol: payload.protocol !== undefined ? normalizeProtocol(payload.protocol) : undefined,
      baseUrl: payload.baseUrl !== undefined ? normalizeBaseUrl(payload.baseUrl) : undefined,
      enabled: payload.enabled !== undefined ? payload.enabled === true : undefined,
      priority: payload.priority !== undefined ? Math.max(1, Number(payload.priority) || 100) : undefined,
      timeoutMs: payload.timeoutMs !== undefined
        ? Math.max(1000, Math.min(30000, Number(payload.timeoutMs) || 12000))
        : undefined,
      headersJson: payload.headersJson !== undefined ? normalizeHeaders(payload.headersJson) : undefined,
      updatedById: actorId,
    },
  })

  await writeAuditLog({
    userId: actorId,
    action: 'resource.api.update',
    resource: 'resource_api',
    resourceId: updated.id,
    detail: {
      name: updated.name,
      protocol: updated.protocol,
      enabled: updated.enabled,
      priority: updated.priority,
    },
  })

  return updated
}

async function setResourceApiStatus(id, enabled, actorId = null) {
  const existing = await prisma.resourceApi.findUnique({ where: { id } })
  if (!existing) throw createHttpError(404, '资源 API 不存在')

  const updated = await prisma.resourceApi.update({
    where: { id },
    data: {
      enabled: enabled === true,
      updatedById: actorId,
    },
  })

  await writeAuditLog({
    userId: actorId,
    action: 'resource.api.status',
    resource: 'resource_api',
    resourceId: updated.id,
    detail: { enabled: updated.enabled },
  })

  return updated
}

async function testResourceApi(id, payload = {}) {
  const api = await prisma.resourceApi.findUnique({ where: { id } })
  if (!api) throw createHttpError(404, '资源 API 不存在')

  const keyword = String(payload.keyword || '测试').trim() || '测试'
  const timeout = Math.max(1000, Math.min(30000, Number(payload.timeoutMs) || api.timeoutMs || 12000))

  const startedAt = Date.now()

  try {
    const response = await axios.get(api.baseUrl, {
      params: {
        ac: 'detail',
        wd: keyword,
        pg: 1,
      },
      headers: {
        'User-Agent': 'elysAnime/1.0',
        ...(api.headersJson && typeof api.headersJson === 'object' ? api.headersJson : {}),
      },
      timeout,
    })

    const elapsedMs = Date.now() - startedAt
    const list = parseProviderList(response.data)
    if (!list) {
      return {
        ok: false,
        elapsedMs,
        keyword,
        statusCode: response.status,
        message: '接口返回非标准 JSON，当前协议无法解析',
        responseSnippet: typeof response.data === 'string'
          ? response.data.slice(0, 300)
          : response.data,
      }
    }

    return {
      ok: true,
      elapsedMs,
      keyword,
      statusCode: response.status,
      resultCount: list.length,
      sample: list.slice(0, 3).map((item) => ({
        vodId: String(item?.vod_id || ''),
        title: item?.vod_name || '',
        remarks: item?.vod_remarks || '',
      })),
    }
  } catch (error) {
    return {
      ok: false,
      elapsedMs: Date.now() - startedAt,
      keyword,
      message: error.message || '请求失败',
      statusCode: error.response?.status || null,
      responseSnippet: typeof error.response?.data === 'string'
        ? error.response.data.slice(0, 300)
        : error.response?.data || null,
    }
  }
}

async function getEnabledResourceApis(apiIds = null) {
  const where = {
    enabled: true,
  }

  if (Array.isArray(apiIds) && apiIds.length) {
    where.id = { in: apiIds }
  }

  return prisma.resourceApi.findMany({
    where,
    orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
  })
}

module.exports = {
  listResourceApis,
  createResourceApi,
  updateResourceApi,
  setResourceApiStatus,
  testResourceApi,
  getEnabledResourceApis,
}
