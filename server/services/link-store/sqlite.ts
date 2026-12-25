import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  sql,
} from 'drizzle-orm'
import { chunk } from 'es-toolkit'
import type { H3Event } from 'nitro/h3'
import { createError } from 'nitro/h3'
import { parseURL, stringifyParsedURL } from 'ufo'

import type { Link } from '#shared/schemas/link'
import type { LinkOwner, LinkSearchItem, LinkSortBy, LinkStatus } from '#shared/types/link'
import { UNASSIGNED_OWNER } from '#shared/types/link'
import { decodeBase64Url, encodeBase64Url } from '#shared/utils/cursor'
import { normalizeDomain } from '#shared/utils/domain'

import { getRuntimeConfig } from '../../config/runtime'
import { links, linkTags, tags } from '../../database/schema'
import { getDatabase as database } from '../../database/sqlite'
import type { OwnerScope } from '../../utils/ownership'
import { canAccessLink, getOwnerScope, ownerEmailForNewLink } from '../../utils/ownership'
import { getExpiration } from '../../utils/time'

const CURSOR_PREFIX = 'sqlite:v2:'

type LinkRow = typeof links.$inferSelect

export interface ExpectedLinkVersion {
  id: string
  updatedAt: number
}

export interface ListLinksOptions extends Pick<
  LinkFilterOptions,
  'tag' | 'domain' | 'owner' | 'status'
> {
  limit: number
  cursor?: string
  sort?: LinkSortBy
  backfillExpiration?: boolean
  includeOwner?: boolean
}

export interface ListLinksResult {
  links: (Link & { ownerEmail?: string | null })[]
  list_complete: boolean
  cursor?: string
}

export interface LinkFilterOptions {
  q?: string
  slug?: string
  url?: string
  tag?: string
  domain?: string
  /** Admin-only: restrict to one owner's links, or UNASSIGNED_OWNER. Ignored for non-admins. */
  owner?: string
  status?: LinkStatus
}

export interface SearchLinksOptions extends LinkFilterOptions {
  limit?: number
}

interface LinkCursor {
  sort: LinkSortBy
  slug: string
  createdAt?: number
  tag?: string
  domain?: string
  owner?: string
  status: LinkStatus
}

function withoutQuery(url: string): string {
  const parsed = parseURL(url)
  return stringifyParsedURL({ ...parsed, search: '' })
}

function getDatabase(_event?: H3Event) {
  return database()
}

function activeCondition(now = Math.floor(Date.now() / 1000)) {
  return or(isNull(links.effectiveExpiresAt), gt(links.effectiveExpiresAt, now))
}

function statusCondition(status: LinkStatus, now = Math.floor(Date.now() / 1000)) {
  if (status === 'active') return activeCondition(now)
  if (status === 'expired')
    return and(isNotNull(links.effectiveExpiresAt), lte(links.effectiveExpiresAt, now))
  return undefined
}

function ownerCondition(scope: OwnerScope, owner?: string) {
  if (!scope.admin) return eq(links.ownerEmail, scope.email)
  if (owner === UNASSIGNED_OWNER) return isNull(links.ownerEmail)
  return owner ? eq(links.ownerEmail, owner) : undefined
}

function exactTagCondition(db: ReturnType<typeof getDatabase>, tag: string | undefined) {
  return tag
    ? exists(
        db
          .select({ linkSlug: linkTags.linkSlug })
          .from(linkTags)
          .where(and(eq(linkTags.linkSlug, links.slug), eq(linkTags.tagName, tag))),
      )
    : undefined
}

function rowToLink(row: LinkRow): Link {
  const link: Link = {
    id: row.id,
    url: row.url,
    slug: row.slug,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    tags: [],
  }
  const optionalFields = [
    'domain',
    'comment',
    'expiration',
    'title',
    'description',
    'image',
    'favicon',
    'apple',
    'google',
    'cloaking',
    'redirectWithQuery',
    'disableOg',
    'proxy',
    'password',
    'unsafe',
    'geo',
  ] as const

  for (const field of optionalFields) {
    const value = row[field]
    if (value !== null) Object.assign(link, { [field]: value })
  }

  return link
}

function addTagsToLinksFromDatabase<T extends { slug: string; tags: string[] }>(
  db: Pick<ReturnType<typeof getDatabase>, 'select'>,
  result: T[],
  slugs: string[],
): T[] {
  const bySlug = new Map(result.map((link) => [link.slug, link]))
  for (const batch of chunk(slugs, 90)) {
    const rows = db
      .select({ slug: linkTags.linkSlug, tag: linkTags.tagName })
      .from(linkTags)
      .where(inArray(linkTags.linkSlug, batch))
      .orderBy(asc(linkTags.tagName))
      .all()
    for (const row of rows) bySlug.get(row.slug)?.tags.push(row.tag)
  }
  return result
}

function rowsToLinks(event: H3Event, rows: LinkRow[]): Link[] {
  const result = rows.map(rowToLink)
  return addTagsToLinksFromDatabase(
    getDatabase(event),
    result,
    result.map((link) => link.slug),
  )
}

function buildLinkValues(event: H3Event, link: Link, effectiveExpiresAt?: number | null) {
  return {
    slug: link.slug,
    id: link.id,
    url: link.url,
    domain: link.domain ?? null,
    comment: link.comment ?? null,
    createdAt: link.createdAt,
    updatedAt: link.updatedAt,
    expiration: link.expiration ?? null,
    title: link.title ?? null,
    description: link.description ?? null,
    image: link.image ?? null,
    favicon: link.favicon ?? null,
    apple: link.apple ?? null,
    google: link.google ?? null,
    cloaking: link.cloaking ?? null,
    redirectWithQuery: link.redirectWithQuery ?? null,
    disableOg: link.disableOg ?? null,
    proxy: link.proxy ?? null,
    password: link.password ?? null,
    unsafe: link.unsafe ?? null,
    geo: link.geo ?? null,
    normalizedUrl: withoutQuery(link.url),
    effectiveExpiresAt:
      effectiveExpiresAt === undefined
        ? (getExpiration(event, link.expiration) ?? null)
        : effectiveExpiresAt,
  }
}

/** Not owner-gated: backs public redirect resolution and create/upsert conflict detection. */
export function sqliteGetActiveLink(
  event: H3Event,
  slug: string,
): { link: Link; effectiveExpiresAt: number | null; ownerEmail: string | null } | null {
  const row = getDatabase(event)
    .select()
    .from(links)
    .where(and(eq(links.slug, slug), activeCondition()))
    .get()
  if (!row) return null
  const [link] = rowsToLinks(event, [row])
  return link
    ? { link, effectiveExpiresAt: row.effectiveExpiresAt, ownerEmail: row.ownerEmail }
    : null
}

/** Owner-gated: returns null (as if not found) for a link the caller cannot access, unless admin. */
export async function sqliteGetAnyLink(event: H3Event, slug: string): Promise<Link | null> {
  const row = getDatabase(event).select().from(links).where(eq(links.slug, slug)).get()
  if (!row || !canAccessLink(event, row)) return null
  return rowsToLinks(event, [row])[0] ?? null
}

export async function sqliteGetLinkOwner(
  event: H3Event,
  slug: string,
): Promise<{ exists: boolean; ownerEmail: string | null }> {
  const row = getDatabase(event)
    .select({ ownerEmail: links.ownerEmail })
    .from(links)
    .where(eq(links.slug, slug))
    .get()
  return row ? { exists: true, ownerEmail: row.ownerEmail } : { exists: false, ownerEmail: null }
}

/** Owner-gated: returns a null link (as if not found) for a link the caller cannot access, unless admin. */
export async function sqliteGetLinkWithMetadata(
  event: H3Event,
  slug: string,
): Promise<{ link: Link | null; metadata: Record<string, unknown> | null }> {
  const row = getDatabase(event).select().from(links).where(eq(links.slug, slug)).get()
  const link = row && canAccessLink(event, row) ? (rowsToLinks(event, [row])[0] ?? null) : null
  const isAdminCaller = getOwnerScope(event).admin
  return {
    link,
    metadata:
      row && link
        ? {
            expiration: row.effectiveExpiresAt ?? undefined,
            url: withoutQuery(link.url),
            comment: link.comment,
            ...(isAdminCaller ? { ownerEmail: row.ownerEmail } : {}),
          }
        : null,
  }
}

export function sqliteCreateLink(
  event: H3Event,
  link: Link,
): { created: boolean; effectiveExpiresAt: number | null } {
  const db = getDatabase(event)
  return db.transaction((tx) => createStoredLink(event, tx, link))
}

// Imports batch inserts in one transaction; a failing row aborts the batch and
// the caller falls back to per-link inserts so one bad record cannot skip the rest.
export function sqliteCreateLinks(
  event: H3Event,
  importedLinks: Link[],
): { created: boolean; effectiveExpiresAt: number | null }[] {
  if (!importedLinks.length) return []
  const db = getDatabase(event)
  return db.transaction((tx) => importedLinks.map((link) => createStoredLink(event, tx, link)))
}

function replaceTags(db: Pick<ReturnType<typeof getDatabase>, 'insert' | 'delete'>, link: Link) {
  db.delete(linkTags).where(eq(linkTags.linkSlug, link.slug)).run()
  for (const tag of link.tags) {
    db.insert(tags).values({ name: tag }).onConflictDoNothing().run()
    db.insert(linkTags).values({ linkSlug: link.slug, tagName: tag }).onConflictDoNothing().run()
  }
}

function createStoredLink(
  event: H3Event,
  db: Pick<ReturnType<typeof getDatabase>, 'insert' | 'delete'>,
  link: Link,
) {
  const now = Math.floor(Date.now() / 1000)
  const scope = getOwnerScope(event)
  const values = { ...buildLinkValues(event, link), ownerEmail: ownerEmailForNewLink(event) }
  const effectiveExpiresAt = values.effectiveExpiresAt
  const inserted = db
    .insert(links)
    .values(values)
    .onConflictDoUpdate({
      target: links.slug,
      set: values,
      setWhere: and(
        isNotNull(links.effectiveExpiresAt),
        lte(links.effectiveExpiresAt, now),
        ownerCondition(scope),
      ),
    })
    .returning({ slug: links.slug })
    .all()
  if (inserted.length) replaceTags(db, link)
  return { created: inserted.length > 0, effectiveExpiresAt }
}

export function sqliteUpdateLink(
  event: H3Event,
  link: Link,
  expected?: ExpectedLinkVersion,
): { updated: boolean; effectiveExpiresAt: number | null } {
  const values = buildLinkValues(event, link)
  const db = getDatabase(event)
  const scope = getOwnerScope(event)
  return db.transaction((tx) => {
    const updated = tx
      .update(links)
      .set(values)
      .where(
        and(
          eq(links.slug, link.slug),
          ownerCondition(scope),
          expected ? eq(links.id, expected.id) : undefined,
          expected ? eq(links.updatedAt, expected.updatedAt) : undefined,
        ),
      )
      .returning({ slug: links.slug })
      .all()
    if (updated.length) replaceTags(tx, link)
    return { updated: updated.length > 0, effectiveExpiresAt: values.effectiveExpiresAt }
  })
}

export async function sqliteSetLinkOwner(
  event: H3Event,
  slug: string,
  ownerEmail: string | null,
): Promise<boolean> {
  const db = getDatabase(event)
  const updated = db
    .update(links)
    .set({ ownerEmail })
    .where(eq(links.slug, slug))
    .returning({ slug: links.slug })
    .all()
  return updated.length > 0
}

export function sqliteDeleteLink(event: H3Event, slug: string): boolean {
  const db = getDatabase(event)
  const deleted = db
    .delete(links)
    .where(and(eq(links.slug, slug), ownerCondition(getOwnerScope(event))))
    .returning({ slug: links.slug })
    .all()
  return deleted.length > 0
}

function encodeCursor(cursor: LinkCursor): string {
  return `${CURSOR_PREFIX}${encodeBase64Url(JSON.stringify(cursor))}`
}

function invalidCursor(): never {
  throw createError({ status: 400, statusText: 'Invalid pagination cursor' })
}

function decodeCursor(
  cursor: string | undefined,
  sort: LinkSortBy,
  tag: string | undefined,
  domain: string | undefined,
  owner: string | undefined,
  status: LinkStatus,
): LinkCursor | undefined {
  if (!cursor) return undefined
  if (!cursor.startsWith(CURSOR_PREFIX)) invalidCursor()
  try {
    const decoded = JSON.parse(decodeBase64Url(cursor.slice(CURSOR_PREFIX.length))) as LinkCursor
    if (
      decoded.sort !== sort ||
      decoded.tag !== tag ||
      decoded.domain !== domain ||
      decoded.owner !== owner ||
      decoded.status !== status ||
      typeof decoded.slug !== 'string'
    )
      throw new Error('Cursor does not match sort')
    if ((sort === 'newest' || sort === 'oldest') && typeof decoded.createdAt !== 'number')
      throw new Error('Cursor is missing creation time')
    return decoded
  } catch {
    invalidCursor()
  }
}

export async function sqliteListLinks(
  event: H3Event,
  options: ListLinksOptions,
): Promise<ListLinksResult> {
  const db = getDatabase(event)
  const scope = getOwnerScope(event)
  const sort = options.sort ?? 'newest'
  const status = options.status ?? 'active'
  const domain = options.domain ? normalizeDomain(options.domain) : undefined
  const owner = scope.admin && options.owner ? options.owner.toLowerCase() : undefined
  const cursor = decodeCursor(options.cursor, sort, options.tag, domain, owner, status)
  let cursorCondition
  let order

  if (sort === 'az') {
    cursorCondition = cursor ? gt(links.slug, cursor.slug) : undefined
    order = [asc(links.slug)]
  } else if (sort === 'za') {
    cursorCondition = cursor ? lt(links.slug, cursor.slug) : undefined
    order = [desc(links.slug)]
  } else if (sort === 'newest') {
    cursorCondition = cursor
      ? or(
          lt(links.createdAt, cursor.createdAt!),
          and(eq(links.createdAt, cursor.createdAt!), gt(links.slug, cursor.slug)),
        )
      : undefined
    order = [desc(links.createdAt), asc(links.slug)]
  } else {
    cursorCondition = cursor
      ? or(
          gt(links.createdAt, cursor.createdAt!),
          and(eq(links.createdAt, cursor.createdAt!), gt(links.slug, cursor.slug)),
        )
      : undefined
    order = [asc(links.createdAt), asc(links.slug)]
  }

  const tagCondition = exactTagCondition(db, options.tag)
  const domainCondition = domain ? eq(links.domain, domain) : undefined
  const rows = await db
    .select()
    .from(links)
    .where(
      and(
        statusCondition(status),
        ownerCondition(scope, owner),
        tagCondition,
        domainCondition,
        cursorCondition,
      ),
    )
    .orderBy(...order)
    .limit(options.limit + 1)
  const hasMore = rows.length > options.limit
  const page = hasMore ? rows.slice(0, options.limit) : rows
  if (options.backfillExpiration) {
    for (const row of page) row.expiration ??= row.effectiveExpiresAt
  }
  const last = page.at(-1)
  const includeOwner = options.includeOwner !== false && scope.admin
  const pageLinks = rowsToLinks(event, page)
  return {
    links: includeOwner
      ? pageLinks.map((link, index) => ({ ...link, ownerEmail: page[index]!.ownerEmail }))
      : pageLinks,
    list_complete: !hasMore,
    cursor:
      hasMore && last
        ? encodeCursor({
            sort,
            slug: last.slug,
            createdAt: last.createdAt,
            tag: options.tag,
            domain,
            owner,
            status,
          })
        : undefined,
  }
}

// Backups need links and their tags from one repeatable read, so the whole
// snapshot is taken inside a single deferred transaction.
export function sqliteSnapshotAllLinks(): Link[] {
  return getDatabase().transaction((tx) => {
    const rows = tx.select().from(links).orderBy(asc(links.slug)).all()
    const snapshot = rows.map((row) => {
      const link = rowToLink(row)
      if (link.expiration === undefined && row.effectiveExpiresAt !== null)
        link.expiration = row.effectiveExpiresAt
      return link
    })
    return addTagsToLinksFromDatabase(
      tx,
      snapshot,
      snapshot.map((link) => link.slug),
    )
  })
}

function keywordPattern(keyword: string): string {
  return `%${keyword.toLowerCase().replace(/[!%_]/g, '!$&')}%`
}

function indexedKeywordSlugs({ q, slug, url, tag }: LinkFilterOptions) {
  if (!q || slug || url || tag) return undefined
  const term = q.toLowerCase()
  // The trigram tokenizer needs three code points. SQLite LIKE stops at a NUL.
  if (Array.from(term).length < 3 || term.includes('\0')) return undefined

  const phrase = `"${term.replaceAll('"', '""')}"`
  const pattern = keywordPattern(q)
  return sql`(
    select link_search_keys.slug from link_search
    join link_search_keys on link_search_keys.id = link_search.rowid
    where link_search match ${phrase}
    union all
    select ${linkTags.linkSlug} from ${tags} cross join ${linkTags}
    where lower(${tags.name}) like ${pattern} escape '!' and ${linkTags.tagName} = ${tags.name}
  )`
}

function linkFilterCondition(
  db: ReturnType<typeof getDatabase>,
  options: LinkFilterOptions,
  event: H3Event,
) {
  const scope = getOwnerScope(event)
  const status = options.status ?? 'active'
  const owner = scope.admin && options.owner ? options.owner.toLowerCase() : undefined
  const conditions = [statusCondition(status), ownerCondition(scope, owner)]
  if (options.tag) conditions.push(exactTagCondition(db, options.tag))
  const domain = options.domain ? normalizeDomain(options.domain) : undefined
  if (domain) conditions.push(eq(links.domain, domain))
  if (options.slug) {
    const { caseSensitive } = getRuntimeConfig(event)
    const lowerSlug = options.slug.toLowerCase()
    conditions.push(
      caseSensitive || lowerSlug === options.slug
        ? eq(links.slug, options.slug)
        : inArray(links.slug, [lowerSlug, options.slug]),
    )
  }
  if (options.url) conditions.push(eq(links.normalizedUrl, withoutQuery(options.url)))
  if (options.q) {
    const pattern = keywordPattern(options.q)
    conditions.push(
      or(
        sql`lower(${links.slug}) like ${pattern} escape '!'`,
        sql`lower(${links.url}) like ${pattern} escape '!'`,
        sql`lower(coalesce(${links.comment}, '')) like ${pattern} escape '!'`,
        sql`exists (select 1 from ${linkTags} where ${linkTags.linkSlug} = ${links.slug} and lower(${linkTags.tagName}) like ${pattern} escape '!')`,
      )!,
    )
  }

  return and(...conditions)
}

export async function sqliteSearchLinks(
  event: H3Event,
  options: SearchLinksOptions,
): Promise<LinkSearchItem[]> {
  const db = getDatabase(event)
  const candidates = indexedKeywordSlugs(options)
  let query = db
    .select({
      slug: links.slug,
      url: links.normalizedUrl,
      domain: links.domain,
      comment: links.comment,
    })
    .from(links)
    .where(
      and(
        linkFilterCondition(db, options, event),
        candidates ? inArray(links.slug, candidates) : undefined,
      ),
    )
    .orderBy(asc(links.slug))
    .$dynamic()
  if (options.limit) query = query.limit(options.limit)
  const rows = await query
  const result = rows.map((row) => ({
    slug: row.slug,
    url: row.url,
    tags: [] as string[],
    ...(row.domain === null ? {} : { domain: row.domain }),
    ...(row.comment === null ? {} : { comment: row.comment }),
  }))
  return addTagsToLinksFromDatabase(
    db,
    result,
    result.map((link) => link.slug),
  )
}

export async function sqliteCountLinks(
  event: H3Event,
  options: LinkFilterOptions,
): Promise<number> {
  const db = getDatabase(event)
  const [result] = await db
    .select({ count: count() })
    .from(links)
    .where(linkFilterCondition(db, options, event))
  return result?.count ?? 0
}

export async function sqliteListTags(event: H3Event): Promise<{ name: string; count: number }[]> {
  return await getDatabase(event)
    .select({ name: tags.name, count: count(linkTags.linkSlug) })
    .from(tags)
    .innerJoin(linkTags, eq(linkTags.tagName, tags.name))
    .innerJoin(links, eq(links.slug, linkTags.linkSlug))
    .where(ownerCondition(getOwnerScope(event)))
    .groupBy(tags.name)
    .orderBy(asc(tags.name))
}

/** Distinct owners with link counts, including an unassigned (null-owner) bucket. Admin-only; callers must gate access. */
export async function sqliteListOwners(event: H3Event): Promise<LinkOwner[]> {
  return await getDatabase(event)
    .select({ email: links.ownerEmail, count: count() })
    .from(links)
    .groupBy(links.ownerEmail)
    .orderBy(asc(links.ownerEmail))
}
