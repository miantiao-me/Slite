import { request as httpRequest } from 'node:http'

import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'

import { UpstreamProxy } from './helpers/upstream-proxy'
import { deleteStoredLinks, fetch, postJson, putJson, server, useTestServer } from './utils'

function requestWithHost(path: string, headers: Record<string, string>) {
  const target = new URL(path, server.url)
  return new Promise<{
    status: number
    headers: Record<string, string | string[] | undefined>
    body: string
  }>((resolve, reject) => {
    const req = httpRequest(
      {
        hostname: target.hostname,
        port: target.port,
        path: `${target.pathname}${target.search}`,
        method: 'GET',
        headers,
      },
      (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => (body += chunk))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }))
      },
    )
    req.on('error', reject)
    req.end()
  })
}

const createdSlugs: string[] = []

useTestServer()

afterAll(async () => {
  await deleteStoredLinks(createdSlugs)
})

describe('/', () => {
  it('redirects CriOS user agent to apple URL', async () => {
    const slug = `crios-apple-${crypto.randomUUID()}`
    const apple = 'https://apps.apple.com/app/sink-test'

    const createResponse = await postJson('/api/link/create', {
      url: 'https://example.com',
      slug,
      apple,
    })
    expect(createResponse.status).toBe(201)
    createdSlugs.push(slug)
    const createData = (await createResponse.json()) as { link: { apple?: string } }
    expect(createData.link.apple).toBe(apple)

    const response = await fetch(`/${slug}`, {
      redirect: 'manual',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/147 Version/11.1.1 Safari/605.1.15',
      },
    })

    expect(response.status).toBe(301)
    expect(response.headers.get('Location')).toBe(apple)
  })

  it('merges request query parameters into a target that already has a query', async () => {
    const slug = `redirect-query-${crypto.randomUUID()}`
    const targetUrl = 'https://example.com/landing?source=original&shared=target'

    const createResponse = await postJson('/api/link/create', {
      url: targetUrl,
      slug,
      redirectWithQuery: true,
    })
    expect(createResponse.status).toBe(201)
    createdSlugs.push(slug)

    const response = await fetch(`/${slug}?campaign=summer&shared=request`, { redirect: 'manual' })

    expect(response.status).toBe(301)
    expect(response.headers.get('Location')).toBe(
      'https://example.com/landing?source=original&shared=request&campaign=summer',
    )
  })

  it('applies redirectWithQuery to a device destination', async () => {
    const slug = `device-query-${crypto.randomUUID()}`
    const apple = 'https://apps.apple.com/app#reviews'

    const createResponse = await postJson('/api/link/create', {
      url: 'https://example.com/default',
      slug,
      apple,
      redirectWithQuery: true,
    })
    expect(createResponse.status).toBe(201)
    createdSlugs.push(slug)

    const response = await fetch(`/${slug}?campaign=summer&shared=request`, {
      redirect: 'manual',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/147 Version/11.1.1 Mobile/15E148 Safari/604.1',
      },
    })

    expect(response.status).toBe(301)
    expect(response.headers.get('Location')).toBe(
      'https://apps.apple.com/app?campaign=summer&shared=request#reviews',
    )
  })

  it('merges request query parameters into a device destination that already has a query and fragment', async () => {
    const slug = `device-query-existing-${crypto.randomUUID()}`
    const apple = 'https://apps.apple.com/app?source=original&shared=target#reviews'

    const createResponse = await postJson('/api/link/create', {
      url: 'https://example.com/default',
      slug,
      apple,
      redirectWithQuery: true,
    })
    expect(createResponse.status).toBe(201)
    createdSlugs.push(slug)

    const response = await fetch(`/${slug}?campaign=summer&shared=request`, {
      redirect: 'manual',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      },
    })

    expect(response.status).toBe(301)
    expect(response.headers.get('Location')).toBe(
      'https://apps.apple.com/app?source=original&shared=request&campaign=summer#reviews',
    )
  })

  it('applies redirectWithQuery to a Google device destination', async () => {
    const slug = `device-query-android-${crypto.randomUUID()}`
    const google = 'https://play.google.com/store/apps/details?id=com.example&hl=en'

    const createResponse = await postJson('/api/link/create', {
      url: 'https://example.com/default',
      slug,
      google,
      redirectWithQuery: true,
    })
    expect(createResponse.status).toBe(201)
    createdSlugs.push(slug)

    const response = await fetch(`/${slug}?utm_source=test`, {
      redirect: 'manual',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
      },
    })

    expect(response.status).toBe(301)
    expect(response.headers.get('Location')).toBe(
      'https://play.google.com/store/apps/details?id=com.example&hl=en&utm_source=test',
    )
  })

  it('returns OG HTML to social bots while redirecting regular browsers', async () => {
    const slug = `social-og-${crypto.randomUUID()}`
    const targetUrl = 'https://example.com/social-target'

    const createResponse = await postJson('/api/link/create', {
      url: targetUrl,
      slug,
      title: 'Social preview title',
      description: 'Social preview description',
    })
    expect(createResponse.status).toBe(201)
    createdSlugs.push(slug)

    const botResponse = await fetch(`/${slug}`, {
      redirect: 'manual',
      headers: { 'User-Agent': 'Twitterbot/1.0' },
    })
    const html = await botResponse.text()
    expect(botResponse.status).toBe(200)
    expect(botResponse.headers.get('Content-Type')).toContain('text/html')
    expect(html).toContain('<meta property="og:title" content="Social preview title">')
    expect(html).toContain('<meta property="og:description" content="Social preview description">')
    expect(html).toContain(`content="1;url=${targetUrl}"`)

    const browserResponse = await fetch(`/${slug}`, {
      redirect: 'manual',
      headers: { 'User-Agent': 'Mozilla/5.0' },
    })
    expect(browserResponse.status).toBe(301)
    expect(browserResponse.headers.get('Location')).toBe(targetUrl)
  })

  it('ignores client-supplied country headers even when proxy trust is enabled', async () => {
    const slug = `geo-cn-${crypto.randomUUID()}`
    const cnUrl = 'https://cn.example.com/landing'

    const createResponse = await postJson('/api/link/create', {
      url: 'https://example.com/default',
      slug,
      geo: { CN: cnUrl },
    })
    expect(createResponse.status).toBe(201)
    createdSlugs.push(slug)

    await server.restart({ NUXT_TRUST_PROXY: 'true' })
    try {
      const response = await fetch(`/${slug}`, {
        headers: { 'cf-ipcountry': 'CN', 'cf-region': 'California', 'cf-ipcity': 'San Francisco' },
      })

      expect(response.status).toBe(301)
      expect(response.headers.get('Location')).toBe('https://example.com/default')
    } finally {
      await server.restart()
    }
  })

  it('redirects to default URL without trusted country data', async () => {
    const slug = `geo-default-${crypto.randomUUID()}`
    const defaultUrl = 'https://example.com/default'

    const createResponse = await postJson('/api/link/create', {
      url: defaultUrl,
      slug,
      geo: { CN: 'https://cn.example.com/landing' },
    })
    expect(createResponse.status).toBe(201)
    createdSlugs.push(slug)

    const response = await fetch(`/${slug}`)

    expect(response.status).toBe(301)
    expect(response.headers.get('Location')).toBe(defaultUrl)
  })

  it('shows the default URL in unsafe warning without trusted country data', async () => {
    const slug = `unsafe-geo-${crypto.randomUUID()}`
    const cnUrl = 'https://cn.example.com/unsafe'

    const createResponse = await postJson('/api/link/create', {
      url: 'https://example.com/default',
      slug,
      unsafe: true,
      geo: { CN: cnUrl },
    })
    expect(createResponse.status).toBe(201)
    createdSlugs.push(slug)

    const response = await fetch(`/${slug}`)
    const html = await response.text()

    expect(response.status).toBe(200)
    expect(html).toContain('https://example.com/default')
  })

  it('adds viewport meta to cloaked links for mobile browsers (fixes #301)', async () => {
    const slug = `cloaking-viewport-${crypto.randomUUID()}`
    const targetUrl = 'https://example.com/mobile-target'

    const createResponse = await postJson('/api/link/create', {
      url: targetUrl,
      slug,
      cloaking: true,
    })
    expect(createResponse.status).toBe(201)
    createdSlugs.push(slug)

    const response = await fetch(`/${slug}`, { redirect: 'manual' })
    const html = await response.text()

    expect(response.status).toBe(200)
    expect(html).toContain('<meta name="viewport" content="width=device-width,initial-scale=1">')
    expect(html).toContain(`<iframe src="${targetUrl}"`)
    expect(html).toContain('allow-top-navigation-by-user-activation')
    expect(html).toContain('allow-downloads')
    expect(html).toContain('allow-modals')
  })

  it('renders the custom favicon on cloaked, password, and unsafe warning pages', async () => {
    const cloakSlug = `cloaking-favicon-${crypto.randomUUID()}`
    const favicon = `/_assets/images/${cloakSlug}/icon.png`

    expect(
      (
        await postJson('/api/link/create', {
          url: 'https://example.com/favicon-target',
          slug: cloakSlug,
          cloaking: true,
          favicon,
        })
      ).status,
    ).toBe(201)
    createdSlugs.push(cloakSlug)

    const cloakResponse = await fetch(`/${cloakSlug}`, { redirect: 'manual' })
    expect(cloakResponse.status).toBe(200)
    expect(await cloakResponse.text()).toContain(`<link rel="icon" href="${server.url}${favicon}">`)

    const gatedSlug = `gated-favicon-${crypto.randomUUID()}`
    expect(
      (
        await postJson('/api/link/create', {
          url: 'https://example.com/gated-target',
          slug: gatedSlug,
          password: 'secret',
          unsafe: true,
          favicon,
        })
      ).status,
    ).toBe(201)
    createdSlugs.push(gatedSlug)

    const passwordHtml = await (await fetch(`/${gatedSlug}`, { redirect: 'manual' })).text()
    expect(passwordHtml).toContain(`<link rel="icon" href="${favicon}">`)

    const warningHtml = await (
      await fetch(`/${gatedSlug}`, {
        method: 'POST',
        redirect: 'manual',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ password: 'secret' }),
      })
    ).text()
    expect(warningHtml).toContain(`<link rel="icon" href="${favicon}">`)
  })

  it('prefers device redirect when geo rules are configured', async () => {
    const slug = `device-over-geo-${crypto.randomUUID()}`
    const apple = 'https://apps.apple.com/app/sink-test-priority'

    const createResponse = await postJson('/api/link/create', {
      url: 'https://example.com/default',
      slug,
      apple,
      geo: { CN: 'https://cn.example.com/landing' },
    })
    expect(createResponse.status).toBe(201)
    createdSlugs.push(slug)

    const options: RequestInit = {
      redirect: 'manual',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/147 Version/11.1.1 Mobile/15E148 Safari/604.1',
      },
    }
    const response = await fetch(`/${slug}`, options as RequestInit)

    expect(response.status).toBe(301)
    expect(response.headers.get('Location')).toBe(apple)
  })
})

describe('password protected redirect', { concurrent: false }, () => {
  it('shows password page without password, rejects wrong password, and redirects with correct password', async () => {
    const password = 'redirect-secret123'
    const payload = {
      url: 'https://example.com/redirect-target',
      slug: `redirect-password-${crypto.randomUUID()}`,
      password,
    }

    const createResponse = await postJson('/api/link/create', payload)
    expect(createResponse.status).toBe(201)
    createdSlugs.push(payload.slug)

    const passwordPageResponse = await fetch(`/${payload.slug}`, { redirect: 'manual' })
    expect(passwordPageResponse.status).toBe(200)
    expect(await passwordPageResponse.text()).toContain('Password Required')

    const wrongPasswordResponse = await fetch(`/${payload.slug}`, {
      redirect: 'manual',
      headers: { 'x-link-password': 'wrong-password' },
    })
    expect(wrongPasswordResponse.status).toBe(403)

    const correctPasswordResponse = await fetch(`/${payload.slug}`, {
      redirect: 'manual',
      headers: { 'x-link-password': password },
    })
    expect(correctPasswordResponse.status).toBeGreaterThanOrEqual(300)
    expect(correctPasswordResponse.status).toBeLessThan(400)
    expect(correctPasswordResponse.headers.get('location')).toBe(payload.url)
  })

  it('carries a valid password through unsafe confirmation and redirects after confirmation', async () => {
    const slug = `password-unsafe-${crypto.randomUUID()}`
    const password = 'unsafe-secret123'
    const targetUrl = 'https://example.com/confirmed-target'
    const createResponse = await postJson('/api/link/create', {
      url: targetUrl,
      slug,
      password,
      unsafe: true,
    })
    expect(createResponse.status).toBe(201)
    createdSlugs.push(slug)

    const passwordResponse = await fetch(`/${slug}`, { redirect: 'manual' })
    expect(passwordResponse.status).toBe(200)
    expect(await passwordResponse.text()).toContain('Password Required')

    const warningResponse = await fetch(`/${slug}`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ password }),
    })
    const warningHtml = await warningResponse.text()
    expect(warningResponse.status).toBe(200)
    expect(warningHtml).toContain('Potentially Unsafe Link')
    expect(warningHtml).toContain(`<input type="hidden" name="password" value="${password}">`)
    expect(warningHtml).toContain('<input type="hidden" name="confirm" value="true">')

    const confirmedResponse = await fetch(`/${slug}`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ password, confirm: 'true' }),
    })
    expect(confirmedResponse.status).toBe(301)
    expect(confirmedResponse.headers.get('Location')).toBe(targetUrl)
  })
})

// The test network routes validated *.test connections to the local upstream.
describe('reverse proxy mode', { concurrent: false }, () => {
  const upstream = new UpstreamProxy()

  beforeAll(async () => {
    await upstream.start()
    await server.restart({
      ...upstream.childEnv(),
      NUXT_PUBLIC_LINK_PROXY_ENABLED: 'true',
    })
  })

  afterAll(async () => {
    await server.restart()
    await upstream.stop()
  })

  async function createProxyLink(
    url: string,
    extra: Record<string, unknown> = {},
  ): Promise<string> {
    const slug = `proxy-${crypto.randomUUID()}`
    const response = await postJson('/api/link/create', { url, slug, proxy: true, ...extra })
    expect(response.status).toBe(201)
    createdSlugs.push(slug)
    return slug
  }

  it('proxies request to destination URL when proxy is enabled', async () => {
    upstream.handlers.set(
      'upstream.test',
      () =>
        new Response('proxied upstream body', {
          headers: { 'Content-Type': 'text/plain' },
        }),
    )
    const slug = await createProxyLink('http://upstream.test/')

    const response = await fetch(`/${slug}`, { redirect: 'manual' })
    expect(response.status).toBe(200)
    expect(response.headers.get('location')).toBeNull()
    expect(await response.text()).toBe('proxied upstream body')
    expect(upstream.callsFor('upstream.test').length).toBe(1)
  })

  it('serves OG HTML to social bots instead of proxying', async () => {
    upstream.handlers.set('og-proxy.test', () => new Response('must not be fetched'))
    const slug = await createProxyLink('http://og-proxy.test/', { title: 'Proxied preview title' })

    const response = await fetch(`/${slug}`, {
      redirect: 'manual',
      headers: { 'User-Agent': 'Twitterbot/1.0' },
    })
    expect(response.status).toBe(200)
    expect(await response.text()).toContain(
      '<meta property="og:title" content="Proxied preview title">',
    )
    expect(upstream.callsFor('og-proxy.test').length).toBe(0)
  })

  it('degrades a stored proxy link to a plain redirect while the flag is off', async () => {
    upstream.handlers.set('degraded.test', () => new Response('must not be fetched'))
    const slug = await createProxyLink('http://degraded.test/landing')

    await server.restart({ ...upstream.childEnv(), NUXT_PUBLIC_LINK_PROXY_ENABLED: 'false' })
    try {
      const response = await fetch(`/${slug}`, { redirect: 'manual' })
      expect(response.status).toBe(301)
      expect(response.headers.get('location')).toBe('http://degraded.test/landing')
      expect(upstream.callsFor('degraded.test').length).toBe(0)
    } finally {
      await server.restart({ ...upstream.childEnv(), NUXT_PUBLIC_LINK_PROXY_ENABLED: 'true' })
    }
  })

  it('refuses to proxy private or local targets', async () => {
    const blockedTargets = [
      'http://127.0.0.1:9/',
      'http://10.0.0.1/',
      'http://192.168.1.1/',
      'http://169.254.169.254/latest/meta-data',
      'http://localhost/',
      'http://[::1]/',
      'http://[::ffff:127.0.0.1]/',
      'http://[fc00::1]/',
    ]

    for (const url of blockedTargets) {
      const slug = await createProxyLink(url)
      const response = await fetch(`/${slug}`, { redirect: 'manual' })
      expect(response.status, url).toBe(403)
    }
  })

  it('does not forward credential headers to the proxy target', async () => {
    upstream.handlers.set(
      'headers.test',
      (request) =>
        new Response(
          JSON.stringify({
            headers: Object.fromEntries(request.headers.entries()),
          }),
          {
            headers: { 'Content-Type': 'application/json' },
          },
        ),
    )
    const slug = await createProxyLink('http://headers.test/headers')

    const response = await fetch(`/${slug}`, {
      redirect: 'manual',
      headers: {
        Authorization: 'Bearer api-token',
        Cookie: 'session=secret',
        'X-Link-Password': 'link-secret',
        'X-Forwarded-For': '1.2.3.4',
        'X-Real-Ip': '5.6.7.8',
        'CF-Ray': 'abcdef-SJC',
        'X-Custom-Header': 'custom-value',
        'User-Agent': 'SliteProxyTest/1.0',
      },
    })
    expect(response.status).toBe(200)

    const { headers: echoed } = (await response.json()) as { headers: Record<string, string> }
    const echoedNames = Object.keys(echoed)
    // Authorization follows the request; cookie/cf-*/x-link-*/spoofable
    // forwarding headers are dropped and the proxy recomputes its own.
    expect(echoed.authorization).toBe('Bearer api-token')
    expect(echoedNames).not.toContain('cookie')
    expect(echoedNames).not.toContain('x-link-password')
    expect(echoedNames).not.toContain('x-real-ip')
    expect(echoedNames).not.toContain('cf-ray')
    // Without NUXT_TRUST_PROXY the forwarded IP is the real socket peer; the
    // client's spoofable x-forwarded-for value is never reflected upstream.
    expect(echoed['x-forwarded-for']).not.toBe('1.2.3.4')
    expect(echoed['x-forwarded-for']).toBeTruthy()
    expect(echoed['x-custom-header']).toBe('custom-value')
    expect(echoed['user-agent']).toBe('SliteProxyTest/1.0')
  })

  it('streams proxied request bodies including binary payloads', async () => {
    const received: { body: Uint8Array; contentType: string | null } = {
      body: new Uint8Array(),
      contentType: null,
    }
    upstream.handlers.set('echo.test', async (request) => {
      received.body = new Uint8Array(await request.arrayBuffer())
      received.contentType = request.headers.get('content-type')
      return new Response('ok')
    })
    const slug = await createProxyLink('http://echo.test/upload')

    const payload = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0xfe, 0x00])
    const response = await fetch(`/${slug}`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: payload,
    })

    expect(response.status).toBe(200)
    expect([...received.body]).toEqual([...payload])
    expect(received.contentType).toBe('application/octet-stream')
  })

  it('validates redirected destinations and strips cross-origin credentials', async () => {
    upstream.handlers.set('first.test', () => Response.redirect('http://second.test/'))
    upstream.handlers.set('second.test', (request) =>
      Response.json(Object.fromEntries(request.headers)),
    )
    const slug = await createProxyLink('http://first.test/')
    const result = await fetch(`/${slug}`, {
      headers: { Authorization: 'Bearer fixture', 'X-Api-Key': 'fixture' },
    })
    expect(result.status).toBe(200)
    const headers = await result.json()
    expect(headers).not.toHaveProperty('authorization')
    expect(headers).not.toHaveProperty('x-api-key')
    upstream.handlers.set('first.test', () => Response.redirect('http://127.0.0.1/'))
    expect((await fetch(`/${slug}`)).status).toBe(502)
  })

  it('stops after five upstream redirects', async () => {
    upstream.handlers.set('loop.test', () => Response.redirect('http://loop.test/'))
    const slug = await createProxyLink('http://loop.test/')
    expect((await fetch(`/${slug}`)).status).toBe(502)
    expect(upstream.callsFor('loop.test')).toHaveLength(6)
  })

  it('supports OPTIONS requests through the proxy', async () => {
    upstream.handlers.set(
      'options.test',
      () =>
        new Response(null, {
          status: 204,
          headers: { Allow: 'GET, POST, OPTIONS' },
        }),
    )
    const slug = await createProxyLink('http://options.test/resource')

    const response = await fetch(`/${slug}`, { method: 'OPTIONS', redirect: 'manual' })
    expect(response.status).toBe(204)
    expect(response.headers.get('allow')).toBe('GET, POST, OPTIONS')
  })

  it('sandboxes active proxied content alongside the upstream CSP', async () => {
    upstream.handlers.set(
      'sandbox.test',
      () =>
        new Response('<html><body>served</body></html>', {
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Security-Policy': 'script-src https://upstream.example',
            'Set-Cookie': 'session=evil',
          },
        }),
    )
    const slug = await createProxyLink('http://sandbox.test/page')

    const response = await fetch(`/${slug}`, { redirect: 'manual' })
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('served')

    expect(response.headers.get('content-security-policy')).toBe(
      'script-src https://upstream.example, sandbox',
    )
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('set-cookie')).toBeNull()
  })

  it('marks every proxied response nosniff and sandboxed', async () => {
    upstream.handlers.set(
      'types.test',
      () => new Response('<svg/>', { headers: { 'Content-Type': 'image/svg+xml' } }),
    )
    upstream.handlers.set(
      'binary.test',
      () =>
        new Response(new Uint8Array([1, 2, 3]), {
          headers: { 'Content-Type': 'application/octet-stream' },
        }),
    )
    const svgSlug = await createProxyLink('http://types.test/img.svg')
    const binSlug = await createProxyLink('http://binary.test/file.bin')

    const svgResponse = await fetch(`/${svgSlug}`, { redirect: 'manual' })
    expect(svgResponse.headers.get('content-security-policy')).toBe('sandbox')
    expect(svgResponse.headers.get('x-content-type-options')).toBe('nosniff')

    const binResponse = await fetch(`/${binSlug}`, { redirect: 'manual' })
    expect(binResponse.headers.get('content-security-policy')).toBe('sandbox')
    expect(binResponse.headers.get('x-content-type-options')).toBe('nosniff')
    expect(binResponse.headers.get('content-type')).toBe('application/octet-stream')
  })
})

describe('proxied link gates', { concurrent: false }, () => {
  const upstream = new UpstreamProxy()

  beforeAll(async () => {
    await upstream.start()
    await server.restart({
      ...upstream.childEnv(),
      NUXT_PUBLIC_LINK_PROXY_ENABLED: 'true',
    })
  })

  afterAll(async () => {
    await server.restart()
    await upstream.stop()
  })

  async function createProxyLink(
    url: string,
    extra: Record<string, unknown> = {},
  ): Promise<string> {
    const slug = `proxy-${crypto.randomUUID()}`
    const response = await postJson('/api/link/create', { url, slug, proxy: true, ...extra })
    expect(response.status).toBe(201)
    createdSlugs.push(slug)
    return slug
  }

  it('replays a confirmed password form as a bodyless GET so the password never reaches upstream', async () => {
    const seen = { method: '', hasBody: false }
    upstream.handlers.set('gated.test', (request) => {
      seen.method = request.method
      seen.hasBody = request.body !== null
      return new Response('secret content')
    })
    const password = 'proxy-secret123'
    const slug = await createProxyLink('http://gated.test/data', { password })

    const passwordPage = await fetch(`/${slug}`, { redirect: 'manual' })
    expect(passwordPage.status).toBe(200)
    expect(await passwordPage.text()).toContain('Password Required')
    expect(upstream.callsFor('gated.test').length).toBe(0)

    const formResponse = await fetch(`/${slug}`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ password }),
    })
    expect(formResponse.status).toBe(200)
    expect(await formResponse.text()).toBe('secret content')
    expect(formResponse.headers.get('cache-control')).toBe('private, no-store')
    expect(upstream.callsFor('gated.test').length).toBe(1)
    expect(seen.method).toBe('GET')
    expect(seen.hasBody).toBe(false)
  })

  it('proxies an unsafe link after the confirm form POST, as a bodyless GET', async () => {
    const seen = { method: '', hasBody: false }
    upstream.handlers.set('cached.test', (request) => {
      seen.method = request.method
      seen.hasBody = request.body !== null
      return new Response('<html>gated html</html>', {
        headers: {
          'Content-Type': 'text/html',
          'Cache-Control': 'public, max-age=3600',
          ETag: '"abc"',
        },
      })
    })
    const slug = await createProxyLink('http://cached.test/', { unsafe: true })

    const warning = await fetch(`/${slug}`, { redirect: 'manual' })
    expect(warning.status).toBe(200)
    expect(await warning.text()).toContain('Potentially Unsafe Link')
    expect(upstream.callsFor('cached.test').length).toBe(0)

    const confirmed = await fetch(`/${slug}`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ confirm: 'true' }),
    })
    expect(confirmed.status).toBe(200)
    expect(await confirmed.text()).toContain('gated html')
    expect(confirmed.headers.get('cache-control')).toBe('private, no-store')
    expect(confirmed.headers.get('etag')).toBe('"abc"')
    expect(confirmed.headers.get('content-security-policy')).toBe('sandbox')
    expect(seen.method).toBe('GET')
    expect(seen.hasBody).toBe(false)
  })

  it('still honors x-link-password header authentication on proxied links', async () => {
    upstream.handlers.set('api.test', () => new Response('api response'))
    const password = 'api-secret123'
    const slug = await createProxyLink('http://api.test/data', { password })

    const denied = await fetch(`/${slug}`, {
      redirect: 'manual',
      headers: { 'x-link-password': 'wrong' },
    })
    expect(denied.status).toBe(403)

    const allowed = await fetch(`/${slug}`, {
      redirect: 'manual',
      headers: { 'x-link-password': password },
    })
    expect(allowed.status).toBe(200)
    expect(await allowed.text()).toBe('api response')
    expect(allowed.headers.get('cache-control')).toBe('private, no-store')
  })

  it('streams POST bodies upstream when header credentials are provided', async () => {
    const received: { body: Uint8Array } = { body: new Uint8Array() }
    upstream.handlers.set('poststream.test', async (request) => {
      received.body = new Uint8Array(await request.arrayBuffer())
      return new Response('posted')
    })
    const password = 'post-secret123'
    const slug = await createProxyLink('http://poststream.test/api', { password, unsafe: true })

    // Header credentials take precedence: the JSON body is forwarded, not
    // consumed by the gate.
    const payload = JSON.stringify({ data: 'value' })
    const response = await fetch(`/${slug}`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/json',
        'x-link-password': password,
        'x-link-confirm': 'true',
      },
      body: payload,
    })
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('posted')
    expect(new TextDecoder().decode(received.body)).toBe(payload)
  })

  it('answers POSTs without credentials with the password page, not the upstream', async () => {
    upstream.handlers.set('denied.test', () => new Response('never reached'))
    const password = 'denied-secret123'
    const slug = await createProxyLink('http://denied.test/api', { password })

    const response = await fetch(`/${slug}`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ unauthenticated: true }),
    })
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('Password Required')
    expect(upstream.callsFor('denied.test').length).toBe(0)
  })
})

describe('not found redirect', { concurrent: false }, () => {
  const notFoundRedirect = 'https://example.com/not-found'

  beforeAll(async () => {
    await server.restart({ NUXT_NOT_FOUND_REDIRECT: notFoundRedirect })
  })

  afterAll(async () => {
    await server.restart()
  })

  it('redirects an unknown slug', async () => {
    const response = await fetch(`/missing-${crypto.randomUUID()}`, { redirect: 'manual' })
    expect(response.status).toBe(302)
    expect(response.headers.get('Location')).toBe(notFoundRedirect)
  })

  it.each(['!', '%C3%A4', 'caf%C3%A9', 'hello!world'])(
    'redirects a path that can never be a slug: /%s',
    async (slug) => {
      const response = await fetch(`/${slug}`, { redirect: 'manual' })
      expect(response.status).toBe(302)
      expect(response.headers.get('Location')).toBe(notFoundRedirect)
    },
  )

  it.each(['/favicon.ico', '/robots.txt', '/dashboard'])('leaves %s to the app', async (path) => {
    const response = await fetch(path, { redirect: 'manual' })
    expect(response.headers.get('Location')).not.toBe(notFoundRedirect)
  })
})

describe('global redirect with query', { concurrent: false }, () => {
  beforeAll(async () => {
    await server.restart({ NUXT_REDIRECT_WITH_QUERY: 'true' })
  })

  afterAll(async () => {
    await server.restart()
  })

  it('follows the global setting when omitted and respects an explicit false override', async () => {
    const slug = `global-query-${crypto.randomUUID()}`
    const targetUrl = 'https://example.com/landing'

    expect((await postJson('/api/link/create', { url: targetUrl, slug })).status).toBe(201)
    createdSlugs.push(slug)

    const inherited = await fetch(`/${slug}?ref=global`, { redirect: 'manual' })
    expect(inherited.status).toBe(301)
    expect(inherited.headers.get('Location')).toBe('https://example.com/landing?ref=global')

    expect(
      (await putJson('/api/link/edit', { url: targetUrl, slug, redirectWithQuery: false })).status,
    ).toBe(201)

    const disabled = await fetch(`/${slug}?ref=global`, { redirect: 'manual' })
    expect(disabled.status).toBe(301)
    expect(disabled.headers.get('Location')).toBe(targetUrl)

    expect((await putJson('/api/link/edit', { url: targetUrl, slug })).status).toBe(201)

    const restored = await fetch(`/${slug}?ref=global`, { redirect: 'manual' })
    expect(restored.status).toBe(301)
    expect(restored.headers.get('Location')).toBe('https://example.com/landing?ref=global')
  })
})

describe('multi-domain redirect matching', { concurrent: false }, () => {
  it('serves domain-scoped links only on their assigned host and respects NUXT_TRUST_PROXY', async () => {
    const scopedSlug = `domain-scoped-${crypto.randomUUID().slice(0, 8)}`
    const sharedSlug = `domain-shared-${crypto.randomUUID().slice(0, 8)}`

    expect(
      (
        await postJson('/api/link/create', {
          url: 'https://example.com/scoped',
          slug: scopedSlug,
          domain: 'go.example.com',
          password: 'secret',
        })
      ).status,
    ).toBe(201)
    createdSlugs.push(scopedSlug)

    expect(
      (
        await postJson('/api/link/create', {
          url: 'https://example.com/shared',
          slug: sharedSlug,
        })
      ).status,
    ).toBe(201)
    createdSlugs.push(sharedSlug)

    // Matching Host header (case-insensitive) reaches the link.
    const matched = await requestWithHost(`/${scopedSlug}`, {
      Host: 'GO.EXAMPLE.COM',
      'x-link-password': 'secret',
    })
    expect(matched.status).toBe(301)
    expect(matched.headers.location).toBe('https://example.com/scoped')

    // Mismatched Host returns 404 without exposing password protection, and ignores untrusted X-Forwarded-Host.
    const mismatched = await requestWithHost(`/${scopedSlug}`, {
      Host: 'other.example.com',
      'X-Forwarded-Host': 'go.example.com',
    })
    expect(mismatched.status).toBe(404)

    // Domainless link works on any Host.
    for (const host of ['go.example.com', 'other.example.com']) {
      const response = await requestWithHost(`/${sharedSlug}`, { Host: host })
      expect(response.status).toBe(301)
      expect(response.headers.location).toBe('https://example.com/shared')
    }

    // With NUXT_TRUST_PROXY=true, X-Forwarded-Host is trusted.
    await server.restart({ NUXT_TRUST_PROXY: 'true' })
    try {
      const forwardedMatch = await fetch(`/${scopedSlug}`, {
        redirect: 'manual',
        headers: {
          'X-Forwarded-Host': 'go.example.com',
          'x-link-password': 'secret',
        },
      })
      expect(forwardedMatch.status).toBe(301)
      expect(forwardedMatch.headers.get('Location')).toBe('https://example.com/scoped')
    } finally {
      await server.restart()
    }
  })
})

describe('disable social OpenGraph previews', { concurrent: false }, () => {
  it('suppresses OG previews for social bots when disabled per link while still redirecting browsers', async () => {
    const slug = `disable-og-link-${crypto.randomUUID().slice(0, 8)}`
    const targetUrl = 'https://example.com/secret-preview'

    expect(
      (
        await postJson('/api/link/create', {
          url: targetUrl,
          slug,
          title: 'Hidden Title',
          image: '/_assets/images/test/preview.png',
          disableOg: true,
        })
      ).status,
    ).toBe(201)
    createdSlugs.push(slug)

    const botResponse = await fetch(`/${slug}`, {
      redirect: 'manual',
      headers: { 'User-Agent': 'Twitterbot/1.0' },
    })
    expect(botResponse.status).toBe(200)
    expect(botResponse.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
    const botHtml = await botResponse.text()
    expect(botHtml).toContain('noindex, nofollow')
    expect(botHtml).not.toContain('og:image')
    expect(botHtml).not.toContain('og:title')
    expect(botHtml).not.toContain('Hidden Title')
    expect(botHtml).not.toContain(targetUrl)

    const browserResponse = await fetch(`/${slug}`, {
      redirect: 'manual',
      headers: { 'User-Agent': 'Mozilla/5.0' },
    })
    expect(browserResponse.status).toBe(301)
    expect(browserResponse.headers.get('Location')).toBe(targetUrl)
  })

  it('omits OG meta tags on cloaked pages when disableOg is active', async () => {
    const slug = `disable-og-cloak-${crypto.randomUUID().slice(0, 8)}`
    expect(
      (
        await postJson('/api/link/create', {
          url: 'https://example.com/cloaked',
          slug,
          title: 'Cloak Title',
          image: '/_assets/images/test/cloak.png',
          cloaking: true,
          disableOg: true,
        })
      ).status,
    ).toBe(201)
    createdSlugs.push(slug)

    const response = await fetch(`/${slug}`, {
      redirect: 'manual',
      headers: { 'User-Agent': 'Mozilla/5.0' },
    })
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).toContain('<iframe')
    expect(html).not.toContain('og:image')
    expect(html).not.toContain('twitter:image')
    expect(html).toContain('noindex, nofollow')
  })

  it('follows global NUXT_DISABLE_OG when unset and allows per-link override to re-enable previews', async () => {
    await server.restart({ NUXT_DISABLE_OG: 'true' })
    try {
      const slug = `disable-og-global-${crypto.randomUUID().slice(0, 8)}`
      const targetUrl = 'https://example.com/global-og'

      expect(
        (
          await postJson('/api/link/create', {
            url: targetUrl,
            slug,
            title: 'Global Test Title',
            image: '/_assets/images/test/global.png',
          })
        ).status,
      ).toBe(201)
      createdSlugs.push(slug)

      const blocked = await fetch(`/${slug}`, {
        redirect: 'manual',
        headers: { 'User-Agent': 'TelegramBot (like TwitterBot)' },
      })
      expect(blocked.status).toBe(200)
      const blockedHtml = await blocked.text()
      expect(blockedHtml).not.toContain('og:image')
      expect(blockedHtml).not.toContain('Global Test Title')

      expect(
        (
          await putJson('/api/link/edit', {
            url: targetUrl,
            slug,
            title: 'Global Test Title',
            image: '/_assets/images/test/global.png',
            disableOg: false,
          })
        ).status,
      ).toBe(201)

      const allowed = await fetch(`/${slug}`, {
        redirect: 'manual',
        headers: { 'User-Agent': 'TelegramBot (like TwitterBot)' },
      })
      expect(allowed.status).toBe(200)
      const allowedHtml = await allowed.text()
      expect(allowedHtml).toContain('og:image')
      expect(allowedHtml).toContain('Global Test Title')

      expect(
        (
          await putJson('/api/link/edit', {
            url: targetUrl,
            slug,
            title: 'Global Test Title',
            image: '/_assets/images/test/global.png',
          })
        ).status,
      ).toBe(201)

      const blockedAgain = await fetch(`/${slug}`, {
        redirect: 'manual',
        headers: { 'User-Agent': 'TelegramBot (like TwitterBot)' },
      })
      expect(blockedAgain.status).toBe(200)
      expect(await blockedAgain.text()).not.toContain('og:image')
    } finally {
      await server.restart()
    }
  })
})
