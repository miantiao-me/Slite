import type { H3Event } from 'nitro/h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import {
  assertCanAccessLink,
  getOwnerScope,
  isAdmin,
  ownerEmailForNewLink,
} from '../../server/utils/ownership'

beforeEach(() => {
  vi.stubEnv('SLITE_ADMIN_EMAILS', 'admin@example.com, Lead@Example.com ')
})

afterEach(() => {
  vi.unstubAllEnvs()
})

function fakeEvent(context: Partial<H3Event['context']>): H3Event {
  return { context } as H3Event
}

describe('ownership utilities', () => {
  it('treats site-token and access-service auth as admin', () => {
    expect(isAdmin(fakeEvent({ authMethod: 'site-token', userEmail: 'root@localhost' }))).toBe(true)
    expect(isAdmin(fakeEvent({ authMethod: 'access-service', userEmail: 'root@localhost' }))).toBe(
      true,
    )
  })

  it('matches SLITE_ADMIN_EMAILS case-insensitively for access users', () => {
    expect(isAdmin(fakeEvent({ authMethod: 'access-user', userEmail: 'admin@example.com' }))).toBe(
      true,
    )
    expect(isAdmin(fakeEvent({ authMethod: 'access-user', userEmail: 'LEAD@EXAMPLE.COM' }))).toBe(
      true,
    )
    expect(isAdmin(fakeEvent({ authMethod: 'access-user', userEmail: 'alice@example.com' }))).toBe(
      false,
    )
  })

  it('computes owner scope and new-link owner email', () => {
    expect(
      getOwnerScope(fakeEvent({ authMethod: 'site-token', userEmail: 'root@localhost' })),
    ).toEqual({ admin: true })
    expect(
      getOwnerScope(fakeEvent({ authMethod: 'access-user', userEmail: 'Alice@Example.com' })),
    ).toEqual({
      admin: false,
      email: 'alice@example.com',
    })
    expect(
      ownerEmailForNewLink(fakeEvent({ userID: 'root', userEmail: 'root@localhost' })),
    ).toBeNull()
    expect(ownerEmailForNewLink(fakeEvent({ userID: 'u1', userEmail: 'Alice@Example.com' }))).toBe(
      'alice@example.com',
    )
  })

  it('enforces link access with 404 for non-admins', () => {
    const adminEvent = fakeEvent({ authMethod: 'site-token', userEmail: 'root@localhost' })
    const aliceEvent = fakeEvent({ authMethod: 'access-user', userEmail: 'alice@example.com' })

    expect(() => assertCanAccessLink(adminEvent, { ownerEmail: null })).not.toThrow()
    expect(() => assertCanAccessLink(adminEvent, { ownerEmail: 'bob@example.com' })).not.toThrow()
    expect(() => assertCanAccessLink(aliceEvent, { ownerEmail: 'alice@example.com' })).not.toThrow()

    for (const ownerEmail of ['bob@example.com', null]) {
      let caught: unknown
      try {
        assertCanAccessLink(aliceEvent, { ownerEmail })
      } catch (error) {
        caught = error
      }
      const status =
        (caught as { status?: number; statusCode?: number } | undefined)?.status ??
        (caught as { statusCode?: number } | undefined)?.statusCode
      expect(status).toBe(404)
    }
  })
})
