const defaultProviders = [
  {
    id: 'feifan',
    name: '非凡资源',
    baseUrl: process.env.PROVIDER_FEIFAN_BASE || 'https://example.invalid/provider/feifan/api.php/provide/vod/',
    enabled: process.env.PROVIDER_FEIFAN_ENABLED === 'true',
  },
  {
    id: 'liangzi',
    name: '量子资源',
    baseUrl: process.env.PROVIDER_LIANGZI_BASE || 'https://example.invalid/provider/liangzi/api.php/provide/vod/',
    enabled: process.env.PROVIDER_LIANGZI_ENABLED === 'true',
  },
  {
    id: 'yinghua',
    name: '樱花资源',
    baseUrl: process.env.PROVIDER_YINGHUA_BASE || 'https://example.invalid/provider/yinghua/api.php/provide/vod/',
    enabled: process.env.PROVIDER_YINGHUA_ENABLED === 'true',
  },
  {
    id: 'jinying',
    name: '金鹰资源',
    baseUrl: process.env.PROVIDER_JINYING_BASE || 'https://example.invalid/provider/jinying/api.php/provide/vod/',
    enabled: process.env.PROVIDER_JINYING_ENABLED === 'true',
  },
]

const appConfig = {
  port: Number(process.env.PORT || 3000),
  requestTimeout: Number(process.env.REQUEST_TIMEOUT || 12000),
  cacheTtlMs: Number(process.env.CACHE_TTL_MS || 120000),
}

module.exports = {
  defaultProviders,
  appConfig,
}
