import { defineHandler } from 'nitro'
import { createError, getRouterParam, setHeader } from 'nitro/h3'

import { SlugSchema } from '#shared/schemas/link'

import { readStoredImage } from '../../utils/files'

const slugValidator = SlugSchema

export default defineHandler(async (event) => {
  const key = getRouterParam(event, 'key')

  if (!key) {
    throw createError({ status: 400, statusText: 'Key is required' })
  }

  // Only allow access to images/ path
  if (!key.startsWith('images/')) {
    throw createError({ status: 403, statusText: 'Access denied' })
  }

  // Validate slug in path: images/{slug}/{filename}
  const parts = key.split('/')
  if (parts.length !== 3) {
    throw createError({ status: 400, statusText: 'Invalid path format' })
  }

  const slug = parts[1]
  const slugResult = slugValidator.safeParse(slug)
  if (!slugResult.success) {
    throw createError({ status: 400, statusText: 'Invalid slug format' })
  }

  const object = await readStoredImage(key)

  if (!object) {
    throw createError({ status: 404, statusText: 'Image not found' })
  }

  const contentType = object.contentType

  setHeader(event, 'Content-Type', contentType)
  setHeader(event, 'Cache-Control', 'public, max-age=31536000, immutable')
  setHeader(event, 'ETag', object.etag)
  setHeader(event, 'X-Content-Type-Options', 'nosniff')

  return object.body
})
