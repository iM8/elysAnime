const express = require('express')
const router = express.Router()
const { getLatestAnime, getAnimeSchedule, getAnimeCategories } = require('../providerService')

// GET /api/vod/latest
router.get('/latest', async (req, res, next) => {
    try {
        const providerId = req.query.provider
        const page = Number(req.query.page || 1)

        // Pass supported MacCMS filters
        const filters = {}
        // standard MacCMS params (might need adapter if provider uses different keys)
        if (req.query.type) filters.type = req.query.type // Maps to 't'
        if (req.query.year) filters.year = req.query.year
        if (req.query.area) filters.area = req.query.area
        if (req.query.lang) filters.lang = req.query.lang
        if (req.query.letter) filters.letter = req.query.letter

        const data = await getLatestAnime(providerId, page, filters)
        res.json(data)
    } catch (error) {
        next(error)
    }
})

// GET /api/vod/schedule
router.get('/schedule', async (req, res, next) => {
    try {
        const providerId = req.query.provider
        const schedule = await getAnimeSchedule(providerId)
        res.json({ schedule })
    } catch (error) {
        next(error)
    }
})
// GET /api/vod/categories
router.get('/categories', async (req, res, next) => {
    try {
        const providerId = req.query.provider
        const data = await getAnimeCategories(providerId)
        res.json({ categories: data })
    } catch (error) {
        next(error)
    }
})

module.exports = router
