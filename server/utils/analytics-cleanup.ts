import type { AnalyticsRetentionUnit } from '../database/analytics'
import { deleteExpiredAnalyticsEvents } from '../database/analytics'

export interface AnalyticsRetention {
  amount: number
  unit: AnalyticsRetentionUnit
}

const MAX_RETENTION_BY_UNIT: Record<AnalyticsRetentionUnit, number> = {
  day: 36_500,
  month: 1_200,
  year: 100,
}

const RETENTION_UNIT_ALIASES: Record<string, AnalyticsRetentionUnit> = {
  d: 'day',
  day: 'day',
  days: 'day',
  m: 'month',
  mo: 'month',
  month: 'month',
  months: 'month',
  y: 'year',
  yr: 'year',
  year: 'year',
  years: 'year',
}

export function parseAnalyticsRetention(retention: unknown): AnalyticsRetention | undefined {
  if (retention === undefined || retention === null) return undefined

  if (typeof retention !== 'string') {
    console.warn(
      '[analytics-cleanup] NUXT_ANALYTICS_RETENTION must be a positive integer followed by d, m, or y (e.g. 30d, 6m, 1y); skipping cleanup',
    )
    return undefined
  }

  const value = retention.trim()
  if (!value) return undefined

  const match = /^(\d+)\s*([a-z]+)$/i.exec(value)
  const amount = match ? Number(match[1]) : Number.NaN
  const unit = match ? RETENTION_UNIT_ALIASES[match[2]!.toLowerCase()] : undefined

  if (
    !unit ||
    !Number.isSafeInteger(amount) ||
    amount < 1 ||
    amount > MAX_RETENTION_BY_UNIT[unit]
  ) {
    console.warn(
      '[analytics-cleanup] NUXT_ANALYTICS_RETENTION must be a positive integer followed by d, m, or y (e.g. 30d, 6m, 1y); skipping cleanup',
    )
    return undefined
  }

  return { amount, unit }
}

async function runCleanup(parsed: AnalyticsRetention): Promise<number> {
  const deleted = await deleteExpiredAnalyticsEvents(Date.now() / 1000, parsed.amount, parsed.unit)
  console.info(`[analytics-cleanup] Deleted ${deleted} expired access log events`)
  return deleted
}

export async function cleanupAnalyticsEvents(retention: unknown): Promise<number> {
  const parsed = parseAnalyticsRetention(retention)
  if (!parsed) return 0
  return runCleanup(parsed)
}

let cleanupTimer: ReturnType<typeof setInterval> | undefined
let runningCleanup: Promise<unknown> | undefined

function triggerCleanup(parsed: AnalyticsRetention): void {
  if (runningCleanup) return
  runningCleanup = runCleanup(parsed)
    .catch((error) => console.error('[analytics-cleanup] Scheduled cleanup failed', error))
    .finally(() => {
      runningCleanup = undefined
    })
}

export function startAutomaticAnalyticsCleanup(retention: unknown): void {
  if (cleanupTimer) return
  const parsed = parseAnalyticsRetention(retention)
  if (!parsed) return
  triggerCleanup(parsed)
  cleanupTimer = setInterval(() => {
    triggerCleanup(parsed)
  }, 86_400_000)
  cleanupTimer.unref()
}

export async function stopAutomaticAnalyticsCleanup(): Promise<void> {
  clearInterval(cleanupTimer)
  cleanupTimer = undefined
  await runningCleanup
}
