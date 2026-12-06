defineRouteMeta({
  openAPI: {
    description: 'Manually trigger a backup to private local storage',
    security: [{ bearerAuth: [] }],
  },
})

export default eventHandler(async (event) => {
  if (!isAdmin(event))
    throw createError({ status: 403, statusText: 'Forbidden' })

  await backupLinksToDisk(true)

  return {
    success: true,
    message: 'Backup completed successfully',
  }
})
