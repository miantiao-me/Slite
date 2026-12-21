import { defineHandler, defineRouteMeta } from 'nitro'
import { createError, getRouterParam, getValidatedQuery, setResponseHeader } from 'nitro/h3'

import { generateCsv } from '#shared/utils/csv'
import { createExportFilename } from '#shared/utils/export-file'

import { buildAccessExportQuery, StatsExportQuerySchema } from '../../utils/analytics-queries'
import { useAnalytics } from '../../utils/analytics-sql'

defineRouteMeta({
  openAPI: {
    description: 'Export access analytics as CSV',
    security: [{ bearerAuth: [] }],
  },
})

const CsvColumns = ['slug', 'url', 'viewer', 'views', 'referer'] as const

interface AccessExportRow {
  slug?: string
  url?: string
  viewer?: number
  views?: number
  referer?: number
}

function toCsv(rows: AccessExportRow[]): string {
  return generateCsv(
    [...CsvColumns],
    rows.map((row) => CsvColumns.map((column) => row[column])),
  )
}

export default defineHandler(async (event) => {
  if (getRouterParam(event, 'action') !== 'export') {
    throw createError({ status: 404, statusText: 'Not Found' })
  }

  const query = await getValidatedQuery(event, StatsExportQuerySchema.parse)
  const result = (await useAnalytics(event, buildAccessExportQuery(query, event))) as {
    data?: AccessExportRow[]
  }
  const csv = toCsv(result.data ?? [])

  setResponseHeader(event, 'Content-Type', 'text/csv; charset=utf-8')
  setResponseHeader(
    event,
    'Content-Disposition',
    `attachment; filename="${createExportFilename('slite-access', 'csv')}"`,
  )
  setResponseHeader(event, 'Cache-Control', 'no-store')

  return csv
})
