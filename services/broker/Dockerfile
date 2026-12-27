# syntax=docker/dockerfile:1
# The two images of the browser side (25 section 3), built from the root of the repository:
#
#   docker build -f services/broker/Dockerfile --target broker --build-arg RELEASE=<release> -t <name> .
#   docker build -f services/broker/Dockerfile --target runner --build-arg RELEASE=<version> -t <name> .
#
# Both run a browser inside a jail of namespaces, which a container is not allowed by itself. They need the profile
# infra/runner/seccomp.json and `systempaths=unconfined`, and no privilege: infra/runner/compose.yml is the example.
ARG NODE_IMAGE=node:22-trixie-slim@sha256:45721e27b64d8e502e2f73c1662ecc4ec1e21da6c750402cbff7b508b4e42298

# The programs are JavaScript, so they are made on the machine that builds, whatever it builds for.
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS programs
# git and ssh fetch the one package that is in a private repository.
RUN apt-get update \
  && apt-get install --yes --no-install-recommends ca-certificates git openssh-client \
  && rm -rf /var/lib/apt/lists/*
# A builder behind a proxy with its own certificate names it: --secret id=ca,src=<file>. No layer keeps it.
RUN --mount=type=secret,id=ca,target=/run/secrets/ca \
  if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; \
  npm install --global --no-fund --no-audit pnpm@10.28.0
WORKDIR /source
COPY . .
# The key for that repository is a secret of the build too, --secret id=nimerpay,src=<file>, which scripts/build-images.sh
# gives. It is in no layer, no history and no cache, and neither is the store of pnpm, which holds the clone.
RUN --mount=type=secret,id=ca,target=/run/secrets/ca --mount=type=secret,id=nimerpay,target=/run/secrets/nimerpay \
  --mount=type=cache,id=superseo-pnpm,target=/pnpm \
  if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca GIT_SSL_CAINFO=/run/secrets/ca; fi; \
  if [ -f /run/secrets/nimerpay ]; then export NIMERPAY_REPOSITORY_KEY_FILE=/run/secrets/nimerpay; fi; \
  . scripts/private-packages.sh \
  && pnpm install --frozen-lockfile --store-dir /pnpm --filter '@superseo/broker...' && pnpm --filter @superseo/broker bundle

FROM ${NODE_IMAGE} AS machine
RUN apt-get update \
  && apt-get install --yes --no-install-recommends \
    bubblewrap ca-certificates chromium ffmpeg fonts-liberation fonts-noto-color-emoji fonts-noto-core \
    libnss3 tar xauth xvfb \
  && rm -rf /var/lib/apt/lists/* /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx \
    /usr/local/bin/corepack /opt/yarn-*
RUN groupadd --gid 10001 superseo && useradd --uid 10001 --gid 10001 --no-create-home --home-dir /tmp superseo
WORKDIR /app
ARG RELEASE=development
ENV NODE_ENV=production RELEASE=${RELEASE}
LABEL dev.superseo.release=${RELEASE}

FROM machine AS broker
COPY --from=programs /source/services/broker/dist/broker.js /source/services/broker/dist/broker.js.map ./
RUN install -d -o 10001 -g 10001 -m 0700 /profiles
VOLUME /profiles
USER 10001:10001
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT ?? 8080}/healthz`).then((answer) => process.exit(answer.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "--enable-source-maps", "broker.js"]

FROM machine AS runner
COPY --from=programs /source/services/broker/dist/runner.js /source/services/broker/dist/runner.js.map ./
# What the updater on the machine takes out of an image it has checked.
COPY infra/runner/compose.yml infra/runner/seccomp.json infra/runner/superseo-runner /opt/superseo-runner/
COPY infra/runner/keys /opt/superseo-runner/keys
RUN [ "$RELEASE" = development ] || ls /opt/superseo-runner/keys/*.pem >/dev/null \
  || { echo "A release needs a public key in infra/runner/keys: infra/runner/sign.sh new-key <id>" >&2; exit 1; }
RUN install -d -o 10001 -g 10001 -m 0700 /keys /data
VOLUME /keys /data
USER 10001:10001
HEALTHCHECK --interval=10s --timeout=5s --start-period=90s --retries=6 CMD ["node", "runner.js", "health"]
CMD ["node", "--enable-source-maps", "runner.js"]
