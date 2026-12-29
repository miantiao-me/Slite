import type { RawBuilder } from 'kysely'
import { sql } from 'kysely'
import type { H3Event } from 'nitro/h3'
import { z } from 'zod'

import type { FilterQuery, Query } from '#shared/schemas/query'
import { FilterQuerySchema, QuerySchema } from '#shared/schemas/query'

import { getSafeTimezone } from '../../utils/time'
import type { BlobsMap, DoublesMap } from './access-log'
import { blobsMap, doublesMap, logsMap } from './access-log'
import { buildAnalyticsFilter, buildAnalyticsOwnerFilter } from './filters'
import { createAnalyticsQuery } from './sql'

type MetricType = BlobsMap[keyof BlobsMap] | DoublesMap[keyof DoublesMap]

// Sink accepts every blob and double field; Slite has no Cloudflare-only COLO blob.
const validMetricTypes = [...Object.values(blobsMap), ...Object.values(doublesMap)] as [
  MetricType,
  ...MetricType[],
]

const viewUnits = { minute: '%Y-%m-%d %H:%M', hour: '%Y-%m-%d %H', day: '%Y-%m-%d' } as const

const ClientTimezoneSchema = z
  .string()
  .regex(/^[\w+-]+(?:\/[\w+-]+)*$/)
  .max(64)
  .default('Etc/UTC')
  .describe('IANA timezone used to bucket timestamps.')

export const ViewsQuerySchema = FilterQuerySchema.extend({
  unit: z.enum(['minute', 'hour', 'day']).describe('Time bucket size.'),
  clientTimezone: ClientTimezoneSchema,
})

const MetricTypeSchema = z.enum(validMetricTypes)

export const MetricsQuerySchema = QuerySchema.extend({
  type: MetricTypeSchema.describe('The access-log dimension to group by.'),
})

export const BatchMetricsQuerySchema = QuerySchema.extend({
  types: z
    .string()
    .max(128)
    .transform((types) => types.split(','))
    .pipe(z.array(MetricTypeSchema).min(1).max(5)),
})

export const HeatmapQuerySchema = FilterQuerySchema.extend({
  clientTimezone: ClientTimezoneSchema,
})

export const StatsExportQuerySchema = FilterQuerySchema.refine(
  (query) =>
    query.startAt === undefined || query.endAt === undefined || query.startAt <= query.endAt,
  { message: 'startAt must be less than or equal to endAt', path: ['startAt'] },
)

export type ViewsQuery = z.infer<typeof ViewsQuerySchema>
export type MetricsQuery = z.infer<typeof MetricsQuerySchema>
export type HeatmapQuery = z.infer<typeof HeatmapQuerySchema>
export type StatsExportQuery = z.infer<typeof StatsExportQuerySchema>

function distinctCount(column: string): RawBuilder<number> {
  return sql<number>`COUNT(DISTINCT ${sql.ref(column)})`
}

function distinctReferers(column: string): RawBuilder<number> {
  return sql<number>`COUNT(DISTINCT NULLIF(${sql.ref(column)}, ${''}))`
}

function filteredQuery(query: FilterQuery, event: H3Event) {
  const filter = buildAnalyticsFilter(query)
  const ownerFilter = buildAnalyticsOwnerFilter(event, query.id)
  let analyticsQuery = createAnalyticsQuery()
  if (filter) analyticsQuery = analyticsQuery.where(filter)
  if (ownerFilter) analyticsQuery = analyticsQuery.where(ownerFilter)
  return analyticsQuery
}

export function buildCountersQuery(query: FilterQuery, event: H3Event) {
  const statement = filteredQuery(query, event).select([
    sql<number>`COUNT(*)`.as('visits'),
    distinctCount(logsMap.ip!).as('visitors'),
    distinctReferers(logsMap.referer!).as('referers'),
  ])

  return query.id ? statement.select(sql.ref('index1').as('id')).groupBy('index1') : statement
}

export function buildViewsQuery(query: ViewsQuery, event: H3Event) {
  const timezone = getSafeTimezone(query.clientTimezone)

  return filteredQuery(query, event)
    .select([
      sql<string>`strftime(timezone(${sql.lit(timezone)}, ${sql.ref('timestamp')}), ${sql.lit(viewUnits[query.unit])})`.as(
        'time',
      ),
      sql<number>`COUNT(*)`.as('visits'),
      sql<number>`COUNT(DISTINCT ${sql.ref(logsMap.ip!)})`.as('visitors'),
    ])
    .groupBy('time')
    .orderBy('time')
}

function selectMetrics(
  statement: ReturnType<typeof filteredQuery>,
  type: MetricType,
  limit: number,
) {
  return statement
    .select([sql.ref(logsMap[type]!).as('name'), sql<number>`COUNT(*)`.as('count')])
    .groupBy('name')
    .orderBy('count', 'desc')
    .limit(sql.lit(limit))
}

export function buildMetricsQuery(query: MetricsQuery, event: H3Event) {
  return selectMetrics(filteredQuery(query, event), query.type, query.limit)
}

export function buildBatchMetricsQueries(
  query: z.infer<typeof BatchMetricsQuerySchema>,
  event: H3Event,
) {
  const statement = filteredQuery(query, event)
  return Array.from(
    new Set(query.types),
    (type) => [type, selectMetrics(statement, type, query.limit)] as const,
  )
}

export function buildHeatmapQuery(query: HeatmapQuery, event: H3Event) {
  const timezone = getSafeTimezone(query.clientTimezone)
  const tzTimestamp = sql<string>`timezone(${sql.lit(timezone)}, ${sql.ref('timestamp')})`

  return filteredQuery(query, event)
    .select([
      sql<number>`isodow(${tzTimestamp})`.as('weekday'),
      sql<number>`hour(${tzTimestamp})`.as('hour'),
      sql<number>`COUNT(*)`.as('visits'),
      sql<number>`COUNT(DISTINCT ${sql.ref(logsMap.ip!)})`.as('visitors'),
    ])
    .groupBy(['weekday', 'hour'])
    .orderBy('weekday')
    .orderBy('hour')
}

export function buildAccessExportQuery(query: StatsExportQuery, event: H3Event) {
  return filteredQuery(query, event)
    .select([
      sql.ref(logsMap.slug!).as('slug'),
      sql.ref(logsMap.url!).as('url'),
      distinctCount(logsMap.ip!).as('viewer'),
      sql<number>`COUNT(*)`.as('views'),
      distinctReferers(logsMap.referer!).as('referer'),
    ])
    .groupBy(['slug', 'url'])
    .orderBy('views', 'desc')
}

export function buildEventsQuery(query: Query, event: H3Event) {
  return filteredQuery(query, event)
    .select([
      ...Object.entries(blobsMap)
        .filter(([, name]) => name !== 'ip')
        .map(([column, name]) => sql.ref(column).as(name)),
      sql.ref('double1').as('latitude'),
      sql.ref('double2').as('longitude'),
      sql<string>`CASE double3 WHEN 1 THEN 'bot' WHEN 2 THEN 'preview' ELSE 'regular' END`.as(
        'trafficType',
      ),
      sql<string>`CAST(event_id AS VARCHAR)`.as('id'),
      sql<number>`CAST(floor(epoch(timestamp)) AS BIGINT)`.as('timestamp'),
    ])
    .orderBy('access_events.timestamp', 'desc')
    .orderBy('event_id', 'desc')
    .limit(query.limit)
}

export function buildLocationsQuery(query: Query, event: H3Event) {
  return filteredQuery(query, event)
    .where('double1', 'is not', null)
    .where('double2', 'is not', null)
    .select([
      sql.ref('blob8').as(blobsMap.blob8),
      sql.ref('double1').as(doublesMap.double1),
      sql.ref('double2').as(doublesMap.double2),
      sql<number>`COUNT(*)`.as('count'),
    ])
    .groupBy(['blob8', 'double1', 'double2'])
    .orderBy('count', 'desc')
    .limit(query.limit)
}
