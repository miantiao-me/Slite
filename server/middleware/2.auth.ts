import { timingSafeEqual } from 'node:crypto'

import { defineMiddleware } from 'nitro'
import { createError, getHeader, setResponseHeader } from 'nitro/h3'

import { getRuntimeConfig } from '../config/runtime'
import { isJwtAuthRequestAllowed, mapJwtIdentity, verifyJwtAuth } from '../utils/jwt-auth'
import { requestOrigin } from '../utils/origin'
import { isAdmin } from '../utils/ownership'

const ADMIN_ONLY_ROUTES = /^\/api\/(?:backup|link\/owner|link\/owners)\/?$/

export default defineMiddleware(async (event) => {
  const pathname = event.url.pathname
  if (!pathname.startsWith('/api/')) return

  // Public read-only endpoints: runtime configuration for the SPA frontend and geolocation lookup.
  if ((event.req.method === 'GET' || event.req.method === 'HEAD') && pathname === '/api/config')
    return
  if (pathname === '/api/location') return

  const token = getHeader(event, 'Authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1]
  // The storage plugin generates a process-only token when none is configured
  // and exposes it through the request context.
  const generatedSiteToken =
    typeof event.context.generatedSiteToken === 'string'
      ? event.context.generatedSiteToken
      : undefined
  const expectedSiteToken = getRuntimeConfig(event).siteToken || generatedSiteToken
  const hostname = new URL(requestOrigin(event)).hostname
  if (await verifySiteToken(token, expectedSiteToken)) {
    event.context.authMethod = 'site-token'
    event.context.userID = 'root'
    event.context.userEmail = `root@${hostname}`
    return
  }

  const jwtMatch = await verifyJwtAuth(event)
  if (jwtMatch) {
    if (!isJwtAuthRequestAllowed(event, jwtMatch.source)) {
      throw createError({
        status: 403,
        statusText: 'Forbidden',
      })
    }

    Object.assign(event.context, mapJwtIdentity(jwtMatch.identity, hostname))
    if (ADMIN_ONLY_ROUTES.test(pathname) && !isAdmin(event)) {
      throw createError({
        status: 403,
        statusText: 'Forbidden',
      })
    }
    return
  }

  setResponseHeader(event, 'WWW-Authenticate', 'Bearer')

  if (token && token.length < 8) {
    throw createError({
      status: 401,
      statusText: 'Token is too short',
      headers: { 'WWW-Authenticate': 'Bearer' },
    })
  }

  throw createError({
    status: 401,
    statusText: 'Unauthorized',
    headers: { 'WWW-Authenticate': 'Bearer' },
  })
})

async function verifySiteToken(
  provided: string | undefined,
  expected: string | undefined,
): Promise<boolean> {
  if (!provided || !expected) return false
  const encoder = new TextEncoder()
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(provided)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ])
  return timingSafeEqual(new Uint8Array(providedHash), new Uint8Array(expectedHash))
}
