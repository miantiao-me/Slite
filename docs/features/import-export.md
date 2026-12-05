---
title: Import and Export
description: Transfer short links between compatible instances using paginated JSON, preserving expired links and protected passwords.
---

# Import and Export

Use the authenticated `/api/link/export` and `/api/link/import` REST APIs to transfer short links between compatible Slite and Sink instances.

Requests must include your site token:

```http
Authorization: Bearer YOUR_SITE_TOKEN
```

## Export

The export API streams records from SQLite in paginated JSON chunks:

- Request subsequent pages using the returned `cursor` parameter until `list_complete` evaluates to `true`.
- Each record exports full routing configurations, creation timestamps, tags, comments, social preview metadata, and **protected password hashes** (plaintext passwords are never exposed).
- Export uses a fixed page size of 50 records.

Retain all exported JSON pages when backing up or transferring link catalogs.

## Import

The import API ingests JSON link objects in batches up to `NUXT_IMPORT_REQUEST_LIMIT` (default 100 records per request).

In the dashboard, `NUXT_PUBLIC_IMPORT_BATCH_LIMIT` (default 50) controls client-side import chunking, sending at most half that limit (default 25 records) per request.

- **Format verification:** Slite verifies the batch payload schema before persisting records, returning individual item statuses (`success`, `skip`, or `fail`).
- **Conflict handling:** Existing active short codes are skipped rather than overwritten.
- **Expired links:** Links whose expiration timestamps have already passed are accepted to preserve historical records.
- **Case conventions:** Imported custom short codes conform to the receiving instance's `NUXT_CASE_SENSITIVE` configuration.
- **Protected passwords:** Exported protected password hashes from compatible Slite or Sink instances import seamlessly without requiring plaintext passwords. Masked placeholder strings from the dashboard UI are invalid and rejected.

### Minimal JSON format (migrating from other shorteners)

Slite accepts either its full export wrapper (`{ "links": [...] }`, where `version` is optional) or a plain JSON array of link objects. Each item only requires **`url`** and **`slug`** — `id`, `createdAt`, `updatedAt`, and all other fields are optional and filled automatically:

```json
[
  { "url": "https://example.com/docs", "slug": "docs" },
  {
    "url": "https://example.com/launch",
    "slug": "launch",
    "comment": "Product launch campaign",
    "tags": ["marketing", "2026"]
  }
]
```

Common optional fields per item: `domain`, `comment`, `tags` (string array, up to 10), `title`, `description`, `favicon`, `expiration` (Unix seconds), `createdAt` (Unix seconds), `updatedAt` (Unix seconds), `cloaking`, `redirectWithQuery`, `disableOg`, `unsafe`, `apple`, `google`, `geo`.

To migrate from Shlink, Bitly, YOURLS, or any CSV/JSON export, paste your export into an AI assistant with a prompt like:

> Convert this export into a JSON array for Slite import. Output only valid JSON: an array of objects where each object has required `url` (valid http/https URL) and `slug` (lowercase letters, digits, and single hyphens only, matching `^[a-z0-9]+(?:-[a-z0-9]+)*$`). Map optional notes/titles to `comment` or `title`, split tags into a lowercase string array `tags` (max 10), and convert timestamps to Unix seconds in `createdAt` / `expiration`. Omit any empty fields.

## Moving an existing instance

When migrating to a new server or moving links from an existing deployment:

1. Export all link pages as JSON from the old instance.
2. Ingest the JSON files into the new Slite deployment via the import API or dashboard.
3. Transfer uploaded preview images from `files/images` to the new host.
4. Keep the original instance online until you have verified routing and redirects on the new host.

::: tip Import is not a full-system restore
Link exports do not include DuckDB visit analytics, process-local in-memory caches, or uploaded image binaries.

The in-memory link cache rebuilds automatically and requires no restoration. For a complete system-level backup of all links, analytics, and assets, perform a [stopped-instance `/data` backup](/features/backups).
:::
