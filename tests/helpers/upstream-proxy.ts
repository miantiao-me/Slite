import type { AddressInfo } from 'node:net'
import type { ReadableStream as NodeReadableStream } from 'node:stream/web'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { Readable } from 'node:stream'

export type UpstreamHandler = (request: Request) => Response | Promise<Response>

export interface UpstreamCall {
  host: string
  method: string
  request: Request
}

/** Loopback upstream for the pinned transport in the spawned test server. */
export class UpstreamProxy {
  readonly handlers = new Map<string, UpstreamHandler>()
  readonly calls: UpstreamCall[] = []
  private upstream = createServer((req, res) => void this.serve(req, res))

  async start(): Promise<void> {
    this.upstream.listen(0, '127.0.0.1')
    await once(this.upstream, 'listening')
  }

  async stop(): Promise<void> {
    this.upstream.close()
    this.upstream.closeAllConnections()
    this.handlers.clear()
    this.calls.length = 0
  }

  childEnv(): Record<string, string> {
    return {
      NODE_OPTIONS: '--import=./tests/helpers/upstream-network.mjs',
      TEST_UPSTREAM_PORT: String((this.upstream.address() as AddressInfo).port),
    }
  }

  callsFor(host: string): UpstreamCall[] {
    return this.calls.filter(call => call.host === host)
  }

  private async serve(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse): Promise<void> {
    const host = (req.headers.host ?? '').toLowerCase()
    const handler = this.handlers.get(host)
    const method = req.method ?? 'GET'
    const headers = new Headers()
    for (const [name, value] of Object.entries(req.headers)) {
      if (value !== undefined)
        headers.set(name, Array.isArray(value) ? value.join(', ') : value)
    }
    const hasBody = method !== 'GET' && method !== 'HEAD'
    const init: RequestInit & { duplex?: 'half' } = { method, headers }
    if (hasBody) {
      init.body = Readable.toWeb(req) as ReadableStream
      init.duplex = 'half'
    }
    const request = new Request(`http://${host}${req.url ?? '/'}`, init)
    this.calls.push({ host, method, request })

    if (!handler) {
      res.writeHead(502).end('No upstream handler registered')
      return
    }

    try {
      const response = await handler(request)
      res.writeHead(response.status, Object.fromEntries(response.headers.entries()))
      if (response.body)
        Readable.fromWeb(response.body as unknown as NodeReadableStream).pipe(res)
      else
        res.end()
    }
    catch (error) {
      res.writeHead(500).end(String(error))
    }
  }
}
