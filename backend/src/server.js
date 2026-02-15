require('dotenv').config({ override: true })
const express = require('express')
const cors = require('cors')
const cookieParser = require('cookie-parser')

const {
  getProviders,
  getProviderOrThrow,
  getHomeData: getProviderHomeData,
  getDetailData: getProviderDetailData,
  searchAnime: searchProviderAnime,
  appConfig,
} = require('./providerService')
const { isProxyTargetAllowed, proxyMedia } = require('./proxyService')
const {
  getBangumiHomeData,
  getBangumiCatalog,
  getBangumiSubjectDetail,
  searchBangumiSubjects,
} = require('./bangumiService')

const vodRoutes = require('./routes/vodRoutes')

const authRoutes = require('./modules/auth/authRoutes')
const publicAuthRoutes = require('./modules/auth/publicAuthRoutes')
const frontendUserRoutes = require('./modules/frontendUser/frontendUserRoutes')
const resourceApiRoutes = require('./modules/resourceApi/resourceApiRoutes')
const resourceMatchRoutes = require('./modules/resourceMatch/resourceMatchRoutes')
const contentRoutes = require('./modules/content/contentRoutes')
const columnRoutes = require('./modules/columns/columnRoutes')
const publicRoutes = require('./modules/public/publicRoutes')
const statsRoutes = require('./modules/stats/statsRoutes')
const rbacAdminRoutes = require('./modules/rbac/rbacAdminRoutes')
const {
  getPublicHome,
  getPublicColumn,
  getPublicAnime,
  searchPublicAnime,
  getPublicRelatedRecommendations,
} = require('./modules/public/publicService')
const { scheduleQueue } = require('./modules/resourceMatch/resourceMatchService')
const { scheduleIngestQueue } = require('./modules/content/contentIngestService')
const { scheduleContentFollowup } = require('./modules/content/contentFollowupService')

const app = express()

app.use(cors({
  origin: true,
  credentials: true,
}))
app.use(express.json())
app.use(cookieParser())

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, timestamp: Date.now() })
})

app.use('/api/v1/public', publicRoutes)
app.use('/api/v1/auth', publicAuthRoutes)
app.use('/api/v1/user', frontendUserRoutes)
app.use('/api/v1/admin/auth', authRoutes)
app.use('/api/v1/admin/resource-apis', resourceApiRoutes)
app.use('/api/v1/admin/resource-match', resourceMatchRoutes)
app.use('/api/v1/admin/content', contentRoutes)
app.use('/api/v1/admin/columns', columnRoutes)
app.use('/api/v1/admin/stats', statsRoutes)
app.use('/api/v1/admin/rbac', rbacAdminRoutes)

app.get('/api/providers', (_req, res) => {
  const providers = getProviders().map(({ baseUrl, ...rest }) => rest)
  res.json({ providers })
})

app.get('/api/home', async (req, res, next) => {
  try {
    const useProviderMode = String(req.query.mode || '') === 'provider'
    if (useProviderMode) {
      const data = await getProviderHomeData(req.query.provider)
      return res.json(data)
    }

    const localData = await getPublicHome()
    if (Array.isArray(localData.latest) && localData.latest.length) {
      return res.json(localData)
    }

    const data = await getBangumiHomeData()
    return res.json(data)
  } catch (error) {
    next(error)
  }
})

app.get('/api/catalog', async (req, res, next) => {
  try {
    try {
      const local = await getPublicColumn('recent-updates', {
        page: req.query.page,
        pageSize: 24,
        hasResource: req.query.hasResource,
        resourceStatus: req.query.resourceStatus,
        state: req.query.state,
        keyword: req.query.keyword,
      })

      if (Array.isArray(local.items) && local.items.length) {
        return res.json({
          provider: { id: 'elysanime', name: 'elysAnime' },
          page: local.page,
          pageCount: local.pageCount,
          total: local.total,
          items: local.items,
        })
      }
    } catch (_error) {
      // Fallback to Bangumi below
    }

    const page = Number(req.query.page || 1)
    const data = await getBangumiCatalog(page, {
      year: req.query.year,
      category: req.query.category,
      area: req.query.area,
      season: req.query.season,
      letter: req.query.letter,
      state: req.query.state,
      by: req.query.by,
    })
    res.json(data)
  } catch (error) {
    next(error)
  }
})

app.get('/api/detail/:id', async (req, res, next) => {
  try {
    const rawId = String(req.params.id || '').trim()
    const isBangumiId = /^bgm-\d+$/i.test(rawId) || /^\d+$/.test(rawId)

    if (isBangumiId) {
      try {
        const local = await getPublicAnime(rawId)
        return res.json(local)
      } catch (error) {
        if (error.status !== 404) throw error

        const detail = await getBangumiSubjectDetail(rawId)
        return res.json({
          provider: {
            id: 'elysanime',
            name: 'elysAnime',
          },
          detail: {
            ...detail,
            id: `bgm-${detail.id}`,
            hasResource: false,
            resourceStatus: 'NONE',
            sources: [],
            resourceProviders: [],
            resourceMatches: [],
          },
        })
      }
    }

    const data = await getProviderDetailData(req.query.provider, rawId)
    data.detail.hasResource = Array.isArray(data.detail?.sources) && data.detail.sources.length > 0
    data.detail.resourceStatus = data.detail.hasResource ? 'READY' : 'NONE'
    res.json(data)
  } catch (error) {
    next(error)
  }
})

app.get('/api/detail/:id/recommendations', async (req, res, next) => {
  try {
    const rawId = String(req.params.id || '').trim()
    const cleanId = rawId.replace(/^bgm-/i, '').trim()
    const isBangumiId = /^\d+$/.test(cleanId)
    const limitRaw = Number(req.query.limit || 8)
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(20, Math.floor(limitRaw))) : 8

    if (!isBangumiId) {
      return res.json({
        provider: {
          id: 'bangumi',
          name: 'Bangumi',
        },
        id: rawId || '',
        items: [],
      })
    }

    const items = await getPublicRelatedRecommendations(cleanId, { limit })
    res.json({
      provider: {
        id: 'elysanime',
        name: 'elysAnime',
      },
      id: `bgm-${cleanId}`,
      items,
    })
  } catch (error) {
    next(error)
  }
})

app.get('/api/search', async (req, res, next) => {
  try {
    const keyword = String(req.query.keyword || '').trim()
    if (!keyword) {
      return res.status(400).json({ message: 'keyword 不能为空' })
    }

    const page = Number(req.query.page || 1)
    const useProviderMode = String(req.query.mode || '') === 'provider'

    if (useProviderMode) {
      const data = await searchProviderAnime(req.query.provider, keyword, page)
      return res.json(data)
    }

    try {
      const local = await searchPublicAnime({
        keyword,
        page,
      })

      if (Array.isArray(local.items) && local.items.length) {
        return res.json(local)
      }
    } catch (_error) {
      // fallback below
    }

    const data = await searchBangumiSubjects(keyword, page)
    res.json(data)
  } catch (error) {
    next(error)
  }
})

app.use('/api/vod', vodRoutes)

app.get('/api/proxy', async (req, res, next) => {
  try {
    const target = String(req.query.target || '').trim()
    if (!target || !/^https?:\/\//i.test(target)) {
      return res.status(400).json({ message: 'target 参数必须是 http(s) URL' })
    }
    if (!isProxyTargetAllowed(target)) {
      return res.status(403).json({ message: '代理目标不在允许名单，请先在后端配置合规来源域名' })
    }

    const media = await proxyMedia(target)
    res.setHeader('Content-Type', media.contentType)
    res.setHeader('Cache-Control', 'public, max-age=120')
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.send(media.data)
  } catch (error) {
    next(error)
  }
})

app.get('/api/provider/validate', (req, res, next) => {
  try {
    const provider = getProviderOrThrow(req.query.provider)
    res.json({ provider: { id: provider.id, name: provider.name } })
  } catch (error) {
    next(error)
  }
})

app.use((error, _req, res, _next) => {
  let status = error.status || 500
  let message = error.message || '服务器内部错误'
  const payload = { message }

  const rawMessage = String(error?.message || '')
  const rawCode = String(error?.code || '').trim().toUpperCase()
  const errorName = String(error?.name || '')
  const dbInitCodes = new Set(['P1000', 'P1001', 'P1002', 'P1003', 'P1008', 'P1010', 'P1017'])

  if (errorName.includes('PrismaClientKnownRequestError')) {
    if (rawCode === 'P2002') {
      status = 409
      message = '数据冲突：存在重复记录，请刷新后重试'
    } else if (rawCode === 'P2000') {
      status = 400
      message = '字段内容过长，请缩短后重试'
    } else if (rawCode === 'P2021' || rawCode === 'P2022') {
      status = 500
      message = '数据库结构未同步，请执行 prisma:push 和 seed 后重试'
    } else {
      status = Math.max(400, status)
      message = '数据库操作失败，请稍后重试'
    }
    payload.message = message
  }

  const prismaInitLike =
    rawMessage.includes('Environment variable not found: DATABASE_URL')
    || rawMessage.includes('Schema engine error')
    || rawMessage.includes("Can't reach database server")
    || dbInitCodes.has(rawCode)
    || errorName.includes('PrismaClientInitializationError')

  if (prismaInitLike) {
    message = '数据库不可用，请先配置 DATABASE_URL 并启动 MySQL，然后执行 prisma:push 和 seed'
    status = 500
    payload.message = message
  }

  if (!error.status && status >= 500 && !prismaInitLike && !errorName.includes('PrismaClientKnownRequestError')) {
    payload.message = '服务器内部错误，请稍后重试'
  }

  if (error.detail !== undefined) {
    payload.detail = error.detail
  }

  res.status(status).json(payload)
})

app.listen(appConfig.port, () => {
  scheduleQueue()
  scheduleIngestQueue()
  scheduleContentFollowup()
  console.log(`elysAnime backend running at http://localhost:${appConfig.port}`)
})
