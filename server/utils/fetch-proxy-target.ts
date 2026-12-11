import { Agent } from 'undici'
import { fetchRedirects } from './fetch-redirects'
import { createPinnedLookup, raceWithAbort, resolvePublicAddresses } from './outbound-url'

export function fetchProxyTarget(url: string, init: RequestInit): Promise<Response> {
  return fetchRedirects(url, init, async (target, options) => {
    const addresses = await raceWithAbort(resolvePublicAddresses(target.hostname), options.signal!)
    const dispatcher = new Agent({ connect: { lookup: createPinnedLookup(addresses) } })
    try {
      const pinned = { ...options, dispatcher }
      return await fetch(target, pinned)
    }
    finally {
      // Graceful close waits for the streaming response to finish.
      void dispatcher.close().catch(() => dispatcher.destroy())
    }
  })
}
