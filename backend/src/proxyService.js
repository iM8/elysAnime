const axios = require('axios')
const { defaultProviders } = require('./config')

const M3U8_TYPES = [
  'application/vnd.apple.mpegurl',
  'application/x-mpegurl',
  'audio/mpegurl',
]

function isM3U8(contentType = '', url = '') {
  const normalized = contentType.toLowerCase()
  return M3U8_TYPES.some((type) => normalized.includes(type)) || /\.m3u8($|\?)/i.test(url)
}

function rewriteM3U8(content, targetUrl) {
  return content
    .split('\n')
    .map((line) => {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) {
        return line
      }

      try {
        const absoluteUrl = new URL(trimmed, targetUrl).toString()
        return `/api/proxy?target=${encodeURIComponent(absoluteUrl)}`
      } catch (error) {
        return line
      }
    })
    .join('\n')
}

function readProxyAllowedHosts() {
  const envHosts = String(process.env.PROXY_ALLOWED_HOSTS || '')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean)

  const providerHosts = defaultProviders
    .filter((provider) => provider.enabled)
    .map((provider) => {
      const baseUrl = String(provider?.baseUrl || '').trim()
      if (!baseUrl) return ''
      try {
        return new URL(baseUrl).hostname.toLowerCase()
      } catch (_error) {
        return ''
      }
    })
    .filter(Boolean)

  return [...new Set([...envHosts, ...providerHosts])]
}

function isProxyTargetAllowed(target) {
  let targetUrl
  try {
    targetUrl = new URL(String(target || '').trim())
  } catch (_error) {
    return false
  }

  const protocol = targetUrl.protocol.toLowerCase()
  if (!['http:', 'https:'].includes(protocol)) return false

  const host = targetUrl.hostname.toLowerCase()
  const allowedHosts = readProxyAllowedHosts()
  if (!allowedHosts.length) return false

  return allowedHosts.some((allowedHost) => {
    return host === allowedHost || host.endsWith(`.${allowedHost}`)
  })
}

async function proxyMedia(target) {
  const targetUrl = new URL(target)

  const response = await axios.get(targetUrl.toString(), {
    responseType: 'arraybuffer',
    timeout: 15000,
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      Referer: `${targetUrl.protocol}//${targetUrl.host}/`,
      Origin: `${targetUrl.protocol}//${targetUrl.host}`,
    },
  })

  const contentType = response.headers['content-type'] || ''
  const dataBuffer = Buffer.from(response.data)

  if (isM3U8(contentType, targetUrl.toString())) {
    const m3u8Content = dataBuffer.toString('utf-8')
    const rewritten = rewriteM3U8(m3u8Content, targetUrl.toString())

    return {
      contentType: 'application/vnd.apple.mpegurl; charset=utf-8',
      data: Buffer.from(rewritten, 'utf-8'),
    }
  }

  return {
    contentType: contentType || 'application/octet-stream',
    data: dataBuffer,
  }
}

module.exports = {
  isProxyTargetAllowed,
  proxyMedia,
}
