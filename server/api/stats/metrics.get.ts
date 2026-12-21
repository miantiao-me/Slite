import { defineHandler, defineRouteMeta } from 'nitro'
import { getValidatedQuery } from 'nitro/h3'

import { buildMetricsQuery, MetricsQuerySchema } from '../../utils/analytics-queries'
import { useAnalytics } from '../../utils/analytics-sql'

defineRouteMeta({
  openAPI: {
    description: 'Get aggregated access metrics by dimension',
    security: [{ bearerAuth: [] }],
  },
})

export default defineHandler(async (event) => {
  const query = await getValidatedQuery(event, MetricsQuerySchema.parse)
  return useAnalytics(event, buildMetricsQuery(query, event))
})
