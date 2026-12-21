import { defineHandler, defineRouteMeta } from 'nitro'
import { createError } from 'nitro/h3'

import { backupLinksToDisk } from '../utils/backup'
import { isAdmin } from '../utils/ownership'

defineRouteMeta({
  openAPI: {
    description: 'Manually trigger a backup to private local storage',
    security: [{ bearerAuth: [] }],
  },
})

export default defineHandler(async (event) => {
  if (!isAdmin(event)) throw createError({ status: 403, statusText: 'Forbidden' })

  await backupLinksToDisk(true)

  return {
    success: true,
    message: 'Backup completed successfully',
  }
})
