import type { H3Event } from 'nitro/h3'
import { getHeader, getRequestIP } from 'nitro/h3'

import { getRuntimeConfig } from '../config/runtime'

// Forwarded addresses are only trusted on explicit opt-in: SLITE_CLIENT_IP_HEADER
// names a proxy-set header and takes priority, while SLITE_TRUST_PROXY enables
// the standard X-Forwarded-For header as the fallback.
export function requestClientIp(event: H3Event): string | undefined {
  const { trustProxy, clientIpHeader } = getRuntimeConfig(event)
  if (clientIpHeader) {
    const value = getHeader(event, clientIpHeader)?.split(',')[0]?.trim()
    if (value) return value
  }
  return getRequestIP(event, { xForwardedFor: trustProxy === true })
}
