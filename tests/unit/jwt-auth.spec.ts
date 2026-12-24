import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { beforeAll, describe, expect, it } from 'vite-plus/test'

import {
  isJwtRequestSafe,
  mapJwtIdentity,
  resolveJwtAuthConfig,
  verifyJwtAuthToken,
} from '../../server/utils/jwt-auth'

const issuer = 'https://auth.example.com/application/o/slite/'
const audience = ['slite-app']
const jwksUrl = 'https://auth.example.com/application/o/slite/jwks/'
const rsaKeyId = 'slite-rsa-key'
const ecKeyId = 'slite-ec-key'

let rsaPrivateKey: CryptoKey
let ecPrivateKey: CryptoKey
let localJwks: ReturnType<typeof createLocalJWKSet>

beforeAll(async () => {
  const rsaPair = await generateKeyPair('RS256', { extractable: true })
  const ecPair = await generateKeyPair('ES256', { extractable: true })
  rsaPrivateKey = rsaPair.privateKey
  ecPrivateKey = ecPair.privateKey

  const rsaPublicJwk = await exportJWK(rsaPair.publicKey)
  const ecPublicJwk = await exportJWK(ecPair.publicKey)
  localJwks = createLocalJWKSet({
    keys: [
      { ...rsaPublicJwk, alg: 'RS256', kid: rsaKeyId, use: 'sig' },
      { ...ecPublicJwk, alg: 'ES256', kid: ecKeyId, use: 'sig' },
    ],
  })
})

interface TokenOptions {
  alg?: 'RS256' | 'ES256'
  aud?: string | string[]
  exp?: number
  iss?: string
  key?: CryptoKey
  kid?: string
  omitAudience?: boolean
  omitExp?: boolean
  omitIssuer?: boolean
  payload?: Record<string, unknown>
}

async function createToken(options: TokenOptions = {}) {
  const now = Math.floor(Date.now() / 1000)
  const alg = options.alg ?? 'RS256'
  let token = new SignJWT({
    sub: 'user-123',
    email: 'alice@example.com',
    ...options.payload,
  })
    .setProtectedHeader({ alg, kid: options.kid ?? (alg === 'ES256' ? ecKeyId : rsaKeyId) })
    .setIssuedAt(now)
    .setNotBefore(now)

  if (!options.omitIssuer) token = token.setIssuer(options.iss ?? issuer)

  if (!options.omitAudience) token = token.setAudience(options.aud ?? audience[0]!)

  if (!options.omitExp) token = token.setExpirationTime(options.exp ?? now + 300)

  return await token.sign(options.key ?? (alg === 'ES256' ? ecPrivateKey : rsaPrivateKey))
}

const baseVerifyConfig = {
  issuer,
  audience,
  jwksUrl,
  algorithms: ['RS256'] as ('RS256' | 'ES256')[],
  userClaim: 'sub',
  emailClaim: 'email',
  serviceClaim: '',
}

describe('jWT auth configuration parsing', () => {
  it('returns null in token mode and preserves exact issuer strings in jwt mode', () => {
    expect(resolveJwtAuthConfig({})).toBeNull()
    expect(resolveJwtAuthConfig({ authMode: 'token' })).toBeNull()

    expect(
      resolveJwtAuthConfig({
        authMode: 'jwt',
        authJwtHeader: 'X-authentik-jwt',
        authJwtCookie: 'CF_Authorization',
        authJwtIssuer: issuer,
        authJwtAudience: 'slite-app, slite-cli ',
        authJwtJwksUrl: jwksUrl,
        authJwtAlgorithms: 'RS256, ES256',
        authJwtUserClaim: 'sub',
        authJwtEmailClaim: 'email',
        authJwtNameClaim: ' preferred_username ',
        authJwtServiceClaim: 'common_name',
        authJwtLogoutUrl: '/outpost.goauthentik.io/sign_out',
      }),
    ).toEqual({
      header: 'X-authentik-jwt',
      cookie: 'CF_Authorization',
      issuer,
      audience: ['slite-app', 'slite-cli'],
      jwksUrl,
      algorithms: ['RS256', 'ES256'],
      userClaim: 'sub',
      emailClaim: 'email',
      nameClaim: 'preferred_username',
      serviceClaim: 'common_name',
      logoutUrl: '/outpost.goauthentik.io/sign_out',
    })
  })

  it.each([
    ['unknown auth mode', { authMode: 'oidc' }, 'NUXT_AUTH_MODE must be "token" or "jwt"'],
    [
      'missing header and cookie',
      { authMode: 'jwt', authJwtHeader: '', authJwtCookie: '' },
      'NUXT_AUTH_JWT_HEADER or NUXT_AUTH_JWT_COOKIE is required',
    ],
    [
      'invalid header name',
      { authMode: 'jwt', authJwtHeader: 'Bad Header' },
      'NUXT_AUTH_JWT_HEADER is not a valid HTTP header name',
    ],
    [
      'missing issuer',
      {
        authMode: 'jwt',
        authJwtHeader: 'Authorization',
        authJwtAudience: 'app',
        authJwtJwksUrl: jwksUrl,
      },
      'NUXT_AUTH_JWT_ISSUER is required',
    ],
    [
      'missing audience',
      {
        authMode: 'jwt',
        authJwtHeader: 'Authorization',
        authJwtIssuer: issuer,
        authJwtJwksUrl: jwksUrl,
      },
      'NUXT_AUTH_JWT_AUDIENCE is required',
    ],
    [
      'invalid jwks url',
      {
        authMode: 'jwt',
        authJwtHeader: 'Authorization',
        authJwtIssuer: issuer,
        authJwtAudience: 'app',
        authJwtJwksUrl: 'ftp://bad.example.com',
      },
      'NUXT_AUTH_JWT_JWKS_URL must be a valid http(s) URL',
    ],
    [
      'symmetric algorithm',
      {
        authMode: 'jwt',
        authJwtHeader: 'Authorization',
        authJwtIssuer: issuer,
        authJwtAudience: 'app',
        authJwtJwksUrl: jwksUrl,
        authJwtAlgorithms: 'HS256',
        authJwtUserClaim: 'sub',
        authJwtEmailClaim: 'email',
      },
      'Unsupported NUXT_AUTH_JWT_ALGORITHMS value "HS256"',
    ],
    [
      'protocol-relative logout url',
      {
        authMode: 'jwt',
        authJwtHeader: 'Authorization',
        authJwtIssuer: issuer,
        authJwtAudience: 'app',
        authJwtJwksUrl: jwksUrl,
        authJwtAlgorithms: 'RS256',
        authJwtUserClaim: 'sub',
        authJwtEmailClaim: 'email',
        authJwtLogoutUrl: '//evil.example.com',
      },
      'NUXT_AUTH_JWT_LOGOUT_URL must not be a protocol-relative URL',
    ],
    [
      'javascript logout url',
      {
        authMode: 'jwt',
        authJwtHeader: 'Authorization',
        authJwtIssuer: issuer,
        authJwtAudience: 'app',
        authJwtJwksUrl: jwksUrl,
        authJwtAlgorithms: 'RS256',
        authJwtUserClaim: 'sub',
        authJwtEmailClaim: 'email',
        authJwtLogoutUrl: 'javascript:alert(1)',
      },
      'NUXT_AUTH_JWT_LOGOUT_URL must be an http(s) URL or a root-relative path',
    ],
  ])('rejects invalid configuration: %s', (_label, config, expectedMessage) => {
    expect(() => resolveJwtAuthConfig(config)).toThrow(expectedMessage)
  })
})

describe('jWT token validation', () => {
  it('accepts RS256 and ES256 user tokens with custom claims', async () => {
    const rsToken = await createToken()
    await expect(verifyJwtAuthToken(rsToken, baseVerifyConfig, localJwks)).resolves.toEqual({
      kind: 'user',
      userID: 'user-123',
      userEmail: 'alice@example.com',
    })

    const esToken = await createToken({
      alg: 'ES256',
      payload: { sub: undefined, email: undefined, uid: 'pomerium-u1', upn: 'bob@example.com' },
    })
    await expect(
      verifyJwtAuthToken(
        esToken,
        {
          ...baseVerifyConfig,
          algorithms: ['ES256'],
          userClaim: 'uid',
          emailClaim: 'upn',
        },
        localJwks,
      ),
    ).resolves.toEqual({
      kind: 'user',
      userID: 'pomerium-u1',
      userEmail: 'bob@example.com',
    })
  })

  it('only uses a display name when configured and preserves its casing', async () => {
    const token = await createToken({ payload: { preferred_username: '  alexDev  ' } })
    const identity = { kind: 'user', userID: 'user-123', userEmail: 'alice@example.com' }
    await expect(verifyJwtAuthToken(token, baseVerifyConfig, localJwks)).resolves.toEqual(identity)
    await expect(
      verifyJwtAuthToken(
        token,
        { ...baseVerifyConfig, nameClaim: 'preferred_username' },
        localJwks,
      ),
    ).resolves.toEqual({ ...identity, displayName: 'alexDev' })
  })

  it.each([undefined, null, '  ', 42, ['name'], { other: 'name' }])(
    'ignores missing or invalid display names (%j) without rejecting the user',
    async (value) => {
      const token = await createToken({ payload: { custom: { nickname: value } } })
      await expect(
        verifyJwtAuthToken(token, { ...baseVerifyConfig, nameClaim: 'custom.nickname' }, localJwks),
      ).resolves.toEqual({ kind: 'user', userID: 'user-123', userEmail: 'alice@example.com' })
    },
  )

  it('never promotes an email-less token to admin unless serviceClaim is explicitly configured and matched', async () => {
    const userWithoutEmailScope = await createToken({
      payload: { sub: 'human-without-email', email: undefined },
    })
    await expect(
      verifyJwtAuthToken(userWithoutEmailScope, baseVerifyConfig, localJwks),
    ).resolves.toBeNull()
    await expect(
      verifyJwtAuthToken(
        userWithoutEmailScope,
        { ...baseVerifyConfig, serviceClaim: 'common_name' },
        localJwks,
      ),
    ).resolves.toBeNull()

    const serviceToken = await createToken({
      payload: { sub: '', email: undefined, common_name: 'cf-service-client-id' },
    })
    await expect(
      verifyJwtAuthToken(
        serviceToken,
        { ...baseVerifyConfig, serviceClaim: 'common_name' },
        localJwks,
      ),
    ).resolves.toEqual({
      kind: 'service',
    })

    const blankEmailServiceToken = await createToken({
      payload: { sub: '', email: '', common_name: 'cf-service-client-id' },
    })
    await expect(
      verifyJwtAuthToken(
        blankEmailServiceToken,
        { ...baseVerifyConfig, serviceClaim: 'common_name' },
        localJwks,
      ),
    ).resolves.toBeNull()
  })

  it.each([
    ['missing subject', { sub: undefined }],
    ['blank subject', { sub: '  ' }],
    ['non-string subject', { sub: 123 }],
    ['missing email', { email: undefined }],
    ['blank email', { email: '  ' }],
    ['non-string email', { email: 123 }],
  ])('rejects a user token with %s', async (_name, payload) => {
    const token = await createToken({ payload })
    await expect(verifyJwtAuthToken(token, baseVerifyConfig, localJwks)).resolves.toBeNull()
  })

  it('rejects mismatched issuer, audience, algorithm, expiration, or signature', async () => {
    await expect(
      verifyJwtAuthToken(
        await createToken({ iss: 'https://auth.example.com/application/o/slite' }),
        baseVerifyConfig,
        localJwks,
      ),
    ).resolves.toBeNull()
    await expect(
      verifyJwtAuthToken(await createToken({ aud: 'other-app' }), baseVerifyConfig, localJwks),
    ).resolves.toBeNull()
    await expect(
      verifyJwtAuthToken(await createToken({ alg: 'ES256' }), baseVerifyConfig, localJwks),
    ).resolves.toBeNull()
    await expect(
      verifyJwtAuthToken(
        await createToken({ exp: Math.floor(Date.now() / 1000) - 60 }),
        baseVerifyConfig,
        localJwks,
      ),
    ).resolves.toBeNull()
    await expect(
      verifyJwtAuthToken(await createToken({ omitExp: true }), baseVerifyConfig, localJwks),
    ).resolves.toBeNull()

    const otherKey = await generateKeyPair('RS256')
    await expect(
      verifyJwtAuthToken(
        await createToken({ key: otherKey.privateKey }),
        baseVerifyConfig,
        localJwks,
      ),
    ).resolves.toBeNull()
  })

  it('fails closed when JWKS retrieval throws', async () => {
    const token = await createToken()
    const brokenJwks = async () => {
      throw new Error('JWKS unreachable')
    }
    await expect(verifyJwtAuthToken(token, baseVerifyConfig, brokenJwks)).resolves.toBeNull()
  })
})

describe('jWT identity mapping and CSRF safety', () => {
  it('maps user and service identities accurately', () => {
    expect(
      mapJwtIdentity(
        { kind: 'user', userID: 'u1', userEmail: 'alice@example.com' },
        'slite.example.com',
      ),
    ).toEqual({
      authMethod: 'access-user',
      userID: 'u1',
      userEmail: 'alice@example.com',
    })
    expect(mapJwtIdentity({ kind: 'service' }, 'slite.example.com')).toEqual({
      authMethod: 'access-service',
      userID: 'root',
      userEmail: 'root@slite.example.com',
    })
  })

  it('enforces CSRF protection on cross-site and originless cookie writes while permitting header writes', () => {
    expect(
      isJwtRequestSafe({
        method: 'GET',
        source: 'cookie',
        requestOrigin: 'https://slite.example.com',
        secFetchSite: 'cross-site',
      }),
    ).toBe(false)

    expect(
      isJwtRequestSafe({
        method: 'POST',
        source: 'header',
        origin: 'https://attacker.example.com',
        requestOrigin: 'https://slite.example.com',
      }),
    ).toBe(false)

    expect(
      isJwtRequestSafe({
        method: 'POST',
        source: 'cookie',
        requestOrigin: 'https://slite.example.com',
      }),
    ).toBe(false)

    expect(
      isJwtRequestSafe({
        method: 'POST',
        source: 'header',
        requestOrigin: 'https://slite.example.com',
      }),
    ).toBe(true)

    expect(
      isJwtRequestSafe({
        method: 'POST',
        source: 'cookie',
        origin: 'https://slite.example.com',
        requestOrigin: 'https://slite.example.com',
        secFetchSite: 'same-origin',
      }),
    ).toBe(true)
  })
})
