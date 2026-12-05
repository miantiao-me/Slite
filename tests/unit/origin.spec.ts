import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { createEvent } from 'h3'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { requestDomain, requestOrigin } from '../../server/utils/origin'

afterEach(() => vi.unstubAllGlobals())

describe('request origin proxy trust', () => {
  it.each([
    [false, 'http://local.example:5483', 'local.example:5483'],
    [true, 'https://forwarded.example', 'forwarded.example'],
  ])('uses forwarded protocol and host only when trustProxy is %s', (trustProxy, expectedOrigin, expectedDomain) => {
    vi.stubGlobal('useRuntimeConfig', () => ({ trustProxy }))
    const request = new IncomingMessage(new Socket())
    request.url = '/example'
    request.headers = {
      'host': 'local.example:5483',
      'x-forwarded-host': 'forwarded.example',
      'x-forwarded-proto': 'https',
    }
    const event = createEvent(request, new ServerResponse(request))
    expect(requestOrigin(event)).toBe(expectedOrigin)
    expect(requestDomain(event)).toBe(expectedDomain)
  })

  it('normalizes uppercase hosts and default ports in requestDomain', () => {
    vi.stubGlobal('useRuntimeConfig', () => ({ trustProxy: true }))
    const request = new IncomingMessage(new Socket())
    request.url = '/example'
    request.headers = {
      'host': 'local.example:5483',
      'x-forwarded-host': 'Forwarded.Example:443',
      'x-forwarded-proto': 'https',
    }
    const event = createEvent(request, new ServerResponse(request))
    expect(requestDomain(event)).toBe('forwarded.example')
  })
})
