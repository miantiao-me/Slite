import { timingSafeEqual } from 'node:crypto'

const ADMIN_ONLY_ROUTES = /^\/api\/(?:backup|link\/owner|link\/owners)\/?$/

export default eventHandler(async (event) => {
  if (!event.path.startsWith('/api/'))
    return

  const pathname = getRequestURL(event).pathname
  // Sink keeps GET /api/location public; every other API route requires auth.
  if (pathname === '/api/location')
    return

  const token = getHeader(event, 'Authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1]
  // The storage plugin generates a process-only token when none is configured
  // and exposes it through the request context.
  const expectedSiteToken = useRuntimeConfig(event).siteToken || event.context.generatedSiteToken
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
    })
  }

  throw createError({
    status: 401,
    statusText: 'Unauthorized',
  })
})

async function verifySiteToken(provided: string | undefined, expected: string | undefined): Promise<boolean> {
  if (!provided || !expected)
    return false
  const encoder = new TextEncoder()
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(provided)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ])
  return timingSafeEqual(new Uint8Array(providedHash), new Uint8Array(expectedHash))
}
