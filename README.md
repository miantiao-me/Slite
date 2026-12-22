# ⚡ Slite

**A Simple, Self-Hosted Link Shortener with Analytics.**

[Website](https://slite.cool) · [Documentation](https://docs.slite.cool) · [API Reference](https://slite.cool/_docs/scalar)

![Docker Compose](https://img.shields.io/badge/Docker%20Compose-2496ED?style=flat&logo=docker&logoColor=white)
![Node.js 24](https://img.shields.io/badge/Node.js%2024-5FA04E?style=flat&logo=nodedotjs&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-003B57?style=flat&logo=sqlite&logoColor=white)
![DuckDB](https://img.shields.io/badge/DuckDB-FFF000?style=flat&logo=duckdb&logoColor=black)
![React](https://img.shields.io/badge/React%2019-61DAFB?style=flat&logo=react&logoColor=black)
![TanStack](https://img.shields.io/badge/TanStack%20Start-000000?style=flat)
![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-06B6D4?style=flat&logo=tailwindcss&logoColor=white)
![shadcn/ui](https://img.shields.io/badge/shadcn%2Fui-000000?style=flat&logo=shadcnui&logoColor=white)
![License](https://img.shields.io/badge/License-AGPL--3.0-blue?style=flat)

![Hero](./public/image.png)

---

## ✨ Features

- **🔗 URL Shortening:** Compress your URLs to their minimal length.
- **📈 Analytics:** Monitor link analytics and gather insightful statistics locally with DuckDB.
- **🏠 Self-Hosted:** Run a single Node.js 24+ process with Docker or Compose on your own server, with no cloud dependencies.
- **🎨 Customizable Slug:** Support personalized slugs, multiple domains, UTM attribution, and optional case-sensitive slug matching.
- **🪄 AI Assistance:** Optionally connect an OpenAI-compatible provider via xsai to generate slugs and OpenGraph metadata from the destination URL.
- **⏰ Link Control:** Set expirations, passwords, unsafe-link warning pages, cloaking, and optional reverse proxy mode.
- **📱 Smart Routing:** Redirect visitors by device or country using bundled GeoIP data.
- **🖼️ Social Preview:** Customize social previews with titles, descriptions, images, and favicons.
- **📊 Near-real-time Analytics:** Display an interactive 3D/2D globe with live city pulses and event logs using 10-second analytics polling and client-side replay, not SSE or WebSocket.
- **🔲 QR Code:** Generate QR codes for your short links.
- **📦 Import/Export:** Transfer links via JSON and export access analytics via CSV.
- **🔐 Multi-Account & JWT Gateway Auth:** Optionally authenticate users behind any standard JWT/OIDC gateway (Cloudflare Access, Authentik, Pomerium, OAuth2-Proxy) with per-user link and analytics isolation.
- **🌍 Multi-language:** Full i18n support across 11 locales for dashboard and redirect pages.

> [!TIP]
> **Who is Slite for?**
>
> Slite focuses on **individuals and small teams** who want a simple, self-hosted shortener on their own server.
>
> For professional / business needs (managed service, multi-user, SLA, and more), use **[S.EE](https://sink.cool/see)**.

## 🪧 Demo

Experience the demo at [Slite.Cool](https://slite.cool/dashboard). Log in using the Site Token below:

```txt
Site Token: SliteCool
```

<details>
  <summary><b>Screenshots</b></summary>
  <img alt="Analytics" src="./docs/public/images/slite.cool_dashboard.png"/>
  <img alt="Links" src="./docs/public/images/slite.cool_dashboard_links.png"/>
  <img alt="Link Analytics" src="./docs/public/images/slite.cool_dashboard_link_slug.png"/>
  <img alt="Realtime" src="./docs/public/images/slite.cool_dashboard_realtime.png"/>
</details>

## 🔀 Sibling versions

Slite and [Sink](https://github.com/miantiao-me/Sink) are sibling versions of the same link-management and analytics project. Sink runs on Cloudflare's serverless platform, while Slite runs as a local Node.js 24+/Docker process with authoritative SQLite storage and local DuckDB analytics. They keep features, API contracts, and file organization compatible with each other wherever practical. Neither version is a legacy branch, and Slite is not a fork replacement for Sink.

## 🧱 Technologies Used

- **Server**: [Nitro v3](https://v3.nitro.build/) (`node-server`) on **Node.js 24+**, one process per local data directory
- **Frontend**: [React 19](https://react.dev/), [TanStack Start](https://tanstack.com/start), [TanStack Router](https://tanstack.com/router), [TanStack Query](https://tanstack.com/query), and [Zustand](https://zustand-demo.pmnd.rs/)
- **UI & Charts**: [shadcn/ui](https://ui.shadcn.com/) (Base UI), [Bklit UI](https://github.com/bklit/bklit-ui) charts & GlobeChart, and [Tailwind CSS v4](https://tailwindcss.com/)
- **Database**: SQLite through Node's built-in `node:sqlite` as the authoritative link store; an [unstorage](https://unstorage.unjs.io/) memory cache is rebuildable and never authoritative
- **ORM**: [Drizzle ORM](https://orm.drizzle.team/)
- **Analytics Engine**: Local [DuckDB](https://duckdb.org/) at `/data/analytics.duckdb`
- **Object Storage**: [unstorage](https://unstorage.unjs.io/) filesystem driver for uploaded images (`/data/files/images`) and link backups (`/data/backups`)
- **GeoIP**: [DB-IP](https://db-ip.com) City Lite (CC BY 4.0) via `maxmind`, bundled in the default image
- **AI**: Optional [xsai](https://github.com/moeru-ai/xsai) against an OpenAI-compatible provider
- **Toolchain & Docs**: [Vite+](https://viteplus.dev/) and [Fumadocs](https://fumadocs.dev/)
- **Deployment**: [Docker](https://www.docker.com/) and Compose

## 🚗 Roadmap [WIP]

We welcome your contributions and PRs.

- [x] Browser Extension - [Sink Tool](https://github.com/zhuzhuyule/sink-extension)
- [x] Chrome Extension - [Sink Quick Shorten](https://chromewebstore.google.com/detail/sink-quick-shorten/emlojomjpenjgkaphajcokijobpkejih)
- [x] Raycast Extension - [Raycast-Sink](https://github.com/foru17/raycast-sink)
- [x] Apple Shortcuts - [Sink Shortcuts](https://s.search1api.com/sink001)
- [x] iOS App - [Sink Link Shortener](https://apps.apple.com/us/app/sink-link-shortener/id6824786849)
- [x] Enhanced Link Management (with SQLite)
- [x] Analytics Enhancements (Multi-link filtering)
- [x] Dashboard Performance Optimization (Infinite loading)
- [x] API, migration, backup, and redirect tests

## 🏗️ Deployment

The released image is published to GHCR. Docker Engine with Compose v2 is all you need:

```sh
git clone https://github.com/miantiao-me/Slite.git
cd Slite
cp .env.example .env
docker compose up -d
```

The supplied Compose service pulls `ghcr.io/miantiao-me/slite:latest`, publishes host port `5483`, and mounts the named volume `slite-data` at `/data`. Open `http://localhost:5483/dashboard` and sign in with `SLITE_SITE_TOKEN` (legacy `NUXT_SITE_TOKEN` also works), which must be at least 8 characters with no whitespace. To build the image from source instead of pulling it, run `docker compose up -d --build`.

The [`Container` workflow](.github/workflows/docker.yml) builds and publishes the image on pushes to the default `master` branch, on tag pushes, and on manual dispatch runs. The default branch publishes `latest` without requiring a tag, while a tag publishes only its own image tag.

> [!IMPORTANT]
> Without `SLITE_SITE_TOKEN`, Slite still serves public short links, but it generates a random token that exists only in memory for that process. Static bearer-token login stays disabled, the value is never logged or written to disk, and it changes on every restart. Configure a token (or enable `SLITE_AUTH_MODE=jwt`) and restart to administer the instance.

For public deployments, put a TLS reverse proxy in front of Slite and keep `SLITE_TRUST_PROXY=false` unless the application is reachable only through that proxy and it overwrites forwarded headers. See [Docker and Compose](https://docs.slite.cool/deployment/docker) and [Upgrading Slite](https://docs.slite.cool/deployment/upgrading).

## ⚒️ Configuration

Copy `.env.example` to `.env` and restart the process after changing runtime configuration. Every `SLITE_*` runtime variable automatically falls back to legacy `NITRO_*`, `NUXT_PUBLIC_*`, and `NUXT_*` names. Key variables:

| Variable                    | Default | Purpose                                                                                                   |
| --------------------------- | ------- | --------------------------------------------------------------------------------------------------------- |
| `SLITE_SITE_TOKEN`          | empty   | Dashboard/API token; at least 8 characters without whitespace when set; unset disables static bearer auth |
| `SLITE_AUTH_MODE`           | `token` | `token` (site token only) or `jwt` (gateway JWT auth + per-user link isolation; see docs)                 |
| `SLITE_ADMIN_EMAILS`        | empty   | Comma-separated emails treated as administrators when `SLITE_AUTH_MODE=jwt`                               |
| `SLITE_DATA_DIR`            | `/data` | Writable local persistent directory                                                                       |
| `SLITE_TRUST_PROXY`         | `false` | Trust forwarded client information only behind a controlled proxy                                         |
| `SLITE_GEOIP_PATH`          | empty   | Optional MMDB override with priority over the bundled database                                            |
| `SLITE_DISABLE_AUTO_BACKUP` | `false` | Set to `true` to stop the automatic link backup (runs every 24 hours after startup)                       |
| `SLITE_AI_BASE_URL`         | empty   | OpenAI-compatible API base URL; required with the model to enable AI                                      |
| `SLITE_AI_MODEL`            | empty   | Model identifier required with the base URL to enable AI                                                  |
| `SLITE_AI_API_KEY`          | empty   | AI provider key; may stay empty when the provider does not require one                                    |

The full reference, including webhook, retention, and redirect options, lives in [Configuration](https://docs.slite.cool/configuration).

### GeoIP

The default image bundles the monthly **DB-IP City Lite** database. The upstream data is published by [DB-IP](https://db-ip.com) under this attribution:

> Contains the DB-IP City Lite database (https://db-ip.com). DB-IP City Lite is licensed under the [Creative Commons Attribution 4.0 International License](https://creativecommons.org/licenses/by/4.0/).

To skip the database download, use `ghcr.io/miantiao-me/slite:latest-no-geoip` or append `-no-geoip` to a version tag. To build it locally, run `docker build --target no-geoip -t slite:no-geoip .`. You can still mount your own MMDB at `/data/geoip.mmdb`.

The default image ships the same notice at `/app/geoip/ATTRIBUTION.txt`. City Lite provides country, region, city, and coordinates, and **no time-zone data**, so Slite never reports a time zone from it.

A readable database is resolved in this order: `SLITE_GEOIP_PATH`, `/data/geoip.mmdb`, `/data/dbip-city-lite.mmdb`, then the bundled image database. Lookups fail open: without a database, geographic fields stay empty and the rest of the application keeps working.

### Optional AI

AI is disabled until both `SLITE_AI_BASE_URL` and `SLITE_AI_MODEL` are set; until then the AI routes return `501` without an outbound request. Requests send only the URL you provide, never page content or secrets. See [Optional AI](https://docs.slite.cool/features/ai).

## 💾 Storage & Backup

Mount a **local persistent volume** at `/data` and run only one process against it. Do not use clustered workers, multiple replicas, or a shared network filesystem.

| Path                     | Contents                                                    |
| ------------------------ | ----------------------------------------------------------- |
| `/data/slite.sqlite`     | Links and application state; the single authoritative store |
| `/data/analytics.duckdb` | Analytics events and queries                                |
| `/data/files/images`     | Uploaded images through the unstorage filesystem driver     |
| `/data/backups`          | Link-export backups through the unstorage filesystem driver |

The link cache uses the unstorage memory driver: it lives only in the running process, is repopulated from SQLite on demand, and is never a second source of truth. Committed link writes invalidate cached entries, and cache failures fall back to SQLite. There is nothing to back up or restore for caching.

Automatic link backups run every 24 hours after process startup and retain the latest 30 automatic backups; manual backups are never removed by automatic retention. Set `SLITE_DISABLE_AUTO_BACKUP=true` to disable the schedule.

Analytics access logs in `/data/analytics.duckdb` are retained indefinitely by default. Set `SLITE_ANALYTICS_RETENTION` (for example `30d`, `6m`, or `1y`) to automatically prune older access events on startup and every 24 hours.

Link backups are **JSON exports, not complete snapshots**: they exclude the link cache, DuckDB analytics, and uploaded images. For a complete backup, stop the container (`docker compose stop`), copy the **entire `/data` directory**, including `slite.sqlite`, store configuration and secrets separately, then start it again (`docker compose start`). See [Backups and Restore](https://docs.slite.cool/features/backups).

## 🔌 API

Each instance serves its own OpenAPI reference. The documentation pages are anonymously readable, while API requests require authentication:

- `/_docs/openapi.json`: OpenAPI schema
- `/_docs/scalar`: interactive reference ([demo](https://slite.cool/_docs/scalar))
- `/_docs/swagger`: Swagger UI

```http
Authorization: Bearer YOUR_SITE_TOKEN
```

See [REST API](https://docs.slite.cool/api) for route groups and [Import and Export](https://docs.slite.cool/features/import-export) for moving records.

## 🤖 AI Skills

Install the Slite skill for AI coding assistants:

```bash
npx skills add miantiao-me/Slite
```

The skill source is [`skills/slite/SKILL.md`](skills/slite/SKILL.md).

## 🧰 MCP

Slite serves a built-in MCP endpoint at `POST /api/mcp`, using the official `@modelcontextprotocol/server` SDK v2, serving modern clients over the per-request transport and 2025-era clients over a stateless fallback with JSON responses.

> Replace the domain below with your own instance, and use the `SLITE_SITE_TOKEN` (or legacy `NUXT_SITE_TOKEN`) from your instance's environment variables as the bearer token.

```sh
claude mcp add --transport http slite https://your-domain/api/mcp --header "Authorization: Bearer YOUR_SITE_TOKEN"
```

Any client that supports an HTTP transport with custom headers can connect the same way:

```json
{
  "mcpServers": {
    "slite": {
      "type": "http",
      "url": "https://your-domain/api/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_SITE_TOKEN"
      }
    }
  }
}
```

It exposes tools for managing links (list, search, read, count, tag, create, update, upsert, delete, check) and for reading analytics (counters, views over time, top values per dimension, and heatmaps). See [Integrations — MCP Server](https://docs.slite.cool/integrations#mcp-server) for the full tool list and alternative OpenAPI-to-MCP setup.

## 🙋🏻 FAQs

[Troubleshooting](https://docs.slite.cool/faqs)

## 💻 Development

Requires **Node.js 24 or newer** and **pnpm 12**.

```sh
pnpm install
pnpm dev
```

The development server listens on port `5483` and stores runtime data in `./data` (set `SLITE_DATA_DIR` to override). Set `SLITE_SITE_TOKEN` in your environment or local `.env`, and never point development and production processes at the same data directory. Run `pnpm geoip` to download a local DB-IP City Lite database into `./data`.

SQLite uses Node's built-in `node:sqlite` module; DuckDB is a native module. Install dependencies for the target Node.js runtime, operating system, and architecture; do not copy host `node_modules` into Docker images.

```sh
pnpm build
pnpm types:check
pnpm locales:check
pnpm test --run
pnpm build:docs
```

## 📚 Documentation

- [Getting Started](https://docs.slite.cool/guide/getting-started)
- [Architecture](https://docs.slite.cool/guide/architecture)
- [Docker Deployment](https://docs.slite.cool/deployment/docker)
- [Configuration](https://docs.slite.cool/configuration)
- [Backups and Restore](https://docs.slite.cool/features/backups)
- [Import and Export](https://docs.slite.cool/features/import-export)
- [REST API](https://docs.slite.cool/api)

Build the documentation with `pnpm build:docs`, or serve it locally with `pnpm dev:docs`.

## 🤝 Contributing

Contributions are welcome through issues and pull requests at [miantiao-me/Slite](https://github.com/miantiao-me/Slite). Before opening a pull request, run:

```sh
pnpm types:check
pnpm locales:check
pnpm test --run
```

All participants are expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## 💖 Credits

1. [**Sink**](https://github.com/miantiao-me/Sink) — the Cloudflare-based sibling version of Slite.
2. [**Bklit UI**](https://github.com/bklit/bklit-ui)
3. [**React**](https://react.dev/), [**TanStack**](https://tanstack.com/), and [**Nitro**](https://v3.nitro.build/)
4. [**Drizzle ORM**](https://orm.drizzle.team/), [**DuckDB**](https://duckdb.org/), [**unstorage**](https://unstorage.unjs.io/), and Node.js `node:sqlite`
5. [**DB-IP**](https://db-ip.com/) for the City Lite database
6. [**shadcn/ui**](https://ui.shadcn.com/) and [**Tailwind CSS**](https://tailwindcss.com/)
7. [**xsai**](https://github.com/moeru-ai/xsai) for optional AI integration

## 📄 License

[AGPL-3.0-only](LICENSE) © [miantiao-me](https://github.com/miantiao-me)

## ☕ Sponsor

1. [Follow Me on X (Twitter)](https://404.li/x).
2. [Become a sponsor on GitHub](https://github.com/sponsors/miantiao-me).
