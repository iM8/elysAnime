function normalizeTitle(text) {
    return String(text || '').toLowerCase()
        .replace(/[\s\-_·・:：!！?？。、，,.;；()（）\[\]【】「」『』"'\/～~]/g, '').trim()
}
function extractCjk(text) {
    return String(text || '').replace(/[^\u4e00-\u9fff\u3400-\u4dbf]/g, '')
}
function removeSeasonSuffix(title) {
    if (!title) return ''
    return String(title)
        .replace(/\s*(第[0-9一二三四五六七八九十]+[期季]|[0-9]+nd|[0-9]+rd|[0-9]+th|[0-9]+st)\s*/gi, '')
        .replace(/\s*(season\s*\d+|\d+\s*season)/gi, '')
        .replace(/\s*第?\d+期?\s*$/g, '').trim()
}
function cjkOverlapRatio(a, b) {
    if (!a || !b) return 0
    const shorter = a.length <= b.length ? a : b
    const longer = a.length <= b.length ? b : a
    if (!shorter.length) return 0
    let matched = 0
    const longerChars = new Set(longer)
    for (const ch of shorter) { if (longerChars.has(ch)) matched += 1 }
    return matched / shorter.length
}
function scoreMatchSingle(title, providerName) {
    const titleNorm = normalizeTitle(title)
    const providerNorm = normalizeTitle(providerName)
    const titleCjk = extractCjk(title)
    const providerCjk = extractCjk(providerName)
    const titleBase = normalizeTitle(removeSeasonSuffix(title))
    const providerBase = normalizeTitle(removeSeasonSuffix(providerName))
    if (titleNorm && providerNorm && titleNorm === providerNorm) return 100
    if (titleBase && providerBase && titleBase === providerBase) return 88
    if (titleNorm && providerNorm) {
        if (titleNorm.includes(providerNorm) || providerNorm.includes(titleNorm)) {
            const shorter = Math.min(titleNorm.length, providerNorm.length)
            const longer = Math.max(titleNorm.length, providerNorm.length)
            if (shorter >= 3 && shorter / longer >= 0.3) return 84
            if (shorter >= 2) return 76
        }
    }
    if (titleBase && providerBase && titleBase.length >= 3 && providerBase.length >= 3) {
        if (titleBase.includes(providerBase) || providerBase.includes(titleBase)) return 78
    }
    if (titleCjk && providerCjk && titleCjk.length >= 2 && providerCjk.length >= 2) {
        if (providerCjk.includes(titleCjk) || titleCjk.includes(providerCjk)) return 72
    }
    if (titleCjk.length >= 2 && providerCjk.length >= 2) {
        const ratio = cjkOverlapRatio(titleCjk, providerCjk)
        if (ratio >= 0.8) return 68
        if (ratio >= 0.6) return 60
        if (ratio >= 0.4 && Math.min(titleCjk.length, providerCjk.length) >= 3) return 52
    }
    return 0
}

const tests = [
    ['地狱模式 ～喜欢速通游戏的玩家在废设定异世界无双～', '地狱模式～喜欢速通游戏的玩家在废设定异世界无双～', 'exact'],
    ['转生贵族的异世界冒险录', '转生贵族的异世界冒险录 自由自在的天赐之力', 'substring'],
    ['鬼灭之刃', '鬼灭之刃 柱训练篇', 'base+season'],
    ['鬼灭之刃 柱训练篇', '鬼灭之刃 无限列车篇', 'diff season'],
    ['进击的巨人', '进击的巨人 最终季', 'base match'],
    ['我的英雄学院', '我的英雄学院 第七季', 'exact base'],
    ['无职转生', '无职转生 到了异世界就拿出真本事', 'cjk contain'],
    ['某科学的超电磁炮', '某科的超电磁炮T', 'near match'],
]

tests.forEach(([anime, resource, desc]) => {
    const score = scoreMatchSingle(anime, resource)
    console.log(`${String(score).padStart(3)} | ${desc.padEnd(15)} | ${anime} vs ${resource}`)
})
