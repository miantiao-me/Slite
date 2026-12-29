# Slite Repository Guide

Self-hosted URL shortener with analytics running as a single Node.js 24+/Docker process (TanStack Start + React 19 + Nitro v3 + SQLite/DuckDB/unstorage/maxmind).

## Sibling versions

- Slite and [Sink](https://github.com/miantiao-me/Sink) are sibling versions of the same project; neither is legacy. Keep features, API contracts, and file layout compatible with Sink wherever practical—intended differences are limited to the local Node.js/Docker runtime and SQLite/memory/fs/DuckDB storage.

## Non-obvious constraints

- Write all documentation and code comments in English.
- Use Node.js >=24 and pnpm 12 (`package.json` is authoritative). Root tooling is unified via Vite+ (`vp`: Vite 8, Rolldown, Oxlint with `oxlint-tsgolint`, Oxfmt, Vitest 5). Do not add ESLint, Prettier, or standalone Vitest to the root package.
- Workspace scope: root is the Node.js/Docker app; `docs/` (`@slite/docs`, see `docs/AGENTS.md`) is a pnpm workspace package with its own `tsconfig.json`. Root `vp check` covers both packages. Vitest excludes `docs/`.
- Do not hand-edit `src/components/ui/**` (shadcn Base UI), `src/components/charts/**`, or `src/components/shimmering-text.tsx` (vendored Bklit UI primitives); all are excluded from Oxlint and Oxfmt.
- Read `DESIGN.md` before UI work (`src/styles/globals.css`, `src/components/ui/**`, and `src/components/charts/**` are authoritative). Do not invent undocumented tokens or override primitive chrome (radius, border, shadow, background, typography, padding, height, interaction states) in feature classes; build app-owned wrappers outside `src/components/ui/**` for recurring exceptions. Use `DropdownMenu` for action lists, `Popover` for anchored content, and `SidebarMenu`/`SidebarMenuItem`/`SidebarMenuButton` for sidebar nav. Run `npx @google/design.md lint DESIGN.md` after changing tokens or `DESIGN.md`.
- All imports in `src/`, `server/`, and `shared/` are explicit (zero framework auto-imports). Use `lucide-react` for Lucide icons and `@icons-pack/react-simple-icons` for brand icons.
- Application forms live in dedicated `*Form.tsx` components (`@tanstack/react-form` + Zod). Business dialogs live in dedicated `*Dialog.tsx` / `*Modal.tsx` components (`AlertDialog` for confirmations, `ResponsiveModal` for adaptive task flows); do not inline them in unrelated components.
- Locale JSON files live in `i18n/locales/<locale>/*.json` (declared in `i18n/config.json`, loaded in `src/lib/i18n.ts` with single-brace `{var}` interpolation). Group keys by owning product domain—never add cross-cutting `ux`, `ui`, or `messages` namespaces. Keep all 12 locales aligned on modules, keys, and placeholders, and run `pnpm locales:check` after edits.

## Test design

- Test observable behavior at the lowest layer that can verify it. Keep distinct boundary cases and use representative values for equivalent inputs.
- Keep shared behavior covered in both editions with matching test names and paths where practical. Reserve integration tests for cross-layer behavior and platform-specific guarantees.

## Commands & verification

```bash
pnpm install                              # runs build:map and simple-git-hooks
pnpm dev                                  # Vite+ dev server on :5483 (data in ./data)
pnpm build                                # production build (8 GB heap) -> .output/ (copies drizzle/)
pnpm preview                              # run built server: node .output/server/index.mjs
pnpm types:check                          # workspace fmt + lint (type-aware, deny warnings) + typecheck (`vp -C . check`)
pnpm lint:fix                             # auto-fix root Oxlint issues
pnpm fmt                                  # format root files with Oxfmt
pnpm locales:check                        # verify all 12 locale packs stay aligned
pnpm test --run                           # full root Vitest suite (non-watch)
pnpm test --run tests/api/link.spec.ts    # single test file
pnpm test --run -t 'creates new link'     # tests matching a name
pnpm test:layout                          # browser layout and dashboard workflows
pnpm check:docs                           # docs-only formatting, lint, and type checks
pnpm build:docs                           # static Fumadocs export to docs/dist/client
pnpm db:generate                          # Drizzle schema: server/database/schema.ts -> drizzle/
pnpm geoip                                # download DB-IP City Lite into ./data
docker compose up -d --build              # build and run one instance with persistent /data
```

- There is no validation CI workflow (only Docker publish); run `pnpm types:check`, `pnpm locales:check`, relevant tests, and docs checks locally before finishing.
- Pre-commit (`simple-git-hooks` + `lint-staged`) runs `vp lint --fix` and `vp fmt` on staged files only; it does not replace full checks.

## Architecture & gotchas

- `src/` (React 19 + TanStack Start/Router): `/` and `__root.tsx` are SSR-enabled (so `0-storage.ts` health gating and `SLITE_HOME_URL` redirects run before rendering `/`); `/dashboard/**` runs client-only (`ssr: false`), and `/dashboard` redirects to `/dashboard/links`. Use `@tanstack/react-query` + `apiFetch` (`src/lib/api.ts`) for server state and `zustand` (`src/stores/*`) for client-only state.
- `server/` (Nitro v3 + H3 v2, `node-server` preset): run strictly one process per persistent data directory (`SLITE_DATA_DIR`, default `/data`, `./data` in dev)—no clusters, replicas, or shared network filesystems. `shared/` owns cross-runtime Zod schemas, types, and utilities (`#shared/...`); never import `src/**` from `server/**`.
- Runtime env vars use `SLITE_*` with `NITRO_*` / `NUXT_PUBLIC_*` / `NUXT_*` fallbacks; public UI settings are served unauthenticated by `GET /api/config`.
- Storage: SQLite (`node:sqlite` + Drizzle 1.0 RC; `better-sqlite3` is explicitly excluded in `pnpm-workspace.yaml`) at `slite.sqlite` is the single authoritative store. The unstorage memory link cache (`server/services/link-store/cache.ts`) is process-local, rebuildable, and never authoritative—route link writes through `server/services/link-store/index.ts`. Uploaded images (`files/images`) and link JSON backups (`backups`) use unstorage fs. Local DuckDB (`analytics.duckdb`) backs analytics with optional `SLITE_ANALYTICS_RETENTION` pruning + `CHECKPOINT`. `maxmind` handles GeoIP (fail-open; DB-IP City Lite bundled in the default Docker image only, no time zones). Optional AI uses `xsai` (`SLITE_AI_BASE_URL` + `SLITE_AI_MODEL`, URL-only).
- `shared/schemas/link.ts` maintains separate create, edit, import, and stored contracts—preserve distinct validation and protected-password import/export.
- Middleware order in `server/middleware/` is load-bearing: `0-storage.ts` (storage initialization, readiness gate, and cleanup timers) -> `0.openapi.ts` (injects Zod JSON Schemas into `/_docs/openapi.json` because Nitro's `defineRouteMeta` is static-only) -> `1.redirect.ts` (public short-link resolution first) -> `2.auth.ts` (authenticates `/api/**` except public `GET /api/config` and `GET /api/location` via `SLITE_SITE_TOKEN` or JWKS-verified JWT in `SLITE_AUTH_MODE=jwt`, enforcing per-user ownership via `server/utils/ownership.ts` and `SLITE_ADMIN_EMAILS`). Unset `SLITE_SITE_TOKEN` generates a process-only random token (never logged/persisted).
- `/dashboard/realtime` is intentionally pseudo-live (10s polling + bounded client-side replay queue at ~1 event/sec on Bklit `GlobeChart`); do not replace it with SSE or WebSockets.
- OpenAPI docs are served at `/_docs/openapi.json`, `/_docs/scalar`, and `/_docs/swagger`.

## Database & Docker deployment

- Commit generated `drizzle/` migrations whenever `server/database/schema.ts` changes; `vite.config.ts` copies `drizzle/` into `.output/server/drizzle` on production build and SQLite applies migrations on startup.
- Docker uses Alpine 3.24 with the system Node.js 24 package and runs as non-root `USER 5483:5483` with production native deps (`@duckdb/node-api`, `undici`) built for the target OS/arch—never copy host `node_modules`. Keep host bind mounts outside the build context or excluded in `.dockerignore`, and never run `docker compose down -v`.
- Application backups are link JSON exports (daily, retaining 30 auto backups unless `SLITE_DISABLE_AUTO_BACKUP=true`) and exclude analytics and images; for full backups, stop the container (`docker compose stop`) before copying `/data`.

## Testing & generated artifacts

- Vitest runs sequentially (`fileParallelism: false`, `maxWorkers: 1`) against isolated temp directories (never `/data`). Use unique slugs and cleanup helpers; never mark state-sharing suites concurrent. Run `pnpm build` before tests that exercise `.output/server/index.mjs`.
- `pnpm install` regenerates `public/countries.geojson` (`build:map`); `pnpm build` regenerates `.output/` and `src/routeTree.gen.ts`. `pnpm build:testimonials` mutates tracked `src/data/testimonials.json` (network-dependent, randomized order); do not run casually.
