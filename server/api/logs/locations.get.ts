import { defineHandler, defineRouteMeta } from 'nitro'
import { getValidatedQuery } from 'nitro/h3'

import { QuerySchema } from '#shared/schemas/query'

import { buildLocationsQuery } from '../../services/analytics/queries'
import { useAnalytics } from '../../services/analytics/sql'

defineRouteMeta({
  openAPI: {
    description: 'List recent access locations with counts',
    security: [{ bearerAuth: [] }],
  },
})

export default defineHandler(async (event) => {
  const query = await getValidatedQuery(event, QuerySchema.parse)
  return useAnalytics(event, buildLocationsQuery(query, event))
})
