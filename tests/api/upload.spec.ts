import { mkdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { describe, expect, it } from 'vite-plus/test'

import { fetch, fetchWithAuth, postJson, server, TEST_PNG_BYTES, useTestServer } from '../utils'

useTestServer()

describe('/api/upload/image', () => {
  it('uploads and serves a PNG with immutable cache metadata', async () => {
    const formData = new FormData()
    const file = new File([TEST_PNG_BYTES], 'test.png', { type: 'image/png' })
    const slug = `upload-${crypto.randomUUID()}`
    formData.append('file', file)
    formData.append('slug', slug)

    let key: string | undefined
    try {
      const response = await fetchWithAuth('/api/upload/image', {
        method: 'POST',
        body: formData,
      })
      expect(response.status).toBe(200)

      const data = (await response.json()) as { url: string; key: string }
      key = data.key
      expect(data.url).toBe(`/_assets/${data.key}`)
      expect(data.key).toMatch(new RegExp(`^images/${slug}/[a-z0-9]+\\.png$`))

      const assetResponse = await fetch(data.url)
      expect(assetResponse.status).toBe(200)
      expect(new Uint8Array(await assetResponse.arrayBuffer())).toEqual(TEST_PNG_BYTES)
      expect(assetResponse.headers.get('Content-Type')).toBe('image/png')
      expect(assetResponse.headers.get('ETag')).toBeTruthy()
      expect(assetResponse.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable')
    } finally {
      if (key) await rm(join(server.dataDir, 'files', key), { force: true })
    }
  })

  it('stores and serves an ICO favicon with an .ico extension and image/x-icon content-type', async () => {
    const formData = new FormData()
    const slug = `upload-${crypto.randomUUID()}`
    formData.append(
      'file',
      new File([TEST_PNG_BYTES], 'favicon.ico', { type: 'image/vnd.microsoft.icon' }),
    )
    formData.append('slug', slug)
    formData.append('kind', 'favicon')

    let key: string | undefined
    try {
      const response = await fetchWithAuth('/api/upload/image', {
        method: 'POST',
        body: formData,
      })
      expect(response.status).toBe(200)

      const data = (await response.json()) as { url: string; key: string }
      key = data.key
      expect(key).toMatch(new RegExp(`^images/${slug}/[a-z0-9]+\\.ico$`))

      const assetResponse = await fetch(data.url)
      expect(assetResponse.status).toBe(200)
      expect(assetResponse.headers.get('Content-Type')).toBe('image/x-icon')
      expect(new Uint8Array(await assetResponse.arrayBuffer())).toEqual(TEST_PNG_BYTES)
    } finally {
      if (key) await rm(join(server.dataDir, 'files', key), { force: true })
    }
  })

  it('rejects ICO files for link preview images and SVG files for favicons', async () => {
    for (const [kind, file] of [
      ['image', new File(['ico'], 'favicon.ico', { type: 'image/x-icon' })],
      ['favicon', new File(['<svg/>'], 'favicon.svg', { type: 'image/svg+xml' })],
    ] as const) {
      const formData = new FormData()
      formData.append('file', file)
      formData.append('slug', 'test-slug')
      formData.append('kind', kind)

      const response = await fetchWithAuth('/api/upload/image', {
        method: 'POST',
        body: formData,
      })
      expect(response.status).toBe(400)
    }
  })

  it('rejects asset paths outside images', async () => {
    const response = await fetch('/_assets/documents/test.txt')
    expect(response.status).toBe(403)
  })

  it.each(['../escape', '..\\escape', '%2e%2e', '/absolute'])(
    'rejects traversal upload slug %s',
    async (slug) => {
      const body = new FormData()
      body.append('file', new File([TEST_PNG_BYTES], 'fixture.png', { type: 'image/png' }))
      body.append('slug', slug)
      expect((await fetchWithAuth('/api/upload/image', { method: 'POST', body })).status).toBe(400)
    },
  )

  it.each([
    '/_assets/images/test/%2e%2e%2f%2e%2e%2fslite.sqlite',
    '/_assets/images/test/%5c..%5cslite.sqlite',
    '/_assets/images/test/file.png%00',
  ])('rejects unsafe asset path %s', async (path) => {
    const response = await fetch(path)
    expect([400, 403, 404]).toContain(response.status)
  })

  it('returns 400 when file is missing', async () => {
    const formData = new FormData()
    formData.append('slug', 'test-slug')

    const response = await fetchWithAuth('/api/upload/image', {
      method: 'POST',
      body: formData,
    })
    expect(response.status).toBe(400)
  })

  it('returns 400 when slug is missing', async () => {
    const formData = new FormData()
    const file = new File(['test'], 'test.png', { type: 'image/png' })
    formData.append('file', file)

    const response = await fetchWithAuth('/api/upload/image', {
      method: 'POST',
      body: formData,
    })
    expect(response.status).toBe(400)
  })

  it('returns 400 for invalid file type', async () => {
    const formData = new FormData()
    const file = new File(['test content'], 'test.txt', { type: 'text/plain' })
    formData.append('file', file)
    formData.append('slug', 'test-slug')

    const response = await fetchWithAuth('/api/upload/image', {
      method: 'POST',
      body: formData,
    })
    expect(response.status).toBe(400)
  })

  it('returns 400 for file exceeding 5MB limit', async () => {
    const formData = new FormData()
    const largeContent = new Uint8Array(5 * 1024 * 1024 + 1)
    const file = new File([largeContent], 'large.png', { type: 'image/png' })
    formData.append('file', file)
    formData.append('slug', 'test-slug')

    const response = await fetchWithAuth('/api/upload/image', {
      method: 'POST',
      body: formData,
    })
    expect(response.status).toBe(400)
  })

  it('returns 400 for invalid slug format', async () => {
    const formData = new FormData()
    const file = new File([TEST_PNG_BYTES], 'test.png', { type: 'image/png' })
    formData.append('file', file)
    formData.append('slug', 'invalid<>slug/path')

    const response = await fetchWithAuth('/api/upload/image', {
      method: 'POST',
      body: formData,
    })
    expect(response.status).toBe(400)
  })

  it('retains uploaded local assets by default on link delete and deletes them when requested', async () => {
    const slugA = `asset-keep-${crypto.randomUUID()}`
    const slugB = `asset-del-${crypto.randomUUID()}`
    const dirA = join(server.dataDir, 'files', 'images', slugA)
    const dirB = join(server.dataDir, 'files', 'images', slugB)
    const fileKeep = join(dirA, 'keep.png')
    const fileDelOld = join(dirB, 'old.png')
    const fileDelCurrent = join(dirB, 'current.ico')

    async function exists(target: string) {
      try {
        await stat(target)
        return true
      } catch {
        return false
      }
    }

    try {
      await mkdir(dirA, { recursive: true, mode: 0o700 })
      await mkdir(dirB, { recursive: true, mode: 0o700 })
      await writeFile(fileKeep, TEST_PNG_BYTES)
      await writeFile(fileDelOld, TEST_PNG_BYTES)
      await writeFile(fileDelCurrent, TEST_PNG_BYTES)

      expect(
        (
          await postJson('/api/link/create', {
            url: 'https://example.com/a',
            slug: slugA,
            image: `/_assets/images/${slugA}/keep.png`,
          })
        ).status,
      ).toBe(201)
      expect(
        (
          await postJson('/api/link/create', {
            url: 'https://example.com/b',
            slug: slugB,
            favicon: `/_assets/images/${slugB}/current.ico`,
          })
        ).status,
      ).toBe(201)

      // Default delete leaves uploaded assets untouched.
      expect((await postJson('/api/link/delete', { slug: slugA })).status).toBe(200)
      expect(await exists(fileKeep)).toBe(true)

      // Opt-in deleteAssets removes every stored file under images/<slug>/ without affecting other slugs.
      expect((await postJson('/api/link/delete', { slug: slugB, deleteAssets: true })).status).toBe(
        200,
      )
      expect(await exists(fileDelOld)).toBe(false)
      expect(await exists(fileDelCurrent)).toBe(false)
      expect(await exists(fileKeep)).toBe(true)
    } finally {
      await rm(dirA, { recursive: true, force: true })
      await rm(dirB, { recursive: true, force: true })
    }
  })
})
