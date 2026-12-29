import type { JWTVerifyGetKey } from 'jose'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import type { H3Event } from 'nitro/h3'
import { getCookie, getHeader } from 'nitro/h3'

import { getRuntimeConfig } from '../config/runtime'
import { requestOrigin } from './origin'

export const ALLOWED_JWT_ALGORITHMS = [
  'RS256',
  'RS384',
  'RS512',
  'PS256',
  'PS384',
  'PS512',
  'ES256',
  'ES384',
  'ES512',
  'EdDSA',
] as const

export type JwtAuthAlgorithm = (typeof ALLOWED_JWT_ALGORITHMS)[number]
export type JwtTokenSource = 'header' | 'cookie'

export interface RawJwtAuthConfig {
  authMode?: unknown
  authJwtHeader?: unknown
  authJwtCookie?: unknown
  authJwtIssuer?: unknown
  authJwtAudience?: unknown
  authJwtJwksUrl?: unknown
  authJwtAlgorithms?: unknown
  authJwtUserClaim?: unknown
  authJwtEmailClaim?: unknown
  authJwtNameClaim?: unknown
  authJwtServiceClaim?: unknown
  authJwtLogoutUrl?: unknown
}

export interface JwtAuthConfig {
  header: string
  cookie: string
  issuer: string
  audience: string[]
  jwksUrl: string
  algorithms: JwtAuthAlgorithm[]
  userClaim: string
  emailClaim: string
  nameClaim?: string
  serviceClaim: string
  logoutUrl?: string
}

export type JwtIdentity =
  | {
      kind: 'user'
      userID: string
      userEmail: string
      displayName?: string
    }
  | {
      kind: 'service'
    }

export type JwtAuthContext =
  | {
      authMethod: 'access-user'
      userID: string
      userEmail: string
      displayName?: string
    }
  | {
      authMethod: 'access-service'
      userID: 'root'
      userEmail: string
    }

const HEADER_NAME_REGEX = /^[!#$%&'*+\-.^\w`|~]+$/
const allowedAlgorithmsSet = new Set<string>(ALLOWED_JWT_ALGORITHMS)
const jwksByUrl = new Map<string, ReturnType<typeof createRemoteJWKSet>>()

function parseLogoutUrl(raw: unknown): string | undefined {
  const value = String(raw ?? '').trim()
  if (!value) return undefined

  if (value.startsWith('/')) {
    if (value.startsWith('//'))
      throw new Error('NUXT_AUTH_JWT_LOGOUT_URL must not be a protocol-relative URL')
    return value
  }

  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    throw new Error('NUXT_AUTH_JWT_LOGOUT_URL must be an http(s) URL or a root-relative path')
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
    throw new Error('NUXT_AUTH_JWT_LOGOUT_URL must be an http(s) URL or a root-relative path')

  return value
}

function parseHttpUrl(value: string, envName: string): string {
  if (!value) throw new Error(`${envName} is required when NUXT_AUTH_MODE=jwt`)

  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    throw new Error(`${envName} must be a valid http(s) URL`)
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
    throw new Error(`${envName} must be a valid http(s) URL`)

  return value
}

export function resolveJwtAuthConfig(raw: RawJwtAuthConfig): JwtAuthConfig | null {
  const mode =
    String(raw.authMode ?? '')
      .trim()
      .toLowerCase() || 'token'
  if (mode === 'token') return null
  if (mode !== 'jwt') throw new Error('NUXT_AUTH_MODE must be "token" or "jwt"')

  const header = String(raw.authJwtHeader ?? '').trim()
  const cookie = String(raw.authJwtCookie ?? '').trim()
  if (!header && !cookie)
    throw new Error(
      'NUXT_AUTH_JWT_HEADER or NUXT_AUTH_JWT_COOKIE is required when NUXT_AUTH_MODE=jwt',
    )
  if (header && !HEADER_NAME_REGEX.test(header))
    throw new Error('NUXT_AUTH_JWT_HEADER is not a valid HTTP header name')

  const issuer = String(raw.authJwtIssuer ?? '').trim()
  if (!issuer) throw new Error('NUXT_AUTH_JWT_ISSUER is required when NUXT_AUTH_MODE=jwt')

  const audience = String(raw.authJwtAudience ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
  if (!audience.length)
    throw new Error('NUXT_AUTH_JWT_AUDIENCE is required when NUXT_AUTH_MODE=jwt')

  const jwksUrl = parseHttpUrl(String(raw.authJwtJwksUrl ?? '').trim(), 'NUXT_AUTH_JWT_JWKS_URL')

  const algorithms = String(raw.authJwtAlgorithms ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
  if (!algorithms.length)
    throw new Error('NUXT_AUTH_JWT_ALGORITHMS must list at least one asymmetric algorithm')
  for (const alg of algorithms) {
    if (!allowedAlgorithmsSet.has(alg)) {
      throw new Error(
        `Unsupported NUXT_AUTH_JWT_ALGORITHMS value "${alg}". Allowed: ${ALLOWED_JWT_ALGORITHMS.join(', ')}`,
      )
    }
  }

  const userClaim = String(raw.authJwtUserClaim ?? '').trim()
  if (!userClaim) throw new Error('NUXT_AUTH_JWT_USER_CLAIM must not be empty')

  const emailClaim = String(raw.authJwtEmailClaim ?? '').trim()
  if (!emailClaim) throw new Error('NUXT_AUTH_JWT_EMAIL_CLAIM must not be empty')

  const nameClaim = String(raw.authJwtNameClaim ?? '').trim()
  const serviceClaim = String(raw.authJwtServiceClaim ?? '').trim()
  const logoutUrl = parseLogoutUrl(raw.authJwtLogoutUrl)

  return {
    header,
    cookie,
    issuer,
    audience,
    jwksUrl,
    algorithms: algorithms as JwtAuthAlgorithm[],
    userClaim,
    emailClaim,
    ...(nameClaim ? { nameClaim } : {}),
    serviceClaim,
    ...(logoutUrl ? { logoutUrl } : {}),
  }
}

export function validateJwtAuthConfig(raw: RawJwtAuthConfig): void {
  resolveJwtAuthConfig(raw)
}

export function isJwtAuthEnabled(event: H3Event): boolean {
  return resolveJwtAuthConfig(getRuntimeConfig(event)) !== null
}

export function getJwtLogoutUrl(event: H3Event): string | undefined {
  return resolveJwtAuthConfig(getRuntimeConfig(event))?.logoutUrl
}

function getJwks(jwksUrl: string) {
  const cached = jwksByUrl.get(jwksUrl)
  if (cached) return cached

  const jwks = createRemoteJWKSet(new URL(jwksUrl), { timeoutDuration: 5000 })
  jwksByUrl.set(jwksUrl, jwks)
  return jwks
}

function extractJwtCandidates(
  event: H3Event,
  config: JwtAuthConfig,
): { token: string; source: JwtTokenSource }[] {
  const candidates: { token: string; source: JwtTokenSource }[] = []
  const seen = new Set<string>()

  if (config.header) {
    const rawHeader = getHeader(event, config.header)?.trim()
    const token = rawHeader?.replace(/^Bearer\s+/i, '').trim()
    if (token && !/\s/.test(token)) {
      seen.add(token)
      candidates.push({ token, source: 'header' })
    }
  }

  if (config.cookie) {
    const token = getCookie(event, config.cookie)?.trim()
    if (token && !/\s/.test(token) && !seen.has(token)) {
      seen.add(token)
      candidates.push({ token, source: 'cookie' })
    }
  }

  return candidates
}

export type VerifyJwtTokenOptions = Pick<
  JwtAuthConfig,
  | 'issuer'
  | 'audience'
  | 'jwksUrl'
  | 'algorithms'
  | 'userClaim'
  | 'emailClaim'
  | 'nameClaim'
  | 'serviceClaim'
>

function readDisplayName(payload: Record<string, unknown>, claim: string): string | undefined {
  // Gateways such as Cloudflare Access nest custom claims under a single object.
  let value: unknown = payload
  for (const key of claim.split('.')) {
    if (
      !key ||
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      !Object.hasOwn(value, key)
    )
      return undefined
    value = (value as Record<string, unknown>)[key]
  }
  return typeof value === 'string' ? value.trim() || undefined : undefined
}

export async function verifyJwtAuthToken(
  token: string,
  config: VerifyJwtTokenOptions,
  getKey?: JWTVerifyGetKey,
): Promise<JwtIdentity | null> {
  try {
    const { payload } = await jwtVerify(token, getKey || getJwks(config.jwksUrl), {
      algorithms: config.algorithms,
      audience: config.audience,
      issuer: config.issuer,
      requiredClaims: ['exp'],
    })

    const rawEmail = payload[config.emailClaim]
    if (rawEmail !== undefined && rawEmail !== null) {
      const userEmail = typeof rawEmail === 'string' ? rawEmail.trim() : ''
      const rawUser = payload[config.userClaim]
      const userID = typeof rawUser === 'string' ? rawUser.trim() : ''
      if (!userID || !userEmail) return null

      const displayName = config.nameClaim ? readDisplayName(payload, config.nameClaim) : undefined
      return {
        kind: 'user',
        userID,
        userEmail,
        ...(displayName ? { displayName } : {}),
      }
    }

    if (config.serviceClaim) {
      const rawService = payload[config.serviceClaim]
      const serviceID = typeof rawService === 'string' ? rawService.trim() : ''
      if (serviceID) return { kind: 'service' }
    }

    return null
  } catch {
    return null
  }
}

export function mapJwtIdentity(identity: JwtIdentity, hostname: string): JwtAuthContext {
  if (identity.kind === 'user') {
    return {
      authMethod: 'access-user',
      userID: identity.userID,
      userEmail: identity.userEmail,
      ...(identity.displayName ? { displayName: identity.displayName } : {}),
    }
  }

  return {
    authMethod: 'access-service',
    userID: 'root',
    userEmail: `root@${hostname}`,
  }
}

export async function verifyJwtAuth(
  event: H3Event,
): Promise<{ identity: JwtIdentity; source: JwtTokenSource } | null> {
  const config = resolveJwtAuthConfig(getRuntimeConfig(event))
  if (!config) return null

  for (const candidate of extractJwtCandidates(event, config)) {
    const identity = await verifyJwtAuthToken(candidate.token, config)
    if (identity) return { identity, source: candidate.source }
  }

  return null
}

export interface JwtRequestSafetyCheck {
  method: string
  source: JwtTokenSource
  origin?: string
  requestOrigin: string
  secFetchSite?: string
}

export function isJwtRequestSafe(request: JwtRequestSafetyCheck): boolean {
  if (request.secFetchSite === 'cross-site') return false

  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) return true

  if (request.origin) return request.origin === request.requestOrigin

  return request.source !== 'cookie'
}

export function isJwtAuthRequestAllowed(event: H3Event, source: JwtTokenSource): boolean {
  return isJwtRequestSafe({
    method: event.req.method,
    source,
    origin: getHeader(event, 'Origin'),
    requestOrigin: requestOrigin(event),
    secFetchSite: getHeader(event, 'Sec-Fetch-Site'),
  })
}
