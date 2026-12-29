import { once } from 'node:events'
import type { Server } from 'node:http'
import { createServer } from 'node:http'
import { join } from 'node:path'

import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vite-plus/test'

import { UNASSIGNED_OWNER } from '../../shared/types/link'
import { TestServer } from '../helpers/server'
import { TEST_PNG_BYTES } from '../utils'

const ALICE = 'alice@example.com'
const BOB = 'bob@example.com'
const ADMIN = 'admin@example.com'
const ISSUER = 'https://gateway.example.com/'
const AUDIENCE = 'slite-app-id'
const KEY_ID = 'slite-e2e-key'

let privateKey: CryptoKey
let jwksServer: Server
let jwksUrl = ''
const jwtServer = new TestServer()
const createdSlugs = new Set<string>()

function trackSlug(slug: string) {
  createdSlugs.add(slug)
  return slug
}

async function signToken(payload: Record<string, unknown>) {
  const now = Math.floor(Date.now() / 1000)
  return await new SignJWT(payload)
    .setProtectedHeader({ alg: 'RS256', kid: KEY_ID })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(now + 300)
    .sign(privateKey)
}

async function fetchAsUser(path: string, email: string, options?: RequestInit) {
  const token = await signToken({ sub: `id-${email}`, email })
  const headers = new Headers(options?.headers)
  headers.set('Cf-Access-Jwt-Assertion', token)
  return await globalThis.fetch(new URL(path, jwtServer.url), {
    redirect: 'manual',
    ...options,
    headers,
  })
}

async function fetchWithSiteToken(path: string, options?: RequestInit) {
  const headers = new Headers(options?.headers)
  headers.set('Authorization', `Bearer ${jwtServer.token}`)
  return await globalThis.fetch(new URL(path, jwtServer.url), {
    redirect: 'manual',
    ...options,
    headers,
  })
}

async function postJsonAsUser(path: string, email: string, body: unknown) {
  return await fetchAsUser(path, email, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
}

async function putJsonAsUser(path: string, email: string, body: unknown) {
  return await fetchAsUser(path, email, {
    method: 'PUT',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
}

async function postJsonAdmin(path: string, body: unknown) {
  return await fetchWithSiteToken(path, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
}

async function createLinkAsUser(email: string, overrides: Record<string, unknown> = {}) {
  const slug = trackSlug(`owner-${crypto.randomUUID()}`)
  const response = await postJsonAsUser('/api/link/create', email, {
    url: 'https://example.com',
    slug,
    ...overrides,
  })
  expect(response.status).toBe(201)
  const data = (await response.json()) as { link: { id: string; slug: string } }
  return data.link
}

async function createUnassignedLink() {
  const slug = trackSlug(`unassigned-${crypto.randomUUID()}`)
  const response = await postJsonAdmin('/api/link/create', {
    url: 'https://example.com/unassigned',
    slug,
  })
  expect(response.status).toBe(201)
  const data = (await response.json()) as { link: { id: string; slug: string } }
  return data.link
}

async function readSqliteOwner(slug: string): Promise<string | null | undefined> {
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(join(jwtServer.dataDir, 'slite.sqlite'), { readOnly: true })
  try {
    const row = db.prepare('SELECT owner_email FROM links WHERE slug = ?').get(slug) as
      | { owner_email: string | null }
      | undefined
    return row?.owner_email
  } finally {
    db.close()
  }
}

beforeAll(async () => {
  const pair = await generateKeyPair('RS256', { extractable: true })
  privateKey = pair.privateKey
  const publicJwk = await exportJWK(pair.publicKey)
  const jwksPayload = JSON.stringify({
    keys: [{ ...publicJwk, alg: 'RS256', kid: KEY_ID, use: 'sig' }],
  })

  jwksServer = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(jwksPayload)
  })
  jwksServer.listen(0, '127.0.0.1')
  await once(jwksServer, 'listening')
  const address = jwksServer.address()
  if (!address || typeof address === 'string') throw new Error('Failed to bind local JWKS server')
  jwksUrl = `http://127.0.0.1:${address.port}/jwks.json`

  await jwtServer.start({
    NUXT_AUTH_MODE: 'jwt',
    NUXT_AUTH_JWT_HEADER: 'Cf-Access-Jwt-Assertion',
    NUXT_AUTH_JWT_COOKIE: 'CF_Authorization',
    NUXT_AUTH_JWT_ISSUER: ISSUER,
    NUXT_AUTH_JWT_AUDIENCE: AUDIENCE,
    NUXT_AUTH_JWT_JWKS_URL: jwksUrl,
    NUXT_AUTH_JWT_ALGORITHMS: 'RS256',
    NUXT_AUTH_JWT_USER_CLAIM: 'sub',
    NUXT_AUTH_JWT_EMAIL_CLAIM: 'email',
    SLITE_AUTH_JWT_NAME_CLAIM: 'custom.preferred_username',
    NUXT_AUTH_JWT_SERVICE_CLAIM: 'common_name',
    NUXT_AUTH_JWT_LOGOUT_URL: '/cdn-cgi/access/logout',
    NUXT_ADMIN_EMAILS: ADMIN,
  })
})

afterEach(async () => {
  await Promise.all([...createdSlugs].map((slug) => postJsonAdmin('/api/link/delete', { slug })))
  createdSlugs.clear()
})

afterAll(async () => {
  await jwtServer.dispose()
  await new Promise<void>((resolve) => jwksServer.close(() => resolve()))
})

describe('jWT gateway authentication and session verification', () => {
  it('accepts only a verified identity with an empty site token', async () => {
    const server = new TestServer()
    try {
      await server.start(
        {
          NUXT_SITE_TOKEN: '',
          NUXT_AUTH_MODE: 'jwt',
          NUXT_AUTH_JWT_ISSUER: ISSUER,
          NUXT_AUTH_JWT_AUDIENCE: AUDIENCE,
          NUXT_AUTH_JWT_JWKS_URL: jwksUrl,
        },
        401,
      )
      const url = new URL('/api/verify', server.url)
      expect((await fetch(url)).status).toBe(401)
      const jwt = await signToken({ sub: 'alice', email: ALICE })
      const response = await fetch(url, { headers: { 'Cf-Access-Jwt-Assertion': jwt } })
      expect(await response.json()).toMatchObject({ userEmail: ALICE, isAdmin: false })
    } finally {
      await server.dispose()
    }
  })

  it('returns the nested display name without changing identity or granting admin access', async () => {
    const jwt = await signToken({
      sub: 'alice',
      email: ALICE,
      custom: { preferred_username: ADMIN },
    })
    const response = await fetch(new URL('/api/verify', jwtServer.url), {
      headers: { 'Cf-Access-Jwt-Assertion': jwt },
    })
    expect(await response.json()).toMatchObject({
      displayName: ADMIN,
      userID: 'alice',
      userEmail: ALICE,
      isAdmin: false,
    })
  })

  it('authenticates users, admins, cookies, and service tokens, and enforces CSRF rules', async () => {
    const aliceVerify = await fetchAsUser('/api/verify', ALICE)
    expect(aliceVerify.status).toBe(200)
    expect(await aliceVerify.json()).toMatchObject({
      authMethod: 'access-user',
      userEmail: ALICE,
      isAdmin: false,
      accessEnabled: true,
      accessLogoutUrl: '/cdn-cgi/access/logout',
    })

    const adminVerify = await fetchAsUser('/api/verify', ADMIN)
    expect(adminVerify.status).toBe(200)
    expect(await adminVerify.json()).toMatchObject({
      authMethod: 'access-user',
      userEmail: ADMIN,
      isAdmin: true,
      accessEnabled: true,
    })

    const serviceJwt = await signToken({ sub: '', common_name: 'ci-runner' })
    const serviceVerify = await globalThis.fetch(new URL('/api/verify', jwtServer.url), {
      headers: { 'Cf-Access-Jwt-Assertion': serviceJwt },
    })
    expect(serviceVerify.status).toBe(200)
    expect(await serviceVerify.json()).toMatchObject({
      authMethod: 'access-service',
      userID: 'root',
      isAdmin: true,
    })

    // Cookie authentication succeeds on GET and same-origin POST, but rejects originless POST.
    const cookieJwt = await signToken({ sub: 'u-alice', email: ALICE })
    const cookieGet = await globalThis.fetch(new URL('/api/verify', jwtServer.url), {
      headers: { Cookie: `CF_Authorization=${cookieJwt}` },
    })
    expect(cookieGet.status).toBe(200)

    const cookieUnsafeNoOrigin = await globalThis.fetch(
      new URL('/api/link/create', jwtServer.url),
      {
        method: 'POST',
        body: JSON.stringify({ url: 'https://example.com' }),
        headers: {
          'Content-Type': 'application/json',
          Cookie: `CF_Authorization=${cookieJwt}`,
        },
      },
    )
    expect(cookieUnsafeNoOrigin.status).toBe(403)

    const cookieSameOrigin = await globalThis.fetch(new URL('/api/link/create', jwtServer.url), {
      method: 'POST',
      body: JSON.stringify({
        url: 'https://example.com',
        slug: trackSlug(`cookie-${crypto.randomUUID()}`),
      }),
      headers: {
        'Content-Type': 'application/json',
        Cookie: `CF_Authorization=${cookieJwt}`,
        Origin: jwtServer.url,
      },
    })
    expect(cookieSameOrigin.status).toBe(201)
  })

  it('rejects proxy configuration by a regular user', async () => {
    const link = {
      url: 'https://example.com',
      slug: trackSlug(`proxy-${crypto.randomUUID()}`),
      proxy: true,
    }
    expect((await postJsonAsUser('/api/link/create', ALICE, link)).status).toBe(403)
    for (const name of ['create_link', 'upsert_link']) {
      const response = await fetchAsUser('/api/mcp', ALICE, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'Mcp-Protocol-Version': '2025-11-25',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name, arguments: link },
        }),
      })
      expect(response.status).toBe(200)
      expect(await response.text()).toContain(
        '403 Only administrators can configure reverse proxy links',
      )
    }
    const imported = await postJsonAsUser('/api/link/import', ALICE, [link])
    expect(await imported.json()).toMatchObject({ success: 0, failed: 1 })
    const existing = await createLinkAsUser(ALICE)
    expect(
      (await putJsonAsUser('/api/link/edit', ALICE, { ...existing, url: link.url, proxy: true }))
        .status,
    ).toBe(403)
  })

  it('rejects non-admin calls to admin-only endpoints with 403', async () => {
    expect((await postJsonAsUser('/api/backup', ALICE, {})).status).toBe(403)
    expect((await fetchAsUser('/api/link/owners', ALICE)).status).toBe(403)
    expect(
      (await postJsonAsUser('/api/link/owner', ALICE, { slug: 'any', ownerEmail: ALICE })).status,
    ).toBe(403)
  })
})

describe('multi-account link isolation and admin management', () => {
  it('isolates list, count, search, tags, and export per user while letting admins filter by owner', async () => {
    const tagAlice = `tag-a-${crypto.randomUUID().slice(0, 6)}`
    const tagBob = `tag-b-${crypto.randomUUID().slice(0, 6)}`
    const keyword = `iso-${crypto.randomUUID().slice(0, 8)}`
    const aliceLink = await createLinkAsUser(ALICE, { comment: keyword, tags: [tagAlice] })
    const bobLink = await createLinkAsUser(BOB, { comment: keyword, tags: [tagBob] })
    const unassignedLink = await createUnassignedLink()

    const aliceList = (await (
      await fetchAsUser('/api/link/list?limit=999&status=all', ALICE)
    ).json()) as { links: { slug: string; ownerEmail?: string | null }[] }
    expect(aliceList.links.map((l) => l.slug)).toContain(aliceLink.slug)
    expect(aliceList.links.map((l) => l.slug)).not.toContain(bobLink.slug)
    expect(aliceList.links.map((l) => l.slug)).not.toContain(unassignedLink.slug)
    expect(aliceList.links.find((l) => l.slug === aliceLink.slug)?.ownerEmail).toBeUndefined()

    const aliceExport = (await (
      await fetchAsUser('/api/link/export?status=all', ALICE)
    ).json()) as { links: { slug: string }[] }
    expect(aliceExport.links.map((l) => l.slug)).toEqual([aliceLink.slug])

    const aliceTags = (await (await fetchAsUser('/api/link/tags', ALICE)).json()) as {
      name: string
    }[]
    expect(aliceTags.map((t) => t.name)).toContain(tagAlice)
    expect(aliceTags.map((t) => t.name)).not.toContain(tagBob)

    const aliceSearch = (await (
      await fetchAsUser(`/api/link/search?q=${keyword}`, ALICE)
    ).json()) as { slug: string }[]
    expect(aliceSearch.map((l) => l.slug)).toEqual([aliceLink.slug])

    const aliceCount = (await (
      await fetchAsUser(`/api/link/count?q=${keyword}`, ALICE)
    ).json()) as { count: number }
    expect(aliceCount.count).toBe(1)

    // Non-admin owner query parameter is ignored.
    const aliceSpoof = (await (
      await fetchAsUser(`/api/link/list?owner=${encodeURIComponent(BOB)}`, ALICE)
    ).json()) as { links: { slug: string }[] }
    expect(aliceSpoof.links.map((l) => l.slug)).not.toContain(bobLink.slug)

    // Admin sees every link with ownerEmail and can filter by owner or unassigned.
    const adminAll = (await (
      await fetchWithSiteToken('/api/link/list?limit=999&status=all')
    ).json()) as { links: { slug: string; ownerEmail?: string | null }[] }
    expect(adminAll.links.find((l) => l.slug === aliceLink.slug)?.ownerEmail).toBe(ALICE)
    expect(adminAll.links.find((l) => l.slug === unassignedLink.slug)?.ownerEmail).toBeNull()

    const adminAliceOnly = (await (
      await fetchWithSiteToken(
        `/api/link/list?limit=999&status=all&owner=${encodeURIComponent(ALICE)}`,
      )
    ).json()) as { links: { slug: string }[] }
    expect(adminAliceOnly.links.map((l) => l.slug)).toContain(aliceLink.slug)
    expect(adminAliceOnly.links.map((l) => l.slug)).not.toContain(bobLink.slug)

    const adminUnassigned = (await (
      await fetchWithSiteToken(`/api/link/list?limit=999&status=all&owner=${UNASSIGNED_OWNER}`)
    ).json()) as { links: { slug: string }[] }
    expect(adminUnassigned.links.map((l) => l.slug)).toContain(unassignedLink.slug)
    expect(adminUnassigned.links.map((l) => l.slug)).not.toContain(aliceLink.slug)
  })

  it('enforces 404 on foreign query, edit, delete, upload, and analytics, and 409 on foreign upsert or expired reclaim', async () => {
    const link = await createLinkAsUser(ALICE)
    const unassigned = await createUnassignedLink()

    expect((await fetchAsUser(`/api/link/query?slug=${link.slug}`, BOB)).status).toBe(404)
    expect((await fetchAsUser(`/api/link/query?slug=${link.slug}`, ALICE)).status).toBe(200)
    expect((await fetchWithSiteToken(`/api/link/query?slug=${link.slug}`)).status).toBe(200)

    expect(
      (
        await putJsonAsUser('/api/link/edit', BOB, {
          slug: link.slug,
          url: 'https://hijacked.example.com',
        })
      ).status,
    ).toBe(404)
    expect(
      (
        await postJsonAsUser('/api/link/upsert', BOB, {
          slug: link.slug,
          url: 'https://hijacked.example.com',
        })
      ).status,
    ).toBe(409)
    expect(
      (
        await postJsonAsUser('/api/link/upsert', ALICE, {
          slug: link.slug,
          url: 'https://example.com',
        })
      ).status,
    ).toBe(200)

    const formData = new FormData()
    formData.append('file', new File([TEST_PNG_BYTES], 'test.png', { type: 'image/png' }))
    formData.append('slug', link.slug)
    expect(
      (await fetchAsUser('/api/upload/image', BOB, { method: 'POST', body: formData })).status,
    ).toBe(404)

    expect((await fetchAsUser(`/api/stats/counters?id=${link.id}`, BOB)).status).toBe(404)
    expect((await fetchAsUser(`/api/stats/counters?id=${unassigned.id}`, ALICE)).status).toBe(404)
    expect((await fetchAsUser(`/api/logs/events?id=${link.id}&limit=10`, BOB)).status).toBe(404)
    expect((await fetchAsUser(`/api/stats/counters?id=${link.id}`, ALICE)).status).toBe(200)
    expect((await fetchAsUser(`/api/stats/counters?id=${link.id}`, ADMIN)).status).toBe(200)

    expect((await postJsonAsUser('/api/link/delete', BOB, { slug: link.slug })).status).toBe(404)

    // Expire Alice's link directly in SQLite and verify Bob cannot reclaim it, while Alice can.
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(join(jwtServer.dataDir, 'slite.sqlite'))
    try {
      const past = Math.floor(Date.now() / 1000) - 60
      db.prepare('UPDATE links SET expiration = ?, effective_expires_at = ? WHERE slug = ?').run(
        past,
        past,
        link.slug,
      )
    } finally {
      db.close()
    }
    expect(
      (
        await postJsonAsUser('/api/link/create', BOB, {
          slug: link.slug,
          url: 'https://hijacked.example.com',
        })
      ).status,
    ).toBe(409)
    expect(
      (
        await postJsonAsUser('/api/link/create', ALICE, {
          slug: link.slug,
          url: 'https://reclaimed.example.com',
        })
      ).status,
    ).toBe(201)
  })

  it('lets admins reassign, unassign, and assign unassigned links', async () => {
    const link = await createLinkAsUser(ALICE)
    expect(
      (await postJsonAdmin('/api/link/owner', { slug: 'does-not-exist', ownerEmail: BOB })).status,
    ).toBe(404)
    expect(
      (await postJsonAdmin('/api/link/owner', { slug: link.slug, ownerEmail: 'not-an-email' }))
        .status,
    ).toBe(400)

    expect(
      (await postJsonAdmin('/api/link/owner', { slug: link.slug, ownerEmail: 'BOB@EXAMPLE.COM' }))
        .status,
    ).toBe(200)
    expect(await readSqliteOwner(link.slug)).toBe(BOB)
    expect((await fetchAsUser(`/api/link/query?slug=${link.slug}`, ALICE)).status).toBe(404)
    expect((await fetchAsUser(`/api/link/query?slug=${link.slug}`, BOB)).status).toBe(200)

    expect(
      (await postJsonAdmin('/api/link/owner', { slug: link.slug, ownerEmail: null })).status,
    ).toBe(200)
    expect(await readSqliteOwner(link.slug)).toBeNull()
    expect((await fetchAsUser(`/api/link/query?slug=${link.slug}`, BOB)).status).toBe(404)

    const unassigned = await createUnassignedLink()
    expect(
      (await postJsonAdmin('/api/link/owner', { slug: unassigned.slug, ownerEmail: ALICE })).status,
    ).toBe(200)
    expect((await fetchAsUser(`/api/link/query?slug=${unassigned.slug}`, ALICE)).status).toBe(200)

    const ownersResponse = await fetchWithSiteToken('/api/link/owners')
    expect(ownersResponse.status).toBe(200)
    const owners = (await ownersResponse.json()) as { email: string | null; count: number }[]
    expect(owners.some((o) => o.email === ALICE && o.count >= 1)).toBe(true)
  })
})
