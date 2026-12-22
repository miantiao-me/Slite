# syntax=docker/dockerfile:1

FROM alpine:3.24 AS base
RUN apk add --no-cache "nodejs~24" icu-data-full tzdata

# ---------------------------------------------------------------------------
# GeoIP stage: download the public DB-IP City Lite database. This stage never
# receives build secrets; see scripts/download-dbip.mjs for download,
# validation, and attribution generation.
# ---------------------------------------------------------------------------
FROM base AS geoip
# Optional YYYY-MM pin; without it the script tries the current month first and
# falls back to the previous month.
ARG DBIP_VERSION=
COPY scripts/download-dbip.mjs /download-dbip.mjs
RUN DBIP_VERSION="${DBIP_VERSION}" node /download-dbip.mjs

# ---------------------------------------------------------------------------
# Nitro traces DuckDB and undici into .output/server/node_modules on the target platform.
# ---------------------------------------------------------------------------
FROM base AS build
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH
RUN apk add --no-cache npm binutils && npm install --global pnpm@12.30.1
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm build
RUN strip --strip-unneeded .output/server/node_modules/@duckdb/node-bindings-linux-*-musl/libduckdb.so

FROM base AS no-geoip
RUN install -d -m 0755 -o 5483 -g 5483 /data
ENTRYPOINT ["/usr/bin/node"]

LABEL org.opencontainers.image.title="Slite" \
      org.opencontainers.image.description="A Simple, Self-Hosted Link Shortener with Analytics." \
      org.opencontainers.image.source="https://github.com/miantiao-me/Slite" \
      org.opencontainers.image.licenses="AGPL-3.0-only"

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=5483 \
    SLITE_DATA_DIR=/data
WORKDIR /app

COPY --from=build --chown=5483:5483 /app/.output ./.output

USER 5483:5483
VOLUME ["/data"]
EXPOSE 5483

# Shell-free healthcheck: any 2xx-3xx response from `/` counts as healthy, and
# redirects (for example SLITE_HOME_URL / NUXT_HOME_URL) are never followed.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["/usr/bin/node", "--input-type=module", "-e", "const response = await fetch(`http://127.0.0.1:${process.env.PORT || 5483}/`, { redirect: 'manual' }); process.exit(response.status >= 200 && response.status < 400 ? 0 : 1);"]

CMD ["/app/.output/server/index.mjs"]

# Keep the bundled database in the default image only.
FROM no-geoip AS runtime
COPY --from=geoip --chown=5483:5483 /geoip ./geoip
