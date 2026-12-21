# Slite Documentation Site Guide

Static Fumadocs + TanStack Start documentation site (`@slite/docs`) deployed to Cloudflare Workers Static Assets (`slite-docs`).

## Commands & verification

```bash
pnpm dev:docs                                             # Fumadocs dev server on :4321
pnpm --filter @slite/docs exec tsc --noEmit               # typecheck (excluded from root types:check)
pnpm build:docs                                           # static prerender -> docs/dist/client
pnpm preview:docs                                         # preview static build
```

- Root `pnpm types:check`, Oxlint/Oxfmt, and Vitest exclude `docs/`, and `@slite/docs` has no lint or test scripts. After edits, run `pnpm --filter @slite/docs exec tsc --noEmit` and `pnpm build:docs` to verify prerendering.

## Constraints & gotchas

- **Bilingual dot-suffix convention**: `src/lib/i18n.ts` configures `en` (default, hidden prefix) and `zh-CN` with `parser: 'dot'`. Every English page `content/docs/.../<name>.mdx` pairs with `<name>.zh-CN.mdx`, and `meta.json` pairs with `meta.zh-CN.json`; keep both locales in sync.
- **Isomorphic static source**: `src/lib/source.ts` intentionally rebuilds virtual files in `buildIsomorphicSource()` for browser bundles because the `fumadocs-mdx` macro leaves `docs.toFumadocsSource()` empty on the client. Do not simplify it away or pure static client navigation breaks.
- **Deployment & outputs**: `pnpm --filter @slite/docs deploy` publishes `docs/dist/client` directly to production (`slite-docs`)—treat as production-mutating. `docs/dist/`, `docs/.tanstack/`, and `docs/src/routeTree.gen.ts` are generated and gitignored.
