import { defineHandler, defineRouteMeta } from 'nitro'
import { createError } from 'nitro/h3'

import { getRuntimeConfig } from '../config/runtime'
import { getJwtLogoutUrl, isJwtAuthEnabled } from '../utils/jwt-auth'
import { requestOrigin } from '../utils/origin'
import { isAdmin } from '../utils/ownership'

defineRouteMeta({
  openAPI: {
    description: 'Verify the current authentication method',
    security: [{ bearerAuth: [] }],
    responses: {
      200: {
        description: 'The authentication credentials are valid',
      },
      default: {
        description: 'The authentication credentials are invalid',
      },
    },
  },
})

export default defineHandler((event) => {
  const authMethod: unknown = event.context.authMethod
  const userID: unknown = event.context.userID
  const userEmail: unknown = event.context.userEmail
  const displayName: unknown = event.context.displayName
  if (
    (authMethod !== 'site-token' &&
      authMethod !== 'access-user' &&
      authMethod !== 'access-service') ||
    typeof userID !== 'string' ||
    !userID ||
    typeof userEmail !== 'string' ||
    !userEmail
  ) {
    throw createError({
      status: 401,
      statusText: 'Unauthorized',
    })
  }

  const { disableOg, redirectWithQuery } = getRuntimeConfig(event)
  const accessLogoutUrl = getJwtLogoutUrl(event)

  return {
    name: 'Slite',
    url: requestOrigin(event),
    authMethod,
    userID,
    userEmail,
    ...(authMethod === 'access-user' && typeof displayName === 'string' ? { displayName } : {}),
    accessEnabled: isJwtAuthEnabled(event),
    ...(accessLogoutUrl ? { accessLogoutUrl } : {}),
    isAdmin: isAdmin(event),
    disableOg: Boolean(disableOg),
    redirectWithQuery: Boolean(redirectWithQuery),
  }
})
