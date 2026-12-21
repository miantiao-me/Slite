import { mockEvent } from 'nitro/h3'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { requestClientIp } from '../../server/utils/client-ip'

function createRequestEvent(remoteAddress: string, headers: Record<string, string> = {}) {
  const event = mockEvent('http://localhost/', { headers })
  Object.assign(event.req, { ip: remoteAddress })
  return event
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('request client ip proxy trust', () => {
  it('ignores forwarded addresses when proxy trust is disabled', () => {
    vi.stubEnv('SLITE_TRUST_PROXY', 'false')
    vi.stubEnv('SLITE_CLIENT_IP_HEADER', '')
    const event = createRequestEvent('203.0.113.7', { 'x-forwarded-for': '198.51.100.9' })

    expect(requestClientIp(event)).toBe('203.0.113.7')
  })

  it('uses the first forwarded address when proxy trust is enabled', () => {
    vi.stubEnv('SLITE_TRUST_PROXY', 'true')
    vi.stubEnv('SLITE_CLIENT_IP_HEADER', '')
    const event = createRequestEvent('127.0.0.1', { 'x-forwarded-for': '198.51.100.9, 10.0.0.1' })

    expect(requestClientIp(event)).toBe('198.51.100.9')
  })

  it('falls back to the socket address when no forwarded address is present', () => {
    vi.stubEnv('SLITE_TRUST_PROXY', 'true')
    vi.stubEnv('SLITE_CLIENT_IP_HEADER', '')
    const event = createRequestEvent('203.0.113.7')

    expect(requestClientIp(event)).toBe('203.0.113.7')
  })
})

describe('request client ip custom header', () => {
  it('prefers the configured header over x-forwarded-for', () => {
    vi.stubEnv('SLITE_TRUST_PROXY', 'false')
    vi.stubEnv('SLITE_CLIENT_IP_HEADER', 'cf-connecting-ip')
    const event = createRequestEvent('127.0.0.1', {
      'cf-connecting-ip': '198.51.100.9',
      'x-forwarded-for': '203.0.113.7',
    })

    expect(requestClientIp(event)).toBe('198.51.100.9')
  })

  it('uses the first entry when the configured header carries a list', () => {
    vi.stubEnv('SLITE_TRUST_PROXY', 'false')
    vi.stubEnv('SLITE_CLIENT_IP_HEADER', 'x-real-ip')
    const event = createRequestEvent('127.0.0.1', { 'x-real-ip': ' 198.51.100.9, 10.0.0.1 ' })

    expect(requestClientIp(event)).toBe('198.51.100.9')
  })

  it('falls back to x-forwarded-for when the configured header is absent', () => {
    vi.stubEnv('SLITE_TRUST_PROXY', 'true')
    vi.stubEnv('SLITE_CLIENT_IP_HEADER', 'cf-connecting-ip')
    const event = createRequestEvent('127.0.0.1', { 'x-forwarded-for': '198.51.100.9' })

    expect(requestClientIp(event)).toBe('198.51.100.9')
  })

  it('keeps the socket address when neither header is trusted', () => {
    vi.stubEnv('SLITE_TRUST_PROXY', 'false')
    vi.stubEnv('SLITE_CLIENT_IP_HEADER', '')
    const event = createRequestEvent('203.0.113.7', { 'x-forwarded-for': '198.51.100.9' })

    expect(requestClientIp(event)).toBe('203.0.113.7')
  })
})
