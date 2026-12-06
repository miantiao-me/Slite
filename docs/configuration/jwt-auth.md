---
title: JWT Gateway Authentication
description: Enable multi-user login and per-user link isolation behind any standard JWT or OIDC identity-aware proxy.
---

# JWT Gateway Authentication

JWT authentication is **optional**. Enable `NUXT_AUTH_MODE=jwt` when you want team members to sign in through an identity-aware proxy (Cloudflare Access, Authentik, Pomerium, OAuth2-Proxy, Traefik/Envoy OIDC, and similar gateways) with automatic per-user link and analytics isolation.

Short links remain public either way. Authentication only controls who can open `/dashboard` and call `/api/**`.

## How it works

| Path                     | `NUXT_AUTH_MODE=token` (default)          | `NUXT_AUTH_MODE=jwt`                                          |
| ------------------------ | ----------------------------------------- | ------------------------------------------------------------- |
| Short links (`/abc`)     | Public                                    | Public                                                        |
| Dashboard (`/dashboard`) | Anyone with `NUXT_SITE_TOKEN`             | Verified gateway JWT (or `NUXT_SITE_TOKEN` when configured)   |
| API (`/api/**`)          | `Authorization: Bearer <NUXT_SITE_TOKEN>` | Verified gateway JWT (header/cookie) **or** `NUXT_SITE_TOKEN` |
| API docs (`/_docs`)      | Public unless protected at the proxy      | Public unless protected at the proxy                          |

Slite never trusts unverified identity headers or cookies. Every JWT is cryptographically verified against your gateway's `NUXT_AUTH_JWT_JWKS_URL` (asymmetric signature, `iss`, `aud`, and `exp`).

## Environment variables

| Variable                      | Default                   | Purpose                                                                                                                                      |
| ----------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `NUXT_AUTH_MODE`              | `token`                   | `token` (single-admin site token) or `jwt` (gateway JWT + multi-user isolation).                                                             |
| `NUXT_AUTH_JWT_HEADER`        | `Cf-Access-Jwt-Assertion` | Request header carrying the JWT. Leading `Bearer ` is stripped automatically, so `Authorization` works out of the box.                       |
| `NUXT_AUTH_JWT_COOKIE`        | Empty                     | Optional cookie name carrying the JWT (for example `CF_Authorization` when Cloudflare Access protects `/dashboard` only).                    |
| `NUXT_AUTH_JWT_ISSUER`        | Empty                     | Expected `iss` claim (exact match after trimming, preserving any trailing `/`). Required in `jwt` mode.                                      |
| `NUXT_AUTH_JWT_AUDIENCE`      | Empty                     | Expected `aud` claim (comma-separated when accepting multiple audiences). Required in `jwt` mode.                                            |
| `NUXT_AUTH_JWT_JWKS_URL`      | Empty                     | HTTP(S) JWKS endpoint URL used to verify asymmetric signatures. Required in `jwt` mode.                                                      |
| `NUXT_AUTH_JWT_ALGORITHMS`    | `RS256`                   | Comma-separated asymmetric algorithms (`RS256/384/512`, `PS256/384/512`, `ES256/384/512`, `EdDSA`).                                          |
| `NUXT_AUTH_JWT_USER_CLAIM`    | `sub`                     | Top-level JWT claim mapped to `userID`.                                                                                                      |
| `NUXT_AUTH_JWT_EMAIL_CLAIM`   | `email`                   | Top-level JWT claim mapped to `userEmail` (used for ownership and avatars).                                                                  |
| `NUXT_AUTH_JWT_SERVICE_CLAIM` | Empty                     | Optional claim identifying non-human service tokens without an email (e.g. `common_name` on Cloudflare Access), granted `root` admin access. |
| `NUXT_AUTH_JWT_LOGOUT_URL`    | Empty                     | Optional root-relative path or HTTP(S) URL visited when a gateway user clicks Log out.                                                       |
| `NUXT_ADMIN_EMAILS`           | Empty                     | Comma-separated emails treated as administrators (case-insensitive).                                                                         |

## Gateway recipes

### Cloudflare Access (Zero Trust)

Protect `/dashboard` (and its subpaths) in your self-hosted Access application, leave **Cookie Path** unrestricted so `CF_Authorization` reaches `/api/**`, and set:

```ini
NUXT_TRUST_PROXY=true
NUXT_AUTH_MODE=jwt
NUXT_AUTH_JWT_HEADER=Cf-Access-Jwt-Assertion
NUXT_AUTH_JWT_COOKIE=CF_Authorization
NUXT_AUTH_JWT_ISSUER=https://your-team.cloudflareaccess.com
NUXT_AUTH_JWT_AUDIENCE=your-application-aud-tag
NUXT_AUTH_JWT_JWKS_URL=https://your-team.cloudflareaccess.com/cdn-cgi/access/certs
NUXT_AUTH_JWT_ALGORITHMS=RS256
NUXT_AUTH_JWT_SERVICE_CLAIM=common_name
NUXT_AUTH_JWT_LOGOUT_URL=/cdn-cgi/access/logout
NUXT_ADMIN_EMAILS=admin@example.com
```

### Authentik (Proxy Provider / Outpost)

Authentik's Proxy Provider injects a signed JWT in `X-authentik-jwt`. Keep the trailing slash on `NUXT_AUTH_JWT_ISSUER`:

```ini
NUXT_TRUST_PROXY=true
NUXT_AUTH_MODE=jwt
NUXT_AUTH_JWT_HEADER=X-authentik-jwt
NUXT_AUTH_JWT_ISSUER=https://auth.example.com/application/o/slite/
NUXT_AUTH_JWT_AUDIENCE=your-authentik-client-id
NUXT_AUTH_JWT_JWKS_URL=https://auth.example.com/application/o/slite/jwks/
NUXT_AUTH_JWT_ALGORITHMS=RS256
NUXT_AUTH_JWT_LOGOUT_URL=/outpost.goauthentik.io/sign_out
NUXT_ADMIN_EMAILS=admin@example.com
```

### Pomerium

Enable `pass_identity_headers: true` on your Pomerium route (Pomerium signs assertions with `ES256` by default):

```ini
NUXT_TRUST_PROXY=true
NUXT_AUTH_MODE=jwt
NUXT_AUTH_JWT_HEADER=X-Pomerium-Jwt-Assertion
NUXT_AUTH_JWT_ISSUER=https://authenticate.example.com
NUXT_AUTH_JWT_AUDIENCE=slite.example.com
NUXT_AUTH_JWT_JWKS_URL=https://authenticate.example.com/.well-known/pomerium/jwks.json
NUXT_AUTH_JWT_ALGORITHMS=ES256
NUXT_AUTH_JWT_LOGOUT_URL=/.pomerium/sign_out
NUXT_ADMIN_EMAILS=admin@example.com
```

### OAuth2-Proxy / Traefik / Envoy / APISIX OIDC

Configure OAuth2-Proxy (`--set-authorization-header=true` or `--pass-access-token=true`) or your OIDC gateway plugin to forward the signed ID/Access token in a header such as `X-Forwarded-Access-Token` or `Authorization`:

```ini
NUXT_TRUST_PROXY=true
NUXT_AUTH_MODE=jwt
NUXT_AUTH_JWT_HEADER=X-Forwarded-Access-Token
NUXT_AUTH_JWT_ISSUER=https://idp.example.com
NUXT_AUTH_JWT_AUDIENCE=your-oidc-client-id
NUXT_AUTH_JWT_JWKS_URL=https://idp.example.com/.well-known/jwks.json
NUXT_AUTH_JWT_ALGORITHMS=RS256
NUXT_AUTH_JWT_LOGOUT_URL=/oauth2/sign_out
NUXT_ADMIN_EMAILS=admin@example.com
```

::: tip Authelia note
Authelia's lightweight `forward-auth` endpoint emits plain-text `Remote-User` / `Remote-Email` headers rather than a signed JWT. To use cryptographic JWT verification with Authelia, enable Authelia's **OpenID Connect 1.0 Provider** (`https://auth.example.com/jwks.json`) behind OAuth2-Proxy or an OIDC proxy plugin.
:::

## Multi-user isolation and admins

When `NUXT_AUTH_MODE=jwt` is active, Slite scopes data per authenticated email:

- **Regular users:** create, view, edit, delete, import, export, and inspect analytics only for their own links. Foreign or unassigned links return `404`, and colliding slugs return `409`.
- **Administrators (`NUXT_ADMIN_EMAILS`, `NUXT_SITE_TOKEN`, and `NUXT_AUTH_JWT_SERVICE_CLAIM`):** see all links (including legacy unassigned links), filter by owner, reassign or unassign ownership, and trigger site-wide backups.
- **Pure JWT vs hybrid automation:** leave `NUXT_SITE_TOKEN` empty to disable static bearer tokens completely, or set a strong `NUXT_SITE_TOKEN` so scripts, browser extensions, and MCP clients can still authenticate directly.

## Security checklist

- **Enable `NUXT_TRUST_PROXY=true` behind TLS proxies:** Slite compares the browser `Origin` header against the reconstructed request origin on state-changing requests. Behind an HTTPS reverse proxy, `NUXT_TRUST_PROXY=true` ensures `X-Forwarded-Proto: https` is honored so legitimate writes are not rejected with `403`.
- **Protect public routes selectively:** Keep short-link paths public in your proxy rules so visitors can open short links without signing in.
- **Pick sensible token lifetimes:** Slite verifies JWTs locally against cached JWKS keys; a revoked upstream session remains valid until its token `exp` elapses.
