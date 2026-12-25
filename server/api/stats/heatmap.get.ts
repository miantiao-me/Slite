import { defineHandler, defineRouteMeta } from 'nitro'
import { getValidatedQuery } from 'nitro/h3'

import { buildHeatmapQuery, HeatmapQuerySchema } from '../../services/analytics/queries'
import { useAnalytics } from '../../services/analytics/sql'

defineRouteMeta({
  openAPI: {
    description: 'Get access visits by weekday and hour',
    security: [{ bearerAuth: [] }],
  },
})

export default defineHandler(async (event) => {
  const query = await getValidatedQuery(event, HeatmapQuerySchema.parse)
  return useAnalytics(event, buildHeatmapQuery(query, event))
})
