import type { H3Event } from 'nitro/h3'

import type { Link } from '#shared/schemas/link'

import { getRuntimeConfig } from '../config/runtime'
import { getCachedLink, invalidateCachedLink, putCachedLink } from '../services/link-store/cache'
import { sqliteDeleteExpiredLinks } from '../services/link-store/cleanup'
import type { ExpectedLinkVersion } from '../services/link-store/sqlite'
import {
  sqliteCreateLink,
  sqliteCreateLinks,
  sqliteDeleteLink,
  sqliteGetActiveLink,
  sqliteSetLinkOwner,
  sqliteUpdateLink,
} from '../services/link-store/sqlite'
import { requestOrigin, requestProtocol } from './origin'

export {
  sqliteCountLinks as countLinks,
  sqliteGetAnyLink as getAnyAuthoritativeLink,
  sqliteGetLinkOwner as getLinkOwner,
  sqliteGetLinkWithMetadata as getLinkWithMetadata,
  sqliteListLinks as listLinks,
  sqliteListOwners as listOwners,
  sqliteListTags as listTags,
  sqliteSearchLinks as searchLinks,
  sqliteSnapshotAllLinks as snapshotAllAuthoritativeLinks,
} from '../services/link-store/sqlite'

export function deleteExpiredLinks(cutoff: number): number {
  let deleted = 0
  while (true) {
    const slugs = sqliteDeleteExpiredLinks(cutoff)
    if (!slugs.length) return deleted
    for (const slug of slugs) invalidateCachedLink(slug)
    deleted += slugs.length
  }
}

export function normalizeSlug(event: H3Event, slug: string): string {
  return getRuntimeConfig(event).caseSensitive ? slug : slug.toLowerCase()
}

export function buildShortLink(event: H3Event, slug: string, domain?: string): string {
  return domain
    ? `${requestProtocol(event)}://${domain}/${slug}`
    : `${requestOrigin(event)}/${slug}`
}

export async function getLink(event: H3Event, slug: string): Promise<Link | null> {
  const cached = getCachedLink(slug)
  if (cached) return cached.link
  const stored = sqliteGetActiveLink(event, slug)
  if (stored)
    putCachedLink(slug, { link: stored.link, effectiveExpiresAt: stored.effectiveExpiresAt })
  return stored?.link ?? null
}

export async function getAuthoritativeLink(
  event: H3Event,
  slug: string,
): Promise<{ link: Link; ownerEmail: string | null } | null> {
  const result = sqliteGetActiveLink(event, slug)
  return result ? { link: result.link, ownerEmail: result.ownerEmail } : null
}

export async function createLink(event: H3Event, link: Link): Promise<boolean> {
  const { created } = sqliteCreateLink(event, link)
  if (created) invalidateCachedLink(link.slug)
  return created
}

export type CreateLinksResult = { created: boolean } | { error: unknown }

export async function createLinks(event: H3Event, links: Link[]): Promise<CreateLinksResult[]> {
  let results: ReturnType<typeof sqliteCreateLinks>
  try {
    results = sqliteCreateLinks(event, links)
  } catch {
    const fallbackResults: CreateLinksResult[] = []
    for (const link of links) {
      try {
        fallbackResults.push({ created: await createLink(event, link) })
      } catch (error) {
        fallbackResults.push({ error })
      }
    }
    return fallbackResults
  }

  for (const [index, result] of results.entries()) {
    if (result.created) invalidateCachedLink(links[index]!.slug)
  }
  return results.map((result) => ({ created: result.created }))
}

export async function updateLink(
  event: H3Event,
  link: Link,
  expected?: ExpectedLinkVersion,
): Promise<boolean> {
  const { updated } = sqliteUpdateLink(event, link, expected)
  if (updated) invalidateCachedLink(link.slug)
  return updated
}

export async function setLinkOwner(
  event: H3Event,
  slug: string,
  ownerEmail: string | null,
): Promise<boolean> {
  return await sqliteSetLinkOwner(event, slug, ownerEmail)
}

export async function deleteLink(event: H3Event, slug: string): Promise<boolean> {
  try {
    return sqliteDeleteLink(event, slug)
  } finally {
    invalidateCachedLink(slug)
  }
}
