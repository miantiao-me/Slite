import type { H3Event } from 'nitro/h3'
import { getRequestHost, getRequestProtocol } from 'nitro/h3'

import { normalizeDomain } from '#shared/utils/domain'

import { getRuntimeConfig } from '../config/runtime'

export function requestProtocol(event: H3Event): string {
  const trusted = getRuntimeConfig(event).trustProxy === true
  return getRequestProtocol(event, { xForwardedProto: trusted })
}

export function requestHost(event: H3Event): string {
  const trusted = getRuntimeConfig(event).trustProxy === true
  return getRequestHost(event, { xForwardedHost: trusted })
}

export function requestOrigin(event: H3Event): string {
  return `${requestProtocol(event)}://${requestHost(event)}`
}

export function requestDomain(event: H3Event): string {
  const rawHost = requestHost(event)
  return normalizeDomain(`${requestProtocol(event)}://${rawHost}`) ?? rawHost.toLowerCase()
}
