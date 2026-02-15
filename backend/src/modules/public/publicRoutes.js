const express = require('express')
const {
  getPublicHome,
  getPublicColumn,
  getPublicAnime,
  searchPublicAnime,
  getPublicHomeColumns,
} = require('./publicService')

const router = express.Router()

router.get('/home', async (_req, res, next) => {
  try {
    const data = await getPublicHome()
    res.json(data)
  } catch (error) {
    next(error)
  }
})

router.get('/home-columns', async (req, res, next) => {
  try {
    const limit = req.query.limit
    const data = await getPublicHomeColumns(limit)
    res.json({ columns: data })
  } catch (error) {
    next(error)
  }
})

router.get('/columns/:slug', async (req, res, next) => {
  try {
    const data = await getPublicColumn(String(req.params.slug || ''), {
      page: req.query.page,
      pageSize: req.query.pageSize,
      hasResource: req.query.hasResource,
      resourceStatus: req.query.resourceStatus,
      state: req.query.state,
      keyword: req.query.keyword,
      year: req.query.year,
      category: req.query.category,
      area: req.query.area,
      season: req.query.season,
      letter: req.query.letter,
      by: req.query.by,
    })

    res.json(data)
  } catch (error) {
    next(error)
  }
})

router.get('/anime/:id', async (req, res, next) => {
  try {
    const data = await getPublicAnime(String(req.params.id || ''))
    res.json(data)
  } catch (error) {
    next(error)
  }
})

router.get('/search', async (req, res, next) => {
  try {
    const data = await searchPublicAnime({
      keyword: req.query.keyword,
      page: req.query.page,
      pageSize: req.query.pageSize,
    })
    res.json(data)
  } catch (error) {
    next(error)
  }
})

module.exports = router
