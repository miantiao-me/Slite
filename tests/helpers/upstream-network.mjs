import dns from 'node:dns/promises'
import { syncBuiltinESMExports } from 'node:module'
import net from 'node:net'
import process from 'node:process'

const lookup = dns.lookup.bind(dns)
const connect = net.connect.bind(net)
const publicAddress = '93.184.216.34'

dns.lookup = (host, options) =>
  host.endsWith('.test')
    ? Promise.resolve([{ address: publicAddress, family: 4 }])
    : lookup(host, options)

// Route only connections that present the address pinned by the application.
net.connect = (options, ...args) => {
  if (!options?.host?.endsWith('.test')) return connect(options, ...args)
  let address
  options.lookup(options.host, { family: 4 }, (error, value) => {
    if (error) throw error
    address = value
  })
  if (address !== publicAddress) throw new Error('Expected the validated fixture address')
  return connect(
    { ...options, host: '127.0.0.1', port: Number(process.env.TEST_UPSTREAM_PORT) },
    ...args,
  )
}
syncBuiltinESMExports()
