import { randomBytes } from 'node:crypto'

import { definePlugin } from 'nitro'

import { getRuntimeConfig } from '../config/runtime'
import { closeAnalytics, initializeAnalytics } from '../database/analytics'
import { closeDatabase, initializeDatabase } from '../database/sqlite'
import { closeGeo, initializeGeo } from '../services/geo'
import { closeLinkCache, initializeLinkCache } from '../services/link-store/cache'
import {
  startAutomaticAnalyticsCleanup,
  stopAutomaticAnalyticsCleanup,
} from '../utils/analytics-cleanup'
import { startAutomaticBackups, stopAutomaticBackups } from '../utils/backup'
import { validateJwtAuthConfig } from '../utils/jwt-auth'
import { startAutomaticLinkCleanup, stopAutomaticLinkCleanup } from '../utils/link-cleanup'
import { drainWebhookDeliveries } from '../utils/webhook'

export interface StorageGateState {
  ready: Promise<void>
  failed: boolean
  generatedSiteToken: string
}

// Defaults stay resolved so build-time prerendering (where the plugin exits
// early) lets requests pass through without opening SQLite or DuckDB.
let storageReady: Promise<void> = Promise.resolve()
let storageFailed = false
let generatedSiteToken = ''

export function getStorageGateState(): StorageGateState {
  return {
    ready: storageReady,
    failed: storageFailed,
    generatedSiteToken,
  }
}

export function awaitStorageReady(): Promise<void> {
  return storageReady
}

export function getGeneratedSiteToken(): string {
  return generatedSiteToken
}

// Startup state is tracked with a promise so synchronous validation still
// aborts boot immediately, while every incoming request awaits initialization
// through `server/middleware/0-storage.ts`. SQLite is the only required store;
// the link cache, GeoIP, and DuckDB each degrade on their own, so only a
// SQLite failure makes the whole process answer 503.
export default definePlugin((nitroApp) => {
  if (import.meta.prerender) return

  const config = getRuntimeConfig()
  // An unset or empty token becomes a process-only random token: public
  // redirects keep working, while dashboard and API requests can never be
  // authenticated. The generated value is never logged or persisted, and the
  // middleware attaches it to each request context instead of mutating config.
  // A configured token must not contain whitespace and must be at least 8
  // characters long.
  const configuredSiteToken = String(config.siteToken || '')

  if (configuredSiteToken && /\s/.test(configuredSiteToken))
    throw new Error('NUXT_SITE_TOKEN must not contain whitespace')

  if (configuredSiteToken && configuredSiteToken.length < 8)
    throw new Error('NUXT_SITE_TOKEN must be at least 8 characters')

  validateJwtAuthConfig(config)

  generatedSiteToken = configuredSiteToken ? '' : randomBytes(32).toString('base64url')
  storageFailed = false

  const { promise: ready, resolve: settleReady } = Promise.withResolvers<void>()
  storageReady = ready

  let resourcesClosed = false
  let closing: Promise<void> | undefined

  async function closeResources(): Promise<void> {
    if (resourcesClosed) return
    resourcesClosed = true
    try {
      await closeLinkCache()
    } finally {
      try {
        await closeAnalytics()
      } finally {
        try {
          closeDatabase()
        } finally {
          closeGeo()
        }
      }
    }
  }

  function closeStorage(): Promise<void> {
    closing ??= (async () => {
      // Shutdown can race initialization; wait until every store has settled.
      await ready
      try {
        stopAutomaticLinkCleanup()
        await stopAutomaticAnalyticsCleanup()
        await stopAutomaticBackups()
        await drainWebhookDeliveries()
      } finally {
        await closeResources()
      }
    })()
    return closing
  }

  // Registered before initialization starts so a close during startup waits.
  nitroApp.hooks.hook('close', closeStorage)

  async function initializeStorage(): Promise<void> {
    try {
      initializeDatabase(config.dataDir)
    } catch (error) {
      storageFailed = true
      console.error(
        '[storage] SQLite initialization failed; requests keep returning 503 until restart.',
        error,
      )
      try {
        await closeResources()
      } catch (closeError) {
        console.error('[storage] Failed to release storage resources.', closeError)
      }
      settleReady()
      return
    }

    // SQLite is ready, so requests stay healthy from here on. The link cache
    // and GeoIP lookups are optional and already fail open.
    initializeLinkCache()
    let analyticsReady = false
    try {
      await initializeAnalytics(config.dataDir)
      analyticsReady = true
    } catch (error) {
      // DuckDB backs analytics only: links, redirects, and the dashboard stay
      // available while stats and logs answer 503 until the next restart.
      console.warn(
        '[analytics] DuckDB initialization failed; analytics APIs keep returning 503 until restart.',
        error,
      )
    }
    await initializeGeo(config)

    // Backups and cleanup start only after their backing stores are ready, and
    // before readiness settles so a concurrent shutdown always observes and
    // stops the timers. A failed SQLite initialization never reaches this
    // point: an unhealthy process must not lazily reopen SQLite when the
    // schedule fires.
    startAutomaticLinkCleanup(config.expiredLinkRetentionDays)
    if (analyticsReady) startAutomaticAnalyticsCleanup(config.analyticsRetention)
    if (!config.disableAutoBackup) startAutomaticBackups()
    settleReady()
  }

  void initializeStorage()
})
