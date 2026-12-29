import { eq } from 'drizzle-orm'
import type { RawBuilder } from 'kysely'
import { sql } from 'kysely'
import type { H3Event } from 'nitro/h3'
import { createError } from 'nitro/h3'

import { exclusionKeys } from '#shared/schemas/analytics'
import type { FilterQuery } from '#shared/schemas/query'
import { parseMetricValues } from '#shared/utils/metric-values'

import { links } from '../../database/schema'
import { getDatabase } from '../../database/sqlite'
import { getOwnerScope } from '../../utils/ownership'
import type { BlobsKey } from './access-log'
import { blobsMap, logsMap } from './access-log'
import { trafficTypes } from './traffic'

function queryValues(value: string, field?: string): string[] {
  const values =
    field && field !== 'slug' && field !== 'domain' && Object.hasOwn(exclusionKeys, field)
      ? parseMetricValues(value)
      : value.split(',')
  // oxlint-disable-next-line no-control-regex
  if (values.some((item) => /[\u0000-\u001f\u007f]/u.test(item)))
    throw createError({
      status: 400,
      statusText: 'Analytics filters must not contain control characters',
    })
  return values
}

function inFilter(column: string, values: string[]): RawBuilder<boolean> {
  return sql<boolean>`${sql.ref(column)} in (${sql.join(values)})`
}

export function buildAnalyticsOwnerFilter(
  event: H3Event,
  id: FilterQuery['id'],
): RawBuilder<boolean> | undefined {
  const scope = getOwnerScope(event)
  if (scope.admin) return

  const requestedIds = new Set(id ? queryValues(id).filter(Boolean) : [])
  const ownedLinks = getDatabase()
    .select({ id: links.id, slug: links.slug })
    .from(links)
    .where(eq(links.ownerEmail, scope.email))
    .all()
  const matchingLinks = requestedIds.size
    ? ownedLinks.filter((link) => requestedIds.has(link.id))
    : ownedLinks
  const linksById = Map.groupBy(matchingLinks, (link) => link.id)

  if (requestedIds.size > linksById.size)
    throw createError({ status: 404, statusText: 'Not Found' })
  if (!linksById.size) return sql<boolean>`1 = 0`

  // Link IDs can be supplied by callers. Match each ID to its owned slugs.
  const matches = Array.from(linksById, ([linkId, records]) => {
    const slugs = records.map((record) => record.slug)
    return sql<boolean>`(index1 = ${linkId} and ${inFilter(logsMap.slug!, slugs)})`
  })
  return sql<boolean>`(${sql.join(matches, sql` or `)})`
}

export function buildAnalyticsFilter(query: FilterQuery): RawBuilder<boolean> | undefined {
  const filters: RawBuilder<boolean>[] = []
  if (query.trafficType && query.trafficType !== 'all')
    filters.push(sql<boolean>`double3 = ${trafficTypes.indexOf(query.trafficType)}`)
  for (const [field, key] of Object.entries(exclusionKeys)) {
    const value = query[key]
    if (value === undefined) continue
    const column = sql.ref(logsMap[field as keyof typeof exclusionKeys]!)
    const values = field.startsWith('utm_') ? [value] : queryValues(value, field)
    filters.push(sql<boolean>`${column} not in (${sql.join(values)})`)
  }

  if (query.id) {
    const ids = queryValues(query.id).filter(Boolean)
    if (ids.length) filters.push(inFilter('index1', ids))
  }

  const blobKeys = Object.keys(blobsMap) as BlobsKey[]
  for (const blobKey of blobKeys) {
    const queryKey = blobsMap[blobKey] as keyof FilterQuery
    const value = query[queryKey]
    // UTM labels can contain commas. Empty labels select untagged visits.
    if ((queryKey === 'utm_source' || queryKey === 'utm_campaign') && typeof value === 'string')
      filters.push(sql<boolean>`${sql.ref(blobKey)} = ${value}`)
    else if (typeof value === 'string' && value)
      filters.push(inFilter(blobKey, queryValues(value, queryKey)))
  }

  if (query.startAt !== undefined) {
    const startTimestamp = Math.floor(Number(query.startAt))
    filters.push(sql<boolean>`${sql.ref('timestamp')} >= to_timestamp(${startTimestamp})`)
  }

  if (query.endAt !== undefined) {
    const endTimestamp = Math.floor(Number(query.endAt))
    filters.push(sql<boolean>`${sql.ref('timestamp')} <= to_timestamp(${endTimestamp})`)
  }

  return filters.length ? sql<boolean>`${sql.join(filters, sql` and `)}` : undefined
}
