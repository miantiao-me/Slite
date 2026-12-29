import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { H3Event } from 'nitro/h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { links } from '../../server/database/schema'
import { closeDatabase, initializeDatabase } from '../../server/database/sqlite'
import {
  buildCountersQuery,
  buildEventsQuery,
  buildHeatmapQuery,
  buildLocationsQuery,
  buildMetricsQuery,
  buildViewsQuery,
} from '../../server/services/analytics/queries'
import { compileAnalyticsQuery } from '../../server/services/analytics/sql'
import { FilterQuerySchema, type FilterQuery, type Query } from '../../shared/schemas/query'
import { serializeMetricValues } from '../../shared/utils/metric-values'

beforeEach(() => {
  vi.stubEnv('SLITE_LIST_QUERY_LIMIT', '500')
  vi.stubEnv('SLITE_ADMIN_EMAILS', 'admin@example.com')
})

afterEach(() => {
  vi.unstubAllEnvs()
})

vi.mock('../../server/database/analytics', () => ({ queryAnalytics: vi.fn() }))

vi.mock('../../server/services/analytics/access-log', async () => {
  const blobsMap = {
    blob1: 'slug',
    blob2: 'url',
    blob3: 'ua',
    blob4: 'ip',
    blob5: 'referer',
    blob6: 'country',
    blob7: 'region',
    blob8: 'city',
    blob9: 'timezone',
    blob10: 'language',
    blob11: 'os',
    blob12: 'browser',
    blob13: 'browserType',
    blob14: 'device',
    blob15: 'deviceType',
    blob17: 'domain',
    blob18: 'utm_source',
    blob19: 'utm_campaign',
  }
  const doublesMap = {
    double1: 'latitude',
    double2: 'longitude',
  }
  return {
    blobsMap,
    doublesMap,
    logsMap: Object.fromEntries(
      [...Object.entries(blobsMap), ...Object.entries(doublesMap)].map(([column, name]) => [
        name,
        column,
      ]),
    ),
  }
})

const event = {
  context: { authMethod: 'site-token', userEmail: 'root@localhost' },
} as unknown as H3Event
const filters: FilterQuery = { slug: 'abc' }

describe('analytics query builders', () => {
  it('compiles counters without a LIMIT clause', () => {
    const compiled = compileAnalyticsQuery(buildCountersQuery(filters, event))

    expect(compiled.sql).toBe(
      'select COUNT(*) as visits, COUNT(DISTINCT blob4) as visitors, COUNT(DISTINCT NULLIF(blob5, ?)) as referers from access_events where blob1 in (?)',
    )
    expect(compiled.parameters).toEqual(['', 'abc'])
  })

  it('compiles views buckets with the client timezone and no LIMIT', () => {
    const compiled = compileAnalyticsQuery(
      buildViewsQuery({ ...filters, unit: 'hour', clientTimezone: 'Asia/Shanghai' }, event),
    )

    expect(compiled.sql).toContain(
      "strftime(timezone('Asia/Shanghai', timestamp), '%Y-%m-%d %H') as time",
    )
    expect(compiled.sql).toContain('group by time')
    expect(compiled.sql).not.toContain('limit')
    expect(compiled.parameters).toEqual(['abc'])
  })

  it('falls back to Etc/UTC for an unknown client timezone', () => {
    const compiled = compileAnalyticsQuery(
      buildViewsQuery({ unit: 'day', clientTimezone: 'Not/A-Zone' }, event),
    )

    expect(compiled.sql).toContain("'Etc/UTC'")
  })

  it('compiles the heatmap without a LIMIT clause', () => {
    const compiled = compileAnalyticsQuery(buildHeatmapQuery({ clientTimezone: 'Etc/UTC' }, event))

    expect(compiled.sql).toContain('group by weekday, hour')
    expect(compiled.sql).not.toContain('limit')
  })

  it('inlines the validated row limit for metrics', () => {
    const query: Query & { type: 'browser' } = { type: 'browser', limit: 25 }
    const compiled = compileAnalyticsQuery(buildMetricsQuery(query, event))

    expect(compiled.sql).toContain('group by name order by count desc limit 25')
    expect(compiled.parameters).toEqual([])
  })

  it('supports filtering and grouping by domain via blob17', () => {
    const query: Query & { type: 'domain' } = {
      type: 'domain',
      domain: 'go.example.com',
      limit: 10,
    }
    const compiled = compileAnalyticsQuery(buildMetricsQuery(query, event))

    expect(compiled.sql).toContain(
      'select blob17 as name, COUNT(*) as count from access_events where blob17 in (?) group by name order by count desc limit 10',
    )
    expect(compiled.parameters).toEqual(['go.example.com'])
  })

  it.each([
    ['utm_source', 'blob18'],
    ['utm_campaign', 'blob19'],
  ] as const)('groups by %s and matches both UTM labels exactly', (type, column) => {
    const filters = { utm_source: 'posters,print', utm_campaign: '' }
    const metrics = compileAnalyticsQuery(buildMetricsQuery({ type, ...filters, limit: 10 }, event))
    expect(metrics.sql).toContain(`select ${column} as name`)
    expect(metrics.sql).toContain('blob18 = ? and blob19 = ?')
    expect(metrics.parameters).toEqual(['posters,print', ''])

    const counters = compileAnalyticsQuery(buildCountersQuery(filters, event))
    expect(counters.sql).toContain('blob18 = ? and blob19 = ?')
    expect(counters.parameters).toEqual(['', 'posters,print', ''])
  })

  it('keeps events and locations limits as bound parameters', () => {
    const events = compileAnalyticsQuery(buildEventsQuery({ limit: 25 }, event))
    expect(events.sql).toContain('order by access_events.timestamp desc, event_id desc limit ?')
    expect(events.parameters).toEqual([25])

    const locations = compileAnalyticsQuery(buildLocationsQuery({ limit: 25 }, event))
    expect(locations.sql).toContain('double1 is not null')
    expect(locations.sql).toContain('group by blob8, double1, double2')
    expect(locations.parameters).toEqual([25])
  })

  it('builds filter-only queries without a WHERE clause', () => {
    for (const compiled of [
      compileAnalyticsQuery(buildCountersQuery({}, event)),
      compileAnalyticsQuery(buildViewsQuery({ unit: 'minute', clientTimezone: 'Etc/UTC' }, event)),
      compileAnalyticsQuery(buildHeatmapQuery({ clientTimezone: 'Etc/UTC' }, event)),
    ]) {
      expect(compiled.sql).toContain('from access_events')
      expect(compiled.sql).not.toContain('where')
    }
  })

  it('scopes non-admin analytics to owned slugs and rejects foreign IDs with 404', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'slite-analytics-owner-'))
    try {
      const db = initializeDatabase(dir)
      const emptyUserEvent = {
        context: { authMethod: 'access-user', userEmail: 'empty@example.com' },
      } as unknown as H3Event
      const emptyCompiled = compileAnalyticsQuery(buildCountersQuery({}, emptyUserEvent))
      expect(emptyCompiled.sql).toContain('1 = 0')
      expect(emptyCompiled.sql).not.toContain('group by')

      const now = Math.floor(Date.now() / 1000)
      db.insert(links)
        .values([
          {
            slug: 'own-slug',
            id: 'shared-id',
            url: 'https://example.com',
            normalizedUrl: 'https://example.com',
            createdAt: now,
            updatedAt: now,
            ownerEmail: 'alice@example.com',
          },
          {
            slug: 'other-slug',
            id: 'shared-id',
            url: 'https://example.com',
            normalizedUrl: 'https://example.com',
            createdAt: now,
            updatedAt: now,
            ownerEmail: 'bob@example.com',
          },
          {
            slug: 'bob-only',
            id: 'bob-id',
            url: 'https://example.com',
            normalizedUrl: 'https://example.com',
            createdAt: now,
            updatedAt: now,
            ownerEmail: 'bob@example.com',
          },
        ])
        .run()

      const aliceEvent = {
        context: { authMethod: 'access-user', userEmail: 'alice@example.com' },
      } as unknown as H3Event
      const scoped = compileAnalyticsQuery(buildCountersQuery({}, aliceEvent))
      expect(scoped.sql).toContain('(index1 = ? and blob1 in (?))')
      expect(scoped.parameters).toEqual(['', 'shared-id', 'own-slug'])

      expect(() => buildCountersQuery({ id: 'bob-id' }, aliceEvent)).toThrow('Not Found')
    } finally {
      closeDatabase()
      await rm(dir, { recursive: true, force: true })
    }
  })
})

it('combines traffic, multiple exclusions and exact campaign labels', () => {
  const result = compileAnalyticsQuery(
    buildCountersQuery(
      {
        trafficType: 'preview',
        excludeCountry: 'DE,GB',
        excludeUtmSource: 'news,print',
        utm_campaign: '',
        browser: 'Chrome,Firefox',
      },
      event,
    ),
  )
  expect(result.sql).toContain('double3 = ')
  expect(result.sql).toContain('blob6 not in')
  expect(result.sql).toContain('blob18 not in')
  expect(result.sql).toContain('blob12 in')
  expect(result.parameters).toEqual(
    expect.arrayContaining([2, 'DE', 'GB', 'news,print', 'Chrome', 'Firefox', '']),
  )
})

it('applies chart exclusions to exact device, location and link labels', () => {
  const query = FilterQuerySchema.parse({
    deviceType: serializeMetricValues('deviceType', ['']),
    excludeDevice: serializeMetricValues('device', ['Example, XL', 'tablet']),
    excludeCity: 'Berlin',
    excludeLanguage: 'en',
    excludeRegion: 'CA',
    excludeTimezone: 'Europe/London',
    excludeBrowserType: 'crawler',
    excludeDomain: 'go.example.com',
    excludeSlug: 'abc',
  })
  const result = compileAnalyticsQuery(buildCountersQuery(query, event))
  expect(result.sql).toContain('blob15 in')
  for (const column of [1, 7, 8, 9, 10, 13, 14, 17])
    expect(result.sql).toContain('blob' + column + ' not in')
  expect(result.parameters).toEqual(
    expect.arrayContaining([
      '',
      'Example, XL',
      'tablet',
      'Berlin',
      'en',
      'CA',
      'Europe/London',
      'crawler',
      'go.example.com',
      'abc',
    ]),
  )
})
