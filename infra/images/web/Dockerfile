# superseo/web (25 sections 2 and 6): Caddy, with the web builds of both apps as static files. A build holds no address,
# so one image serves every installation: /config.json, which Caddy answers, says where the API is.
#
#   bash scripts/build-images.sh web
ARG NODE_IMAGE=node:22-trixie-slim@sha256:45721e27b64d8e502e2f73c1662ecc4ec1e21da6c750402cbff7b508b4e42298
ARG CADDY_BUILDER=caddy:2.11.9-builder-alpine@sha256:9b3b78b3c3217d80a9c3b1ed0bef225f88a08b13b6ab49d2acb9c25236ce2d8b
ARG CADDY_IMAGE=caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0

FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS apps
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
  && pnpm install --frozen-lockfile --store-dir /pnpm --filter '@superseo/app...' --filter '@superseo/admin...'
# The builder runs nothing beside it: the lock of a shared machine is not needed in here.
ENV WITH_LOCK_HELD=1
RUN bash scripts/dev-web.sh app --export web && bash scripts/dev-web.sh admin --export web \
  && test -s apps/app/dist/web/index.html && test -s apps/admin/dist/web/index.html \
  && find apps/app/dist/web apps/admin/dist/web -name '*.map' -delete \
  && chmod -R u=rwX,go=rX apps/app/dist/web apps/admin/dist/web

# Caddy's own build has no module for a DNS host. No right is put on the file: a container that may gain none cannot
# start a program that has one, and Caddy listens above 1024 here.
FROM --platform=$BUILDPLATFORM ${CADDY_BUILDER} AS caddy
ARG TARGETOS TARGETARCH
RUN --mount=type=secret,id=ca,target=/run/secrets/ca --mount=type=cache,id=superseo-go,target=/go/pkg/mod \
  if [ -f /run/secrets/ca ]; then export SSL_CERT_FILE=/run/secrets/ca; fi; \
  XCADDY_SETCAP=0 GOOS=$TARGETOS GOARCH=$TARGETARCH xcaddy build v2.11.9 \
    --with github.com/caddy-dns/cloudflare@v0.2.4 --output /caddy

FROM ${CADDY_IMAGE}
RUN apk add --no-cache jq \
  && rm -f /usr/bin/caddy && rm -rf /usr/share/caddy /etc/caddy/Caddyfile \
  && addgroup -g 10001 superseo && adduser -D -H -u 10001 -G superseo -h /tmp superseo \
  && chown -R 10001:10001 /data /config && chmod 0700 /data /config
COPY --from=caddy /caddy /usr/bin/caddy
COPY --from=apps /source/apps/app/dist/web /srv/app
COPY --from=apps /source/apps/admin/dist/web /srv/admin
COPY infra/Caddyfile /etc/caddy/Caddyfile
COPY infra/web/web.caddy /etc/caddy/web/web.caddy
COPY infra/images/web/entry.sh /usr/local/bin/entry
ARG RELEASE=development
ENV RELEASE=${RELEASE}
LABEL org.opencontainers.image.revision=${RELEASE}
USER 10001:10001
# The names stand for any installation here. The real ones come when it starts.
# XDG_* keeps the build-time check from creating a local CA under /data/caddy, and any temporary files are removed in
# the same layer so no private key can ever be baked into the image.
RUN APP_ORIGIN=https://app.example API_ORIGIN=https://api.app.example RUNNER_ORIGIN=https://runner.app.example \
  ADMIN_ORIGIN=https://admin.app.example ADMIN_API_ORIGIN=https://admin-api.app.example \
  R2_ACCOUNT=example PRIVATE_NETWORK=private_ranges WEBPUSH_PUBLIC_KEY=invented \
  XDG_DATA_HOME=/tmp/caddy-check/data XDG_CONFIG_HOME=/tmp/caddy-check/config \
  entry check \
  && rm -rf /tmp/caddy-check /tmp/caddy.json /data/caddy /config/caddy \
  && test -z "$(find /data /config /tmp /etc/caddy -name '*.key' 2>/dev/null)"
ENTRYPOINT ["entry"]
CMD ["run"]
