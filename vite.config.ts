import { cp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'
import { defineConfig } from 'vite-plus'

const apiCorsEnabled = process.env.SLITE_API_CORS === 'true' || process.env.NUXT_API_CORS === 'true'

const SHARED_IGNORE_PATTERNS = [
  'docs/dist/**',
  'docs/.tanstack/**',
  'docs/.cloudflare/**',
  'docs/.source/**',
  'docs/public/**',
  'docs/src/routeTree.gen.ts',
  'drizzle/**',
  'data/**',
  'src/components/ui/**',
  'src/components/charts/**',
  'src/components/shimmering-text.tsx',
  'src/routeTree.gen.ts',
  '.output/**',
  '.nitro/**',
  '.tanstack/**',
  'public/**',
]

export default defineConfig({
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '#shared': fileURLToPath(new URL('./shared', import.meta.url)),
    },
  },
  environments: {
    ssr: {
      resolve: {
        noExternal: true,
      },
      optimizeDeps: {
        noDiscovery: false,
        include: [
          'react',
          'react-dom',
          'react-dom/server',
          'react-dom/server.edge',
          'react/jsx-runtime',
          'react/jsx-dev-runtime',
        ],
      },
    },
  },
  plugins: [
    tailwindcss(),
    tanstackStart(),
    nitro({
      preset: 'node-server',
      serverDir: 'server',
      compatibilityDate: '2026-07-13',
      alias: {
        '#shared': fileURLToPath(new URL('./shared', import.meta.url)),
      },
      rollupConfig: {
        // `node:sqlite` is built into Node.js 24; keep native DuckDB & undici external
        // so the Docker runtime provides them from production node_modules.
        external: ['node:sqlite', '@duckdb/node-api', '@duckdb/node-bindings', 'undici'],
      },
      // Bundle pure-JS server dependencies so the runtime image only needs
      // production dependencies (`@duckdb/node-api`, `undici`).
      noExternals: [
        '@modelcontextprotocol/server',
        '@xsai/generate-text',
        '@xsai/shared',
        '@xsai/shared-chat',
        'anymatch',
        'destr',
        'drizzle-orm',
        'es-toolkit',
        'intl-parse-accept-language',
        'jose',
        'kysely',
        'lru-cache',
        'maxmind',
        'mmdb-lib',
        'nanoid',
        'normalize-path',
        'ofetch',
        'picomatch',
        'tiny-lru',
        'ua-parser-js',
        'ufo',
        'unstorage',
        'zod',
      ],
      traceDeps: ['@duckdb/node-api*', '@duckdb/node-bindings*', 'undici'],
      // maxmind is CommonJS and requires `assert`; prefer default export so bundled maxmind works.
      commonJS: {
        requireReturnsDefault: (id: string) =>
          id === 'assert' || id === 'node:assert' ? 'preferred' : 'auto',
      },
      routeRules: {
        '/dashboard': {
          redirect: '/dashboard/links',
        },
        '/api/**': {
          cors: apiCorsEnabled,
        },
        '/_docs/**': {
          headers: { 'X-Robots-Tag': 'noindex, follow' },
        },
        '/countries.geojson': {
          headers: { 'Cache-Control': 'public, max-age=2592000, immutable' },
        },
      },
      experimental: {
        openAPI: true,
      },
      openAPI: {
        production: 'runtime',
        meta: {
          title: 'Slite API',
          description:
            'A Simple, Self-Hosted Link Shortener with Analytics.\n\n[Return to this instance](/) · [Read the documentation](https://docs.slite.cool/)',
        },
        route: '/_docs/openapi.json',
        ui: {
          scalar: {
            route: '/_docs/scalar',
          },
          swagger: {
            route: '/_docs/swagger',
          },
        },
      },
      hooks: {
        async compiled(nitroApp) {
          if (nitroApp.options.dev || nitroApp.options.preset === 'nitro-prerender') return
          const source = join(nitroApp.options.rootDir, 'drizzle')
          const target = join(nitroApp.options.output.serverDir, 'drizzle')
          await rm(target, { recursive: true, force: true })
          await cp(source, target, { recursive: true })
        },
      },
    }),
    viteReact(),
  ],
  lint: {
    ignorePatterns: SHARED_IGNORE_PATTERNS,
    plugins: ['react', 'promise', 'import', 'jsx-a11y', 'vitest'],
    categories: {
      correctness: 'error',
    },
    rules: {
      'import/no-cycle': 'error',
      'typescript/return-await': 'error',
      'vitest/valid-expect': ['error', { maxArgs: 2 }],
      'vitest/require-mock-type-parameters': 'off',
    },
    options: {
      typeAware: true,
      typeCheck: true,
      denyWarnings: true,
      reportUnusedDisableDirectives: 'error',
    },
  },
  fmt: {
    ignorePatterns: SHARED_IGNORE_PATTERNS,
    singleQuote: true,
    semi: false,
    sortImports: true,
    sortTailwindcss: {
      stylesheet: './src/styles/globals.css',
    },
    overrides: [
      {
        files: ['docs/**'],
        options: {
          sortTailwindcss: {
            stylesheet: './docs/src/styles/app.css',
          },
        },
      },
    ],
  },
})
