import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { DuckDBInstance } from '@duckdb/node-api'
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'

import {
  closeAnalytics,
  initializeAnalytics,
  queryAnalytics,
  runAnalytics,
} from '../../server/database/analytics'

let directory = ''

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'slite-analytics-schema-'))
})

afterEach(async () => {
  await closeAnalytics()
  if (directory) await rm(directory, { recursive: true, force: true })
})

describe('analytics DuckDB schema migration', () => {
  it('adds blob17-blob19 to an existing 16-blob access_events table while preserving rows', async () => {
    const dbPath = join(directory, 'analytics.duckdb')
    const legacyDb = await DuckDBInstance.create(dbPath)
    const legacyConn = await legacyDb.connect()
    const eventId = randomUUID()
    try {
      await legacyConn.run(`CREATE TABLE access_events (
        event_id UUID PRIMARY KEY,
        index1 VARCHAR NOT NULL,
        timestamp TIMESTAMPTZ NOT NULL,
        ${Array.from({ length: 16 }, (_, i) => `blob${i + 1} VARCHAR NOT NULL DEFAULT ''`).join(', ')},
        double1 DOUBLE,
        double2 DOUBLE
      )`)
      await legacyConn.run(
        `INSERT INTO access_events (event_id, index1, timestamp, blob1) VALUES (?, 'id1', to_timestamp(1700000000), 'legacy-slug')`,
        [eventId],
      )
    } finally {
      legacyConn.closeSync()
      legacyDb.closeSync()
    }

    await initializeAnalytics(directory)
    await runAnalytics(
      `INSERT INTO access_events (event_id, index1, timestamp, blob1, blob17, blob18, blob19) VALUES (?, 'id2', to_timestamp(1700000001), 'new-slug', 'go.example.com', 'wechat', 'spring')`,
      [randomUUID()],
    )

    const rows = await queryAnalytics(
      `SELECT blob1 AS slug, blob17 AS domain, blob18 AS utm_source, blob19 AS utm_campaign, double3 AS traffic FROM access_events ORDER BY timestamp ASC`,
    )
    expect(rows).toEqual([
      { traffic: 0, slug: 'legacy-slug', domain: '', utm_source: '', utm_campaign: '' },
      {
        traffic: 0,
        slug: 'new-slug',
        domain: 'go.example.com',
        utm_source: 'wechat',
        utm_campaign: 'spring',
      },
    ])
  })
})
