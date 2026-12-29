# Slite Documentation Site Guide

Static Fumadocs + TanStack Start documentation site (`@slite/docs`) deployed to Cloudflare Workers Static Assets (`slite-docs`).

## Commands & verification

```bash
pnpm dev:docs                                             # Fumadocs dev server on :4321
pnpm check:docs                                           # formatting, lint, and type checks
pnpm build:docs                                           # static prerender -> docs/dist/client
pnpm preview:docs                                         # preview static build
```

- Root `pnpm types:check` includes `docs/` through the shared Vite+ configuration. After documentation edits, run `pnpm check:docs` and `pnpm build:docs` to verify the site and its prerendered pages.

## Constraints & gotchas

- **Bilingual dot-suffix convention**: `src/lib/i18n.ts` configures `en` (default, hidden prefix) and `zh-CN` with `parser: 'dot'`. Every English page `content/docs/.../<name>.mdx` pairs with `<name>.zh-CN.mdx`, and `meta.json` pairs with `meta.zh-CN.json`; keep both locales in sync.
- **Isomorphic static source**: `src/lib/source.ts` intentionally rebuilds virtual files in `buildIsomorphicSource()` for browser bundles because the `fumadocs-mdx` macro leaves `docs.toFumadocsSource()` empty on the client. Do not simplify it away or pure static client navigation breaks.
- **Deployment & outputs**: `pnpm --filter @slite/docs deploy` publishes `docs/dist/client` directly to production (`slite-docs`)—treat as production-mutating. `docs/dist/`, `docs/.tanstack/`, and `docs/src/routeTree.gen.ts` are generated and gitignored.
