const axios = require('axios');

const provider = {
  id: 'demo',
  name: '示例资源',
  baseUrl: process.env.PROVIDER_INSPECT_BASE || 'https://example.invalid/provider/demo/api.php/provide/vod/',
}

async function fetchCategories() {
    try {
    const response = await axios.get(provider.baseUrl, {
      params: { ac: 'list' },
      timeout: 10000,
    })

    console.log('Categories:', JSON.stringify(response.data.class, null, 2))
  } catch (error) {
    console.error('Error fetching categories:', error.message)
  }
}
fetchCategories()
