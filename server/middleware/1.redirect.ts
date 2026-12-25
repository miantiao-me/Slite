import { defineMiddleware } from 'nitro'
import { createError, getHeader, getQuery, readBody, sendRedirect, setHeader } from 'nitro/h3'
import { parsePath, withQuery } from 'ufo'

import { APP_CONFIG } from '#shared/config/app'
import type { Link } from '#shared/schemas/link'

import { getRuntimeConfig } from '../config/runtime'
import { AnalyticsUnavailableError } from '../database/analytics'
import {
  type AccessLogResult,
  collectAccessLog,
  writeAccessLog,
} from '../services/analytics/access-log'
import { lookupGeo } from '../services/geo'
import { proxyLinkRequest } from '../services/link-proxy'
import { getLink } from '../services/link-store'
import { requestClientIp } from '../utils/client-ip'
import { selectGeoRedirectUrl } from '../utils/geo-redirect'
import { verifyLinkPassword } from '../utils/link-password'
import { requestDomain, requestOrigin } from '../utils/origin'
import { type RedirectLocale, resolveRedirectLocale } from '../utils/redirect-i18n'
import {
  generateCloakingHtml,
  generateNoOgHtml,
  generateOgHtml,
  generatePasswordHtml,
  generateUnsafeWarningHtml,
} from '../utils/template'
import { queueLinkClickedWebhook } from '../utils/webhook'

const SOCIAL_BOTS = [
  'applebot',
  'bluesky',
  'discordbot',
  'embedly',
  'facebot',
  'facebookexternalhit',
  'kakaotalk-scrap',
  'line-poker',
  'linkedinbot',
  'linkexpanding',
  'mastodon',
  'meta-externalagent',
  'pinterestbot',
  'redditbot',
  'skypeuripreview',
  'slackbot',
  'slackbot-linkexpanding',
  'snapchat',
  'telegrambot',
  'tiktok',
  'twitterbot',
  'viber',
  'vkshare',
  'whatsapp',
]

const APPLE_DEVICE_UA_MARKERS = ['iphone', 'ipad', 'ipod', 'crios']

function isSocialBot(userAgent: string): boolean {
  const ua = userAgent.toLowerCase()
  return SOCIAL_BOTS.some((bot) => ua.includes(bot))
}

function getDeviceRedirectUrl(userAgent: string, link: Link): string | null {
  if (!link.apple && !link.google) return null

  const ua = userAgent.toLowerCase()

  if (link.google && ua.includes('android')) {
    return link.google
  }

  if (link.apple && APPLE_DEVICE_UA_MARKERS.some((marker) => ua.includes(marker))) {
    return link.apple
  }

  return null
}

function hasOgConfig(link: Link): boolean {
  return !!(link.title || link.image)
}

function isHttpUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

export default defineMiddleware(async (event) => {
  const pathname = event.url.pathname
  const { pathname: slug } = parsePath(pathname.replace(/^\/|\/$/g, ''))
  const { slugRegex, reserveSlug } = APP_CONFIG
  const runtimeConfig = getRuntimeConfig(event)
  const {
    caseSensitive,
    redirectWithQuery,
    redirectStatusCode,
    redirectNoStore,
    disableOg,
    notFoundRedirect,
  } = runtimeConfig
  const { linkProxyEnabled } = runtimeConfig.public
  // runtimeConfig.homeURL reads the deprecated NUXT_HOME_URL at runtime.
  const homeURL = runtimeConfig.public.homeURL || runtimeConfig.homeURL

  if (pathname === '/' && homeURL) return sendRedirect(event, homeURL, 302)

  // Bypass redirect check for notFoundRedirect path to prevent infinite loop
  if (notFoundRedirect && pathname === notFoundRedirect) {
    return
  }

  if (slug && !(reserveSlug as readonly string[]).includes(slug) && slugRegex.test(slug)) {
    let link: Link | null = null

    const lowerCaseSlug = slug.toLowerCase()
    link = await getLink(event, caseSensitive ? slug : lowerCaseSlug)

    if (!caseSensitive && !link && lowerCaseSlug !== slug) {
      console.log('original slug fallback:', `slug:${slug} lowerCaseSlug:${lowerCaseSlug}`)
      link = await getLink(event, slug)
    }

    if (link?.domain) {
      const currentDomain = requestDomain(event)
      if (link.domain.toLowerCase() !== currentDomain) link = null
    }

    if (link) {
      let locale: RedirectLocale | undefined
      const getLocale = () => {
        locale ??= resolveRedirectLocale(event)
        return locale
      }
      const sendNoStoreHtml = (html: string) => {
        setHeader(event, 'Content-Type', 'text/html; charset=utf-8')
        setHeader(event, 'Cache-Control', 'no-store')
        return html
      }
      const userAgent = getHeader(event, 'user-agent') || ''
      const query = getQuery(event)
      const shouldRedirectWithQuery = link.redirectWithQuery ?? redirectWithQuery
      const shouldDisableOg = link.disableOg ?? disableOg
      const buildTarget = (url: string) =>
        shouldRedirectWithQuery ? withQuery(url, query as Record<string, string>) : url

      // Pick the raw destination first (device > geo > default), then build one
      // target so redirectWithQuery applies no matter which destination wins.
      const geoRedirectUrl = selectGeoRedirectUrl(link, lookupGeo(requestClientIp(event)))
      const deviceRedirectUrl = getDeviceRedirectUrl(userAgent, link)
      const targetUrl = buildTarget(deviceRedirectUrl ?? geoRedirectUrl ?? link.url)

      // Reverse proxying is opt-in per link AND requires the instance flag
      // (SLITE_LINK_PROXY_ENABLED). With the flag off, stored proxy links
      // keep their data and degrade to plain redirects.
      const isProxyLink = !!link.proxy && linkProxyEnabled

      // Header credentials come first so authenticated clients can stream
      // JSON/binary bodies straight through: x-link-password authenticates and
      // x-link-confirm: true carries the unsafe confirmation. Other POSTs are
      // read as gate form submissions — on a proxied link a confirmed form is
      // replayed upstream as a bodyless GET so the password never leaks.
      const headerPassword = getHeader(event, 'x-link-password')
      const headerConfirmed = getHeader(event, 'x-link-confirm') === 'true'
      let formConfirmed = false

      // Password protection check
      if (link.password) {
        if (headerPassword) {
          if (!(await verifyLinkPassword(headerPassword, link.password))) {
            throw createError({ status: 403, statusText: 'Incorrect password' })
          }
          if (link.unsafe && !headerConfirmed) {
            throw createError({
              status: 403,
              statusText: 'Unsafe link: confirmation required (set x-link-confirm: true header)',
            })
          }
        } else if (event.req.method === 'POST') {
          const body = await readBody<{ password?: unknown; confirm?: unknown }>(event)
          const submittedPassword = typeof body?.password === 'string' ? body.password : ''

          if (!(await verifyLinkPassword(submittedPassword, link.password))) {
            return sendNoStoreHtml(
              generatePasswordHtml(slug, {
                hasError: true,
                locale: getLocale(),
                favicon: link.favicon,
              }),
            )
          }

          // Password correct - show unsafe warning if needed
          if (link.unsafe && body?.confirm !== 'true') {
            return sendNoStoreHtml(
              generateUnsafeWarningHtml(slug, targetUrl, {
                password: submittedPassword || undefined,
                locale: getLocale(),
                favicon: link.favicon,
              }),
            )
          }

          formConfirmed = true
        } else {
          return sendNoStoreHtml(
            generatePasswordHtml(slug, { locale: getLocale(), favicon: link.favicon }),
          )
        }
      }

      // Unsafe link warning (for links without password)
      if (!link.password && link.unsafe && !headerConfirmed) {
        if (event.req.method === 'POST') {
          const body = await readBody<{ confirm?: unknown }>(event)
          if (body?.confirm === 'true') {
            formConfirmed = true
          } else {
            return sendNoStoreHtml(
              generateUnsafeWarningHtml(slug, targetUrl, {
                locale: getLocale(),
                favicon: link.favicon,
              }),
            )
          }
        } else {
          return sendNoStoreHtml(
            generateUnsafeWarningHtml(slug, targetUrl, {
              locale: getLocale(),
              favicon: link.favicon,
            }),
          )
        }
      }

      event.context.link = link
      let accessLogResult: AccessLogResult | undefined
      try {
        accessLogResult = collectAccessLog(event)
      } catch {
        console.error({ event: 'access_log.collection.failed' })
      }

      if (accessLogResult) {
        try {
          await writeAccessLog(event, accessLogResult.logs)
        } catch (error) {
          // Degraded analytics is expected; skip silently instead of logging
          // one failure per redirect.
          if (!(error instanceof AnalyticsUnavailableError))
            console.error({ event: 'access_log.write.failed' })
        }

        try {
          queueLinkClickedWebhook(event, accessLogResult.click, link)
        } catch {
          console.error({ event: 'webhook.scheduling.failed' })
        }
      }

      if (isSocialBot(userAgent) && shouldDisableOg) {
        setHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
        return sendNoStoreHtml(generateNoOgHtml())
      }

      if (deviceRedirectUrl) {
        if (redirectNoStore) setHeader(event, 'Cache-Control', 'no-store')
        return sendRedirect(event, targetUrl, +redirectStatusCode)
      }

      // Link previews use the configured OG metadata even for proxied links.
      if (isSocialBot(userAgent) && hasOgConfig(link)) {
        const baseUrl = requestOrigin(event)
        const html = generateOgHtml(link, targetUrl, baseUrl)
        setHeader(event, 'Content-Type', 'text/html; charset=utf-8')
        return html
      }

      if (isProxyLink) {
        return await proxyLinkRequest(event, targetUrl, {
          method: formConfirmed ? 'GET' : event.req.method,
          privateCache: !!(link.password || link.unsafe),
        })
      }

      if (link.cloaking && isHttpUrl(targetUrl)) {
        const baseUrl = requestOrigin(event)
        const html = generateCloakingHtml(link, targetUrl, baseUrl, { disableOg: shouldDisableOg })
        setHeader(event, 'Content-Type', 'text/html; charset=utf-8')
        setHeader(event, 'Cache-Control', 'no-store, private')
        return html
      }

      if (redirectNoStore) setHeader(event, 'Cache-Control', 'no-store')
      return sendRedirect(event, targetUrl, +redirectStatusCode)
    } else {
      if (notFoundRedirect) {
        return sendRedirect(event, notFoundRedirect, 302)
      }

      throw createError({ status: 404, statusText: 'Link not found' })
    }
  }

  // A single-segment path that fails slugRegex (for example `/!` or `/%C3%A4`) can never be
  // a short link, so it is an unknown short code too. Paths with more segments, a file
  // extension or a leading underscore are left to the app, its assets and public files.
  if (
    notFoundRedirect &&
    slug &&
    !slug.includes('/') &&
    !slug.startsWith('_') &&
    !/\.\w+$/.test(slug) &&
    !(reserveSlug as readonly string[]).includes(slug) &&
    !slugRegex.test(slug)
  ) {
    return sendRedirect(event, notFoundRedirect, 302)
  }
})
