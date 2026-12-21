import { mockEvent } from 'nitro/h3'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { requestDomain, requestOrigin } from '../../server/utils/origin'

afterEach(() => vi.unstubAllEnvs())

describe('request origin proxy trust', () => {
  it.each([
    [false, 'http://local.example:5483', 'local.example:5483'],
    [true, 'https://forwarded.example', 'forwarded.example'],
  ])(
    'uses forwarded protocol and host only when trustProxy is %s',
    (trustProxy, expectedOrigin, expectedDomain) => {
      vi.stubEnv('SLITE_TRUST_PROXY', String(trustProxy))
      const event = mockEvent('http://local.example:5483/example', {
        headers: {
          host: 'local.example:5483',
          'x-forwarded-host': 'forwarded.example',
          'x-forwarded-proto': 'https',
        },
      })
      expect(requestOrigin(event)).toBe(expectedOrigin)
      expect(requestDomain(event)).toBe(expectedDomain)
    },
  )

  it('normalizes uppercase hosts and default ports in requestDomain', () => {
    vi.stubEnv('SLITE_TRUST_PROXY', 'true')
    const event = mockEvent('http://local.example:5483/example', {
      headers: {
        host: 'local.example:5483',
        'x-forwarded-host': 'Forwarded.Example:443',
        'x-forwarded-proto': 'https',
      },
    })
    expect(requestDomain(event)).toBe('forwarded.example')
  })
})
