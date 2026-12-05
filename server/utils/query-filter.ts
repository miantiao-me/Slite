import type { RawBuilder } from 'kysely'
import type { FilterQuery } from '#shared/schemas/query'
import type { BlobsKey } from './access-log'
import { sql } from 'kysely'
import { blobsMap } from './access-log'

function queryValues(value: string, omitEmpty = false): string[] {
  if ([...value].some((character) => {
    const code = character.charCodeAt(0)
    return code <= 0x1F || code === 0x7F
  })) {
    throw new Error('Analytics filters must not contain control characters')
  }

  const values = value.split(',')
  return omitEmpty ? values.filter(Boolean) : values
}

function inFilter(column: string, values: string[]): RawBuilder<boolean> {
  return sql<boolean>`${sql.ref(column)} in (${sql.join(values)})`
}

export function buildAnalyticsFilter(query: FilterQuery): RawBuilder<boolean> | undefined {
  const filters: RawBuilder<boolean>[] = []
  if (query.id) {
    const ids = queryValues(query.id, true)
    if (ids.length)
      filters.push(inFilter('index1', ids))
  }

  const blobKeys = Object.keys(blobsMap) as BlobsKey[]
  for (const blobKey of blobKeys) {
    const queryKey = blobsMap[blobKey] as keyof FilterQuery
    const value = query[queryKey]
    if (typeof value === 'string' && value)
      filters.push(inFilter(blobKey, queryValues(value)))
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
