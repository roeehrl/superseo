# superseo/app (25 sections 2 and 6): the API, the admin API, the worker and the commands that run once. One image,
# and the word after it says what runs: api, admin, worker, migrate, backup or ops.
#
#   bash scripts/build-images.sh app
ARG NODE_IMAGE=node:22-trixie-slim@sha256:45721e27b64d8e502e2f73c1662ecc4ec1e21da6c750402cbff7b508b4e42298
# The database of infra/compose.yml: the programs that make and read a backup are those of the server itself.
ARG POSTGRES_IMAGE=pgvector/pgvector:0.8.7-pg16-trixie@sha256:c28c0b700f3f1b5eec14082b31ad6e7c8a566d14386323609c615315e7c0ffc8

FROM ${POSTGRES_IMAGE} AS postgres

# No program loads a package with a binary of its own, so what the machine that builds installs runs on any other.
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS source
# git and ssh fetch the one package that is in a private repository.
RUN apt-get update \
  && apt-get install --yes --no-install-recommends ca-certificates git openssh-client \
  && rm -rf /var/lib/apt/lists/*
# A builder behind a proxy with its own certificate names it: --secret id=ca,src=<file>. No layer keeps it.
RUN --mount=type=secret,id=ca,target=/run/secrets/ca \
  if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; \
  npm install --global --no-fund --no-audit pnpm@10.28.0
WORKDIR /app
COPY . .
# The key for that repository is a secret of the build too, --secret id=nimerpay,src=<file>, which scripts/build-images.sh
# gives. It is in no layer, no history and no cache, and neither is the store of pnpm, which holds the clone.
# Node runs the source itself, so nothing is compiled here.
RUN --mount=type=secret,id=ca,target=/run/secrets/ca --mount=type=secret,id=nimerpay,target=/run/secrets/nimerpay \
  --mount=type=cache,id=superseo-pnpm,target=/pnpm \
  if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca GIT_SSL_CAINFO=/run/secrets/ca; fi; \
  if [ -f /run/secrets/nimerpay ]; then export NIMERPAY_REPOSITORY_KEY_FILE=/run/secrets/nimerpay; fi; \
  . scripts/private-packages.sh \
  && rm -rf apps services/broker scripts CLAUDE.md README.md biome.json turbo.json vitest.config.ts \
  && pnpm install --prod --frozen-lockfile --store-dir /pnpm \
    --filter '@superseo/api...' --filter '@superseo/worker...' --filter '@superseo/db...' \
  && chmod -R u=rwX,go=rX /app

FROM ${NODE_IMAGE}
# ffmpeg and ffprobe read the demo videos that a check looks at. age encrypts backups. The libraries after them are those of pg_dump.
RUN apt-get update \
  && apt-get install --yes --no-install-recommends age=1.2.1-* ca-certificates ffmpeg libpq5 liblz4-1 libzstd1 \
  && rm -rf /var/lib/apt/lists/* /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx \
    /usr/local/bin/corepack /opt/yarn-*
COPY --from=postgres /usr/lib/postgresql/16/bin/pg_dump /usr/lib/postgresql/16/bin/pg_restore \
  /usr/lib/postgresql/16/bin/pg_basebackup /usr/local/bin/
RUN groupadd --gid 10001 superseo && useradd --uid 10001 --gid 10001 --no-create-home --home-dir /tmp superseo \
  && mkdir -p /var/tmp/backup && chown 10001:10001 /var/tmp/backup && chmod 0700 /var/tmp/backup \
  && age --version && ffprobe -version >/dev/null && pg_dump --version && pg_restore --version \
  && pg_basebackup --version
COPY --from=source /app /app
WORKDIR /app
ARG RELEASE=development
ENV NODE_ENV=production RELEASE=${RELEASE}
LABEL org.opencontainers.image.revision=${RELEASE}
USER 10001:10001
ENTRYPOINT ["/app/infra/images/app/entry.sh"]
CMD ["help"]
