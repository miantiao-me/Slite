import { afterEach, describe, expect, it } from 'vite-plus/test'

import { fetch, server, useTestServer } from '../utils'

useTestServer()

afterEach(async () => {
  await server.restart()
})

describe('GET /api/config', () => {
  it('returns public runtime config without authentication and prefers SLITE_* over NUXT_*', async () => {
    await server.restart({
      NUXT_PUBLIC_HOME_URL: 'https://legacy.example.com',
      SLITE_HOME_URL: 'https://slite.example.com',
      SLITE_DOMAINS: 'go.example.com, s.example.org',
      SLITE_LINK_PROXY_ENABLED: 'true',
      SLITE_IMPORT_BATCH_LIMIT: '80',
    })

    const res = await fetch('/api/config')
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')

    const body = (await res.json()) as Record<string, unknown>
    expect(body).toMatchObject({
      homeURL: 'https://slite.example.com',
      domains: 'go.example.com, s.example.org',
      linkProxyEnabled: true,
      importBatchLimit: 80,
    })
    expect(body).not.toHaveProperty('siteToken')
    expect(body).not.toHaveProperty('webhookSecret')
  })

  it('redirects / when SLITE_HOME_URL is set', async () => {
    await server.restart({ SLITE_HOME_URL: 'https://slite-home.example.com' })

    const res = await fetch('/', { redirect: 'manual' })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('https://slite-home.example.com')
  })
})
