import { defineMiddleware } from 'nitro'
import { createError } from 'nitro/h3'

import {
  awaitStorageReady,
  getGeneratedSiteToken,
  getStorageGateState,
} from '../plugins/00.storage'

export default defineMiddleware(async (event) => {
  const generatedSiteToken = getGeneratedSiteToken()
  if (generatedSiteToken) {
    event.context.generatedSiteToken = generatedSiteToken
  }

  await awaitStorageReady()
  if (getStorageGateState().failed) {
    throw createError({
      status: 503,
      statusText: 'Storage unavailable',
    })
  }
})
