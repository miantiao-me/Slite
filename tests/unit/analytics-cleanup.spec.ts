import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import {
  closeAnalytics,
  initializeAnalytics,
  queryAnalytics,
  runAnalytics,
} from '../../server/database/analytics'
import {
  cleanupAnalyticsEvents,
  parseAnalyticsRetention,
  startAutomaticAnalyticsCleanup,
  stopAutomaticAnalyticsCleanup,
} from '../../server/utils/analytics-cleanup'

const day = 86_400
let directory: string

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'slite-analytics-cleanup-'))
  await initializeAnalytics(directory)
  vi.spyOn(console, 'info').mockImplementation(() => {})
})

afterEach(async () => {
  await stopAutomaticAnalyticsCleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  await closeAnalytics()
  await rm(directory, { recursive: true, force: true })
})

async function seedEvent(timestampSeconds: number, slug = 'example'): Promise<string> {
  const id = randomUUID()
  await runAnalytics(
    'INSERT INTO access_events (event_id, index1, timestamp, blob1) VALUES (?, ?, to_timestamp(?), ?)',
    [id, slug, timestampSeconds, slug],
  )
  return id
}

async function remainingIds(): Promise<string[]> {
  const rows = await queryAnalytics('SELECT CAST(event_id AS VARCHAR) AS id FROM access_events')
  return rows.map((row) => String(row.id)).sort()
}

describe('analytics retention parsing and cleanup', () => {
  it.each([undefined, null, '', '   '])(
    'silently skips empty retention %j without warnings',
    async (value) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      vi.useFakeTimers()
      vi.setSystemTime(1_800_000_000 * 1000)

      await seedEvent(1_000)
      expect(parseAnalyticsRetention(value)).toBeUndefined()
      expect(await cleanupAnalyticsEvents(value)).toBe(0)
      expect(await remainingIds()).toHaveLength(1)

      startAutomaticAnalyticsCleanup(value)
      expect(vi.getTimerCount()).toBe(0)
      expect(warn).not.toHaveBeenCalled()
    },
  )

  it.each([
    '0d',
    '0m',
    '0y',
    '-7d',
    '1.5m',
    '30',
    '10w',
    '36501d',
    '1201m',
    '101y',
    '9007199254740991d',
    'invalid',
    true,
    30,
  ])('warns and skips invalid retention %j', async (value) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.useFakeTimers()
    vi.setSystemTime(1_800_000_000 * 1000)

    await seedEvent(1_000)
    expect(parseAnalyticsRetention(value)).toBeUndefined()
    expect(await cleanupAnalyticsEvents(value)).toBe(0)
    expect(await remainingIds()).toHaveLength(1)

    startAutomaticAnalyticsCleanup(value)
    expect(vi.getTimerCount()).toBe(0)
    expect(warn).toHaveBeenCalled()
  })

  it('parses day, month, and year aliases case-insensitively with optional whitespace', () => {
    expect(parseAnalyticsRetention('30d')).toEqual({ amount: 30, unit: 'day' })
    expect(parseAnalyticsRetention(' 7 Days ')).toEqual({ amount: 7, unit: 'day' })
    expect(parseAnalyticsRetention('1 DAY')).toEqual({ amount: 1, unit: 'day' })
    expect(parseAnalyticsRetention('6m')).toEqual({ amount: 6, unit: 'month' })
    expect(parseAnalyticsRetention('3 mo')).toEqual({ amount: 3, unit: 'month' })
    expect(parseAnalyticsRetention('12 months')).toEqual({ amount: 12, unit: 'month' })
    expect(parseAnalyticsRetention('1y')).toEqual({ amount: 1, unit: 'year' })
    expect(parseAnalyticsRetention('2 YR')).toEqual({ amount: 2, unit: 'year' })
    expect(parseAnalyticsRetention('5 years')).toEqual({ amount: 5, unit: 'year' })
  })

  it('deletes events strictly older than N days and preserves boundary and newer events', async () => {
    const now = 1_800_000_000
    vi.useFakeTimers()
    vi.setSystemTime(now * 1000)

    await seedEvent(now - 30 * day - 1)
    const boundary = await seedEvent(now - 30 * day)
    const recent = await seedEvent(now - day)

    expect(await cleanupAnalyticsEvents('30d')).toBe(1)
    expect(await remainingIds()).toEqual([boundary, recent].sort())
    expect(await cleanupAnalyticsEvents('30d')).toBe(0)
  })

  it('respects calendar month and leap-year boundaries', async () => {
    vi.useFakeTimers()

    // 2024-03-31T12:00:00Z minus 1 month clamps to 2024-02-29T12:00:00Z.
    const mar31 = Date.parse('2024-03-31T12:00:00Z') / 1000
    const feb29 = Date.parse('2024-02-29T12:00:00Z') / 1000
    vi.setSystemTime(mar31 * 1000)

    await seedEvent(feb29 - 1)
    const keptMonthBoundary = await seedEvent(feb29)
    expect(await cleanupAnalyticsEvents('1m')).toBe(1)
    expect(await remainingIds()).toEqual([keptMonthBoundary])

    // 2024-02-29T12:00:00Z minus 1 year clamps to 2023-02-28T12:00:00Z.
    const feb28PrevYear = Date.parse('2023-02-28T12:00:00Z') / 1000
    vi.setSystemTime(feb29 * 1000)

    await seedEvent(feb28PrevYear - 1)
    const keptYearBoundary = await seedEvent(feb28PrevYear)
    expect(await cleanupAnalyticsEvents('1y')).toBe(1)
    expect(await remainingIds()).toEqual([keptMonthBoundary, keptYearBoundary].sort())
  })

  it('runs immediately on startup, repeats every 24 hours without duplicate timers, and stops cleanly', async () => {
    const now = 1_800_000_000
    vi.useFakeTimers()
    vi.setSystemTime(now * 1000)

    await seedEvent(now - 8 * day)
    const secondDayExpiry = await seedEvent(now - 6 * day - 1)
    const permanent = await seedEvent(now)

    startAutomaticAnalyticsCleanup('7d')
    startAutomaticAnalyticsCleanup('7d')
    expect(vi.getTimerCount()).toBe(1)

    // Drain the DuckDB serial queue so the immediate startup run finishes without stopping the timer.
    expect(await remainingIds()).toEqual([permanent, secondDayExpiry].sort())
    await Promise.resolve()

    // Advance 24 hours on the same active schedule so secondDayExpiry crosses the 7-day threshold.
    await vi.advanceTimersByTimeAsync(day * 1000)
    await stopAutomaticAnalyticsCleanup()
    expect(await remainingIds()).toEqual([permanent])

    // Stopped scheduler must not fire again.
    await seedEvent(now - 30 * day)
    await vi.advanceTimersByTimeAsync(day * 1000)
    expect(await remainingIds()).toHaveLength(2)
  })
})
