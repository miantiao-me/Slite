import process from 'node:process'

import type { H3Event } from 'nitro/h3'

import {
  DEFAULT_IMPORT_BATCH_LIMIT,
  DEFAULT_LIST_QUERY_LIMIT,
  DEFAULT_MAX_URL_LENGTH,
  resolveConfiguredSlugLength,
  type PublicRuntimeConfig,
} from '#shared/config/app'
import { parseReservedSlugs } from '#shared/utils/reserved-slugs'

export interface ServerRuntimeConfig {
  siteToken: string
  authMode: string
  authJwtHeader: string
  authJwtCookie: string
  authJwtIssuer: string
  authJwtAudience: string
  authJwtJwksUrl: string
  authJwtAlgorithms: string
  authJwtUserClaim: string
  authJwtEmailClaim: string
  authJwtNameClaim: string
  authJwtServiceClaim: string
  authJwtLogoutUrl: string
  adminEmails: string
  dataDir: string
  geoipPath: string
  trustProxy: boolean
  clientIpHeader: string
  redirectStatusCode: string
  redirectWithQuery: boolean
  redirectNoStore: boolean
  homeURL: string
  aiApiKey: string
  aiBaseUrl: string
  aiModel: string
  aiPrompt: string
  aiOgPrompt: string
  caseSensitive: boolean
  importRequestLimit: number
  listQueryLimit: number
  disableBotAccessLog: boolean
  disableAutoBackup: boolean
  disableOg: boolean
  expiredLinkRetentionDays: string
  analyticsRetention: string
  notFoundRedirect: string
  safeBrowsingDoh: string
  webhookUrl: string
  webhookSecret: string
  public: PublicRuntimeConfig
}

const DEFAULT_AI_PROMPT = `You are a URL shortening assistant, please shorten the URL provided by the user into a SLUG. The SLUG information should be derived from the URL and page content (if provided). Do not make any assumptions beyond the given information. A SLUG is human-readable and should not exceed three words and can be validated using regular expressions {slugRegex} . Only the best one is returned, the format must be JSON reference {"slug": "example-slug"}`
const DEFAULT_AI_OG_PROMPT = `You are an OpenGraph metadata assistant. Please summarize the page content provided by the user into a perfect title and description for an OpenGraph preview. Do not make any assumptions beyond the given information. Only the best one is returned, the format must be JSON reference {"title": "Example Title", "description": "Example description that summarizes the page accurately."}`

type EnvRecord = Record<string, unknown>

function readRawEnv(env: EnvRecord | undefined, keys: readonly string[]): string | undefined {
  let hasExplicitEmpty = false
  if (env) {
    for (const key of keys) {
      const val = env[key]
      if (typeof val === 'string') {
        if (val !== '') return val
        hasExplicitEmpty = true
      } else if (typeof val === 'number' || typeof val === 'boolean') {
        return String(val)
      }
    }
    if (hasExplicitEmpty) return ''
  }

  const procEnv = process.env as EnvRecord | undefined
  for (const key of keys) {
    const val = procEnv?.[key]
    if (typeof val === 'string' && val !== '') return val
  }
  return undefined
}

function readString(
  env: EnvRecord | undefined,
  keys: readonly string[],
  defaultValue = '',
): string {
  return readRawEnv(env, keys) ?? defaultValue
}

function readBoolean(
  env: EnvRecord | undefined,
  keys: readonly string[],
  defaultValue = false,
): boolean {
  const raw = readRawEnv(env, keys)
  if (raw === undefined || raw === '') return defaultValue
  const normalized = raw.trim().toLowerCase()
  if (normalized === 'true' || normalized === '1') return true
  if (normalized === 'false' || normalized === '0') return false
  return defaultValue
}

function readNumber(
  env: EnvRecord | undefined,
  keys: readonly string[],
  defaultValue: number,
): number {
  const raw = readRawEnv(env, keys)
  if (raw === undefined || raw === '') return defaultValue
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : defaultValue
}

function keysFor(name: string, includePublicLegacy = false): string[] {
  const keys = [`SLITE_${name}`, `NITRO_${name}`]
  if (includePublicLegacy) keys.push(`NUXT_PUBLIC_${name}`)
  keys.push(`NUXT_${name}`)
  return keys
}

export function getRuntimeConfigFromEnv(rawEnv?: unknown): ServerRuntimeConfig {
  const globalEnv = (globalThis as { __env__?: EnvRecord }).__env__
  const env = rawEnv && typeof rawEnv === 'object' ? (rawEnv as EnvRecord) : globalEnv

  const homeURL = readString(env, keysFor('HOME_URL', true), '')
  const publicConfig: PublicRuntimeConfig = {
    get reservedSlugs() {
      return parseReservedSlugs(readString(env, keysFor('RESERVED_SLUGS')))
    },
    importRequestLimit: readNumber(env, keysFor('IMPORT_REQUEST_LIMIT'), 100),
    caseSensitive: readBoolean(env, keysFor('CASE_SENSITIVE'), false),
    previewMode: readBoolean(env, keysFor('PREVIEW_MODE', true), false),
    slugDefaultLength: resolveConfiguredSlugLength(
      readRawEnv(env, keysFor('SLUG_DEFAULT_LENGTH', true)),
    ),
    importBatchLimit: readNumber(
      env,
      keysFor('IMPORT_BATCH_LIMIT', true),
      DEFAULT_IMPORT_BATCH_LIMIT,
    ),
    maxUrlLength: readNumber(env, keysFor('MAX_URL_LENGTH', true), DEFAULT_MAX_URL_LENGTH),
    homeURL,
    domains: readString(env, keysFor('DOMAINS', true), ''),
    linkProxyEnabled: readBoolean(env, keysFor('LINK_PROXY_ENABLED', true), false),
  }

  return {
    siteToken: readString(env, keysFor('SITE_TOKEN')),
    authMode: readString(env, keysFor('AUTH_MODE'), 'token'),
    authJwtHeader: readString(env, keysFor('AUTH_JWT_HEADER'), 'Cf-Access-Jwt-Assertion'),
    authJwtCookie: readString(env, keysFor('AUTH_JWT_COOKIE')),
    authJwtIssuer: readString(env, keysFor('AUTH_JWT_ISSUER')),
    authJwtAudience: readString(env, keysFor('AUTH_JWT_AUDIENCE')),
    authJwtJwksUrl: readString(env, keysFor('AUTH_JWT_JWKS_URL')),
    authJwtAlgorithms: readString(env, keysFor('AUTH_JWT_ALGORITHMS'), 'RS256'),
    authJwtUserClaim: readString(env, keysFor('AUTH_JWT_USER_CLAIM'), 'sub'),
    authJwtEmailClaim: readString(env, keysFor('AUTH_JWT_EMAIL_CLAIM'), 'email'),
    authJwtNameClaim: readString(env, keysFor('AUTH_JWT_NAME_CLAIM')),
    authJwtServiceClaim: readString(env, keysFor('AUTH_JWT_SERVICE_CLAIM')),
    authJwtLogoutUrl: readString(env, keysFor('AUTH_JWT_LOGOUT_URL')),
    adminEmails: readString(env, keysFor('ADMIN_EMAILS')),
    dataDir: readString(
      env,
      keysFor('DATA_DIR'),
      process.env.NODE_ENV === 'development' ? './data' : '/data',
    ),
    geoipPath: readString(env, keysFor('GEOIP_PATH')),
    trustProxy: readBoolean(env, keysFor('TRUST_PROXY'), false),
    clientIpHeader: readString(env, keysFor('CLIENT_IP_HEADER')),
    redirectStatusCode: readString(env, keysFor('REDIRECT_STATUS_CODE'), '301'),
    redirectWithQuery: readBoolean(env, keysFor('REDIRECT_WITH_QUERY'), false),
    redirectNoStore: readBoolean(env, keysFor('REDIRECT_NO_STORE'), false),
    homeURL,
    aiApiKey: readString(env, keysFor('AI_API_KEY')),
    aiBaseUrl: readString(env, keysFor('AI_BASE_URL')),
    aiModel: readString(env, keysFor('AI_MODEL')),
    aiPrompt: readString(env, keysFor('AI_PROMPT'), DEFAULT_AI_PROMPT),
    aiOgPrompt: readString(env, keysFor('AI_OG_PROMPT'), DEFAULT_AI_OG_PROMPT),
    caseSensitive: publicConfig.caseSensitive,
    importRequestLimit: publicConfig.importRequestLimit,
    listQueryLimit: readNumber(env, keysFor('LIST_QUERY_LIMIT'), DEFAULT_LIST_QUERY_LIMIT),
    disableBotAccessLog: readBoolean(env, keysFor('DISABLE_BOT_ACCESS_LOG'), false),
    disableAutoBackup: readBoolean(env, keysFor('DISABLE_AUTO_BACKUP'), false),
    disableOg: readBoolean(env, keysFor('DISABLE_OG'), false),
    expiredLinkRetentionDays: readString(env, keysFor('EXPIRED_LINK_RETENTION_DAYS')),
    analyticsRetention: readString(env, keysFor('ANALYTICS_RETENTION')),
    notFoundRedirect: readString(env, keysFor('NOT_FOUND_REDIRECT')),
    safeBrowsingDoh: readString(env, keysFor('SAFE_BROWSING_DOH')),
    webhookUrl: readString(env, keysFor('WEBHOOK_URL')),
    webhookSecret: readString(env, keysFor('WEBHOOK_SECRET')),
    public: publicConfig,
  }
}

export function getRuntimeConfig(_event?: H3Event): ServerRuntimeConfig {
  return getRuntimeConfigFromEnv()
}
