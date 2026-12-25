import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import type { Link } from '../../shared/schemas/link'

const mocks = vi.hoisted(() => ({
  snapshot: vi.fn(),
  cleanup: vi.fn(() => 0),
  analyticsCleanup: vi.fn(async () => 0),
  write: vi.fn(),
  closeDatabase: vi.fn(),
  closeAnalytics: vi.fn(),
  closeLinkCache: vi.fn(),
  drainWebhookDeliveries: vi.fn(async () => {}),
}))

vi.mock('../../server/services/link-store', () => ({
  snapshotAllAuthoritativeLinks: mocks.snapshot,
  deleteExpiredLinks: mocks.cleanup,
}))
vi.mock('../../server/utils/files', () => ({
  writeStoredFile: mocks.write,
  storageDirectory: vi.fn(async () => '/unused-mocked-backups'),
}))
vi.mock('node:fs/promises', () => ({ readdir: vi.fn(async () => []), unlink: vi.fn() }))
vi.mock('../../server/database/sqlite', () => ({
  initializeDatabase: vi.fn(),
  closeDatabase: mocks.closeDatabase,
}))
vi.mock('../../server/database/analytics', () => ({
  initializeAnalytics: vi.fn(),
  closeAnalytics: mocks.closeAnalytics,
  deleteExpiredAnalyticsEvents: mocks.analyticsCleanup,
}))
vi.mock('../../server/services/link-store/cache', () => ({
  initializeLinkCache: vi.fn(),
  closeLinkCache: mocks.closeLinkCache,
}))
vi.mock('../../server/utils/webhook', () => ({
  drainWebhookDeliveries: mocks.drainWebhookDeliveries,
}))

interface PluginHooks {
  close: Array<() => Promise<void>>
}

async function loadStoragePlugin(config: {
  siteToken?: string
  dataDir?: string
  disableAutoBackup?: boolean
  expiredLinkRetentionDays?: string
  analyticsRetention?: string
}): Promise<PluginHooks> {
  vi.resetModules()
  vi.stubEnv('SLITE_SITE_TOKEN', config.siteToken ?? 'test-token')
  vi.stubEnv('SLITE_DATA_DIR', config.dataDir ?? '/unused-mocked-data')
  vi.stubEnv('SLITE_DISABLE_AUTO_BACKUP', String(Boolean(config.disableAutoBackup)))
  vi.stubEnv('SLITE_EXPIRED_LINK_RETENTION_DAYS', config.expiredLinkRetentionDays ?? '')
  vi.stubEnv('SLITE_ANALYTICS_RETENTION', config.analyticsRetention ?? '')
  vi.stubEnv('SLITE_AUTH_MODE', 'token')

  const hooks: PluginHooks = { close: [] }
  const { default: plugin, awaitStorageReady } = await import('../../server/plugins/00.storage')
  ;(plugin as unknown as (app: unknown) => void)({
    hooks: {
      hook: (name: keyof PluginHooks, callback: never) => {
        hooks[name].push(callback)
      },
    },
  })
  await awaitStorageReady()
  await Promise.resolve()
  await Promise.resolve()
  return hooks
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('automatic backup lifecycle', () => {
  it.each([true, false])(
    'honors the resolved disableAutoBackup runtime setting %s',
    async (disableAutoBackup) => {
      vi.useFakeTimers()
      vi.spyOn(console, 'info').mockImplementation(() => {})
      mocks.snapshot.mockReturnValue([])
      mocks.write.mockResolvedValue(undefined)

      const hooks = await loadStoragePlugin({
        siteToken: 'test-token',
        dataDir: '/unused-mocked-data',
        disableAutoBackup,
      })
      vi.advanceTimersByTime(86_400_000)
      expect(mocks.snapshot).toHaveBeenCalledTimes(disableAutoBackup ? 0 : 1)
      await hooks.close[0]!()
    },
  )

  it('runs cleanup with backups disabled and stops it before closing storage', async () => {
    vi.useFakeTimers()
    const hooks = await loadStoragePlugin({
      siteToken: 'test-token',
      dataDir: '/unused-mocked-data',
      disableAutoBackup: true,
      expiredLinkRetentionDays: '0',
    })
    vi.advanceTimersByTime(86_400_000)
    expect(mocks.cleanup).toHaveBeenCalledOnce()
    expect(mocks.snapshot).not.toHaveBeenCalled()
    await hooks.close[0]!()
    vi.advanceTimersByTime(86_400_000)
    expect(mocks.cleanup).toHaveBeenCalledOnce()
  })

  it('runs analytics cleanup on startup and daily, and waits for an in-progress run before closing DuckDB', async () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'info').mockImplementation(() => {})
    const cleanupStarted = Promise.withResolvers<void>()
    const releaseCleanup = Promise.withResolvers<void>()
    const completed = vi.fn()

    mocks.analyticsCleanup.mockResolvedValueOnce(2).mockImplementationOnce(async () => {
      cleanupStarted.resolve()
      await releaseCleanup.promise
      completed()
      return 1
    })

    const hooks = await loadStoragePlugin({
      siteToken: 'test-token',
      dataDir: '/unused-mocked-data',
      disableAutoBackup: true,
      analyticsRetention: '30d',
    })
    expect(mocks.analyticsCleanup).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(86_400_000)
    await cleanupStarted.promise
    const closing = hooks.close[0]!()
    try {
      await Promise.resolve()
      expect(mocks.closeAnalytics).not.toHaveBeenCalled()
      expect(completed).not.toHaveBeenCalled()
    } finally {
      releaseCleanup.resolve()
      await closing
    }
    expect(completed).toHaveBeenCalledOnce()
    expect(mocks.closeAnalytics).toHaveBeenCalledOnce()
    expect(completed.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.closeAnalytics.mock.invocationCallOrder[0]!,
    )

    vi.advanceTimersByTime(86_400_000)
    expect(mocks.analyticsCleanup).toHaveBeenCalledTimes(2)
  })

  it('waits for an in-progress snapshot backup before closing SQLite', async () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'info').mockImplementation(() => {})
    const writeStarted = Promise.withResolvers<void>()
    const releaseWrite = Promise.withResolvers<void>()
    const completed = vi.fn()
    const link = (index: number): Link => ({
      id: `id-${index}`,
      slug: `slug-${index}`,
      url: 'https://example.com',
      createdAt: 1,
      updatedAt: 1,
      tags: [],
    })
    mocks.snapshot.mockReturnValue(Array.from({ length: 101 }, (_, index) => link(index)))
    mocks.write.mockImplementation(async (_area: string, _key: string, data: Uint8Array) => {
      writeStarted.resolve()
      await releaseWrite.promise
      const backup = JSON.parse(new TextDecoder().decode(data))
      expect(backup.count).toBe(101)
      expect(backup.links).toHaveLength(101)
      completed()
    })

    const hooks = await loadStoragePlugin({
      siteToken: 'test-token',
      dataDir: '/unused-mocked-data',
    })
    vi.advanceTimersByTime(86_400_000)
    await writeStarted.promise
    const closing = hooks.close[0]!()
    try {
      await Promise.resolve()
      expect(mocks.closeDatabase).not.toHaveBeenCalled()
      expect(mocks.closeAnalytics).not.toHaveBeenCalled()
      expect(mocks.closeLinkCache).not.toHaveBeenCalled()
      expect(completed).not.toHaveBeenCalled()
    } finally {
      releaseWrite.resolve()
      await closing
    }
    expect(completed).toHaveBeenCalledOnce()
    expect(mocks.closeDatabase).toHaveBeenCalledOnce()
    expect(mocks.closeLinkCache).toHaveBeenCalledOnce()
    expect(completed.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.closeLinkCache.mock.invocationCallOrder[0]!,
    )
    expect(completed.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.closeDatabase.mock.invocationCallOrder[0]!,
    )
    vi.advanceTimersByTime(86_400_000)
    expect(mocks.snapshot).toHaveBeenCalledOnce()
  })
})
