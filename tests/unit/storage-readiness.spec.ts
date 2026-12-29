import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { H3Event } from 'nitro/h3'
import { mockEvent } from 'nitro/h3'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

const mocks = vi.hoisted(() => ({
  initializeDatabase: vi.fn(),
  closeDatabase: vi.fn(),
  getDatabase: vi.fn(),
  initializeLinkCache: vi.fn(),
  closeLinkCache: vi.fn(),
  initializeAnalytics: vi.fn(),
  closeAnalytics: vi.fn(),
  deleteExpiredAnalyticsEvents: vi.fn(async () => 0),
  startAutomaticBackups: vi.fn(),
  stopAutomaticBackups: vi.fn(),
  drainWebhookDeliveries: vi.fn(),
}))

const duckdb = vi.hoisted(() => ({
  create: vi.fn(),
}))

vi.mock('../../server/database/sqlite', () => ({
  initializeDatabase: mocks.initializeDatabase,
  closeDatabase: mocks.closeDatabase,
  getDatabase: mocks.getDatabase,
}))
vi.mock('../../server/database/analytics', () => ({
  initializeAnalytics: mocks.initializeAnalytics,
  closeAnalytics: mocks.closeAnalytics,
  deleteExpiredAnalyticsEvents: mocks.deleteExpiredAnalyticsEvents,
}))
vi.mock('../../server/services/link-store/cache', () => ({
  initializeLinkCache: mocks.initializeLinkCache,
  closeLinkCache: mocks.closeLinkCache,
}))
vi.mock('../../server/utils/backup', () => ({
  startAutomaticBackups: mocks.startAutomaticBackups,
  stopAutomaticBackups: mocks.stopAutomaticBackups,
}))
vi.mock('../../server/utils/webhook', () => ({
  drainWebhookDeliveries: mocks.drainWebhookDeliveries,
}))
vi.mock('@duckdb/node-api', () => ({
  DuckDBInstance: { create: duckdb.create },
}))
// Keeps the real backup module off disk, so a leaked schedule would still reach
// SQLite and fail the unhealthy-process assertions.
vi.mock('../../server/utils/files', () => ({
  storageDirectory: vi.fn(async () => '/unused-mocked-backups'),
  writeStoredFile: vi.fn(async (_area: string, _key: string, _data: Uint8Array) => {}),
  readStoredImage: vi.fn(),
}))

interface LoadedStorage {
  close: Array<() => Promise<void>>
  runMiddleware: (event?: H3Event) => Promise<void>
}

async function loadPlugin(
  config: {
    siteToken?: string
    dataDir?: string
    disableAutoBackup?: boolean
    analyticsRetention?: string
  } = { siteToken: 'test-token', dataDir: '/unused-mocked-data' },
): Promise<LoadedStorage> {
  vi.resetModules()
  vi.stubEnv('SLITE_SITE_TOKEN', config.siteToken ?? '')
  vi.stubEnv('NUXT_SITE_TOKEN', '')
  vi.stubEnv('SLITE_DATA_DIR', config.dataDir ?? '/unused-mocked-data')
  vi.stubEnv('SLITE_DISABLE_AUTO_BACKUP', String(Boolean(config.disableAutoBackup)))
  vi.stubEnv('SLITE_ANALYTICS_RETENTION', config.analyticsRetention ?? '')
  vi.stubEnv('SLITE_AUTH_MODE', 'token')

  const { default: plugin } = await import('../../server/plugins/00.storage')
  const { default: middleware } = await import('../../server/middleware/0-storage')
  const close: Array<() => Promise<void>> = []
  ;(plugin as unknown as (app: unknown) => void)({
    hooks: {
      hook: (name: string, callback: () => Promise<void>) => {
        if (name === 'close') close.push(callback)
      },
    },
  })

  return {
    close,
    runMiddleware: async (event = mockEvent('http://localhost/')) => {
      await (middleware as unknown as (event: H3Event) => Promise<void>)(event)
    },
  }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('storage readiness', () => {
  it('waits for every store and starts automatic backups once after a successful initialization', async () => {
    const analytics = Promise.withResolvers<void>()
    mocks.initializeLinkCache.mockReturnValue(undefined)
    mocks.initializeAnalytics.mockReturnValue(analytics.promise)

    const loaded = await loadPlugin()
    expect(loaded.close).toHaveLength(1)
    expect(mocks.initializeDatabase).toHaveBeenCalledOnce()
    expect(mocks.initializeLinkCache).toHaveBeenCalledOnce()
    expect(mocks.startAutomaticBackups).not.toHaveBeenCalled()

    let settled = false
    const request = loaded.runMiddleware().then(() => {
      settled = true
    })

    await Promise.resolve()
    expect(settled).toBe(false)
    expect(mocks.startAutomaticBackups).not.toHaveBeenCalled()

    analytics.resolve()
    await request
    expect(settled).toBe(true)
    expect(mocks.startAutomaticBackups).toHaveBeenCalledOnce()
  })

  it('records SQLite failures, never starts backups, answers 503, and leaves no unhandled rejection', async () => {
    const unhandled: unknown[] = []
    const onUnhandledRejection = (reason: unknown) => unhandled.push(reason)
    process.on('unhandledRejection', onUnhandledRejection)
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.initializeDatabase.mockImplementationOnce(() => {
      throw new Error('sqlite unavailable')
    })

    try {
      const loaded = await loadPlugin()
      await expect(loaded.runMiddleware()).rejects.toMatchObject({
        status: 503,
        statusText: 'Storage unavailable',
      })

      expect(logged).toHaveBeenCalledWith(
        '[storage] SQLite initialization failed; requests keep returning 503 until restart.',
        expect.any(Error),
      )
      expect(mocks.startAutomaticBackups).not.toHaveBeenCalled()
      expect(mocks.initializeLinkCache).not.toHaveBeenCalled()
      expect(mocks.initializeAnalytics).not.toHaveBeenCalled()

      // Failed initialization must release every opened store exactly once.
      expect(mocks.closeLinkCache).toHaveBeenCalledOnce()
      expect(mocks.closeAnalytics).toHaveBeenCalledOnce()
      expect(mocks.closeDatabase).toHaveBeenCalledOnce()

      await new Promise((resolve) => setTimeout(resolve, 0))
    } finally {
      process.off('unhandledRejection', onUnhandledRejection)
    }
    expect(unhandled).toEqual([])
  })

  it('stays healthy and starts backups when only DuckDB fails to initialize', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errored = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.initializeLinkCache.mockResolvedValue(undefined)
    mocks.initializeAnalytics.mockRejectedValueOnce(new Error('duckdb unavailable'))

    const loaded = await loadPlugin({
      siteToken: 'test-token',
      dataDir: '/unused-mocked-data',
      analyticsRetention: '30d',
    })
    await loaded.runMiddleware()
    await loaded.runMiddleware()

    expect(warned).toHaveBeenCalledOnce()
    expect(warned).toHaveBeenCalledWith(
      '[analytics] DuckDB initialization failed; analytics APIs keep returning 503 until restart.',
      expect.any(Error),
    )
    expect(errored).not.toHaveBeenCalled()
    expect(mocks.startAutomaticBackups).toHaveBeenCalledOnce()
    expect(mocks.deleteExpiredAnalyticsEvents).not.toHaveBeenCalled()
    // The healthy core must stay open for the lifetime of the process.
    expect(mocks.closeLinkCache).not.toHaveBeenCalled()
    expect(mocks.closeAnalytics).not.toHaveBeenCalled()
    expect(mocks.closeDatabase).not.toHaveBeenCalled()
  })

  it('closes in backup, webhook, cache, analytics, sqlite order exactly once', async () => {
    const analytics = Promise.withResolvers<void>()
    mocks.initializeLinkCache.mockResolvedValue(undefined)
    mocks.initializeAnalytics.mockReturnValue(analytics.promise)
    const order: string[] = []
    mocks.stopAutomaticBackups.mockImplementation(async () => {
      order.push('backup')
    })
    mocks.drainWebhookDeliveries.mockImplementation(async () => {
      order.push('webhook')
    })
    mocks.closeLinkCache.mockImplementation(async () => {
      order.push('cache')
    })
    mocks.closeAnalytics.mockImplementation(async () => {
      order.push('analytics')
    })
    mocks.closeDatabase.mockImplementation(() => {
      order.push('database')
    })

    const loaded = await loadPlugin()
    const first = loaded.close[0]!()
    const second = loaded.close[0]!()
    expect(second).toBe(first)

    await Promise.resolve()
    expect(order).toEqual([])

    analytics.resolve()
    await first
    expect(order).toEqual(['backup', 'webhook', 'cache', 'analytics', 'database'])
    expect(mocks.closeLinkCache).toHaveBeenCalledOnce()
    expect(mocks.closeAnalytics).toHaveBeenCalledOnce()
    expect(mocks.closeDatabase).toHaveBeenCalledOnce()
  })

  it('does not close stores twice when shutdown follows a failed SQLite initialization', async () => {
    mocks.initializeDatabase.mockImplementationOnce(() => {
      throw new Error('sqlite unavailable')
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const loaded = await loadPlugin()
    await expect(loaded.runMiddleware()).rejects.toMatchObject({ status: 503 })
    await loaded.close[0]!()

    expect(mocks.closeLinkCache).toHaveBeenCalledOnce()
    expect(mocks.closeAnalytics).toHaveBeenCalledOnce()
    expect(mocks.closeDatabase).toHaveBeenCalledOnce()
    expect(mocks.stopAutomaticBackups).toHaveBeenCalledOnce()
    expect(mocks.drainWebhookDeliveries).toHaveBeenCalledOnce()
  })

  it('does not start automatic backups when disableAutoBackup is set', async () => {
    mocks.initializeLinkCache.mockResolvedValue(undefined)
    mocks.initializeAnalytics.mockResolvedValue(undefined)

    const loaded = await loadPlugin({
      siteToken: 'test-token',
      dataDir: '/unused-mocked-data',
      disableAutoBackup: true,
    })
    await loaded.runMiddleware()
    await loaded.close[0]!()

    expect(mocks.initializeDatabase).toHaveBeenCalledOnce()
    expect(mocks.initializeLinkCache).toHaveBeenCalledOnce()
    expect(mocks.initializeAnalytics).toHaveBeenCalledOnce()
    expect(mocks.startAutomaticBackups).not.toHaveBeenCalled()
  })

  it('keeps a process with a failed SQLite store from lazily reopening it when the backup schedule would have fired', async () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.initializeDatabase.mockImplementationOnce(() => {
      throw new Error('sqlite unavailable')
    })
    mocks.initializeLinkCache.mockResolvedValue(undefined)

    const loaded = await loadPlugin()
    await expect(loaded.runMiddleware()).rejects.toMatchObject({ status: 503 })

    await vi.advanceTimersByTimeAsync(86_400_000 * 3)
    expect(mocks.startAutomaticBackups).not.toHaveBeenCalled()
    expect(mocks.getDatabase).not.toHaveBeenCalled()
  })
})

describe('site token generation', () => {
  it('generates a process-local token when unset and never reveals it', async () => {
    const spies = [
      vi.spyOn(console, 'log').mockImplementation(() => {}),
      vi.spyOn(console, 'info').mockImplementation(() => {}),
      vi.spyOn(console, 'warn').mockImplementation(() => {}),
      vi.spyOn(console, 'error').mockImplementation(() => {}),
      vi.spyOn(console, 'debug').mockImplementation(() => {}),
    ]

    mocks.initializeLinkCache.mockResolvedValue(undefined)
    mocks.initializeAnalytics.mockResolvedValue(undefined)
    const loaded = await loadPlugin({
      siteToken: '',
      dataDir: '/unused-mocked-data',
      disableAutoBackup: true,
    })
    const event = mockEvent('http://localhost/')
    await loaded.runMiddleware(event)
    const token = event.context.generatedSiteToken as string

    expect(token).toMatch(/^[\w-]{43}$/)
    for (const spy of spies) {
      for (const call of spy.mock.calls)
        expect(call.map((value) => String(value)).join(' ')).not.toContain(token)
    }
  })

  it('generates a different token for every process', async () => {
    mocks.initializeLinkCache.mockResolvedValue(undefined)
    mocks.initializeAnalytics.mockResolvedValue(undefined)
    const firstLoaded = await loadPlugin({
      siteToken: '',
      dataDir: '/unused-mocked-data',
      disableAutoBackup: true,
    })
    const firstEvent = mockEvent('http://localhost/')
    await firstLoaded.runMiddleware(firstEvent)

    const secondLoaded = await loadPlugin({
      siteToken: '',
      dataDir: '/unused-mocked-data',
      disableAutoBackup: true,
    })
    const secondEvent = mockEvent('http://localhost/')
    await secondLoaded.runMiddleware(secondEvent)

    expect(firstEvent.context.generatedSiteToken).toMatch(/^[\w-]{43}$/)
    expect(firstEvent.context.generatedSiteToken).not.toBe(secondEvent.context.generatedSiteToken)
  })

  it('keeps a configured token out of the request context', async () => {
    mocks.initializeLinkCache.mockResolvedValue(undefined)
    mocks.initializeAnalytics.mockResolvedValue(undefined)
    const loaded = await loadPlugin({
      siteToken: 'test-token',
      dataDir: '/unused-mocked-data',
      disableAutoBackup: true,
    })
    const event = mockEvent('http://localhost/')

    await loaded.runMiddleware(event)

    expect(event.context.generatedSiteToken).toBeUndefined()
  })

  it('rejects a configured token shorter than 8 characters', async () => {
    await expect(
      loadPlugin({
        siteToken: 'short',
        dataDir: '/unused-mocked-data',
        disableAutoBackup: true,
      }),
    ).rejects.toThrow('NUXT_SITE_TOKEN must be at least 8 characters')
  })

  it.each(['        ', 'valid token 12345', '\tvalid-token-123', 'valid-token-123\n'])(
    'rejects a configured token with whitespace: %j',
    async (siteToken) => {
      await expect(
        loadPlugin({
          siteToken,
          dataDir: '/unused-mocked-data',
          disableAutoBackup: true,
        }),
      ).rejects.toThrow('NUXT_SITE_TOKEN must not contain whitespace')
    },
  )
})

describe('analytics connection lifecycle', () => {
  async function importRealAnalytics() {
    vi.resetModules()
    vi.doUnmock('../../server/database/analytics')
    duckdb.create.mockReset()
    return await import('../../server/database/analytics')
  }

  it('rejects queries with a unified unavailable error before initialization without opening DuckDB', async () => {
    const analytics = await importRealAnalytics()

    await expect(analytics.queryAnalytics('select 1')).rejects.toBeInstanceOf(
      analytics.AnalyticsUnavailableError,
    )
    await expect(analytics.runAnalytics('select 1')).rejects.toBeInstanceOf(
      analytics.AnalyticsUnavailableError,
    )
    await expect(
      analytics.deleteExpiredAnalyticsEvents(1_800_000_000, 30, 'day'),
    ).rejects.toBeInstanceOf(analytics.AnalyticsUnavailableError)
    expect(duckdb.create).not.toHaveBeenCalled()
  })

  it('closes the database handle when opening fails and the client close throws too', async () => {
    const run = vi.fn(async () => {
      throw new Error('table creation failed')
    })
    const closeConnection = vi.fn(() => {
      throw new Error('connection close failed')
    })
    const closeInstance = vi.fn()
    const dataDir = await mkdtemp(join(tmpdir(), 'slite-analytics-unit-'))

    try {
      const analytics = await importRealAnalytics()
      duckdb.create.mockResolvedValue({
        connect: vi.fn(async () => ({ run, runAndReadAll: vi.fn(), closeSync: closeConnection })),
        closeSync: closeInstance,
      })

      // The initialization error must survive both failing cleanup closes.
      await expect(analytics.initializeAnalytics(dataDir)).rejects.toThrow('table creation failed')
      expect(closeConnection).toHaveBeenCalledOnce()
      expect(closeInstance).toHaveBeenCalledOnce()

      // Failed initialization must stay unavailable instead of lazily reopening.
      await expect(analytics.runAnalytics('select 1')).rejects.toBeInstanceOf(
        analytics.AnalyticsUnavailableError,
      )
      expect(duckdb.create).toHaveBeenCalledOnce()
    } finally {
      await rm(dataDir, { recursive: true, force: true })
    }
  })

  it('detaches and closes both handles even when one close throws, then refuses queries', async () => {
    const run = vi.fn(async () => {})
    const closeConnection = vi.fn(() => {
      throw new Error('connection close failed')
    })
    const closeInstance = vi.fn()
    const dataDir = await mkdtemp(join(tmpdir(), 'slite-analytics-unit-'))

    try {
      const analytics = await importRealAnalytics()
      duckdb.create.mockResolvedValue({
        connect: vi.fn(async () => ({ run, runAndReadAll: vi.fn(), closeSync: closeConnection })),
        closeSync: closeInstance,
      })
      await analytics.initializeAnalytics(dataDir)

      await expect(analytics.closeAnalytics()).rejects.toThrow('connection close failed')
      expect(closeConnection).toHaveBeenCalledOnce()
      expect(closeInstance).toHaveBeenCalledOnce()

      run.mockClear()
      // Closed analytics must stay unavailable instead of lazily reopening.
      await expect(analytics.runAnalytics('select 1')).rejects.toBeInstanceOf(
        analytics.AnalyticsUnavailableError,
      )
      expect(duckdb.create).toHaveBeenCalledOnce()
      expect(run).not.toHaveBeenCalled()
    } finally {
      await rm(dataDir, { recursive: true, force: true })
    }
  })
})
