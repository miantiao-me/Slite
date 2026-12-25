import { defineHandler, defineRouteMeta } from 'nitro'
import { getValidatedQuery } from 'nitro/h3'

import { QuerySchema } from '#shared/schemas/query'

import { buildEventsQuery } from '../../services/analytics/queries'
import { useAnalytics } from '../../services/analytics/sql'

defineRouteMeta({
  openAPI: {
    description: 'List recent access events',
    security: [{ bearerAuth: [] }],
  },
})

export default defineHandler(async (event) => {
  const query = await getValidatedQuery(event, QuerySchema.parse)
  const result = await useAnalytics(event, buildEventsQuery(query, event))
  return result.data
})
