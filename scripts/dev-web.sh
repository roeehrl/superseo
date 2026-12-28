#!/usr/bin/env bash
# The front ends on this machine.
#   bash scripts/dev-web.sh app|admin                         the development server, with reload. It stays running
#   bash scripts/dev-web.sh app|admin --export [web|ios|android]   a production build in dist/<platform>
#   bash scripts/dev-web.sh app|admin --serve                 serves dist/web with the headers of production
# The main app is at http://localhost:8081 and the admin app at http://localhost:8082. PORT moves them.
# API is the address of the server they call: http://localhost:8080, and http://localhost:8090 for the admin
# app, where `scripts/dev-run.sh main|admin <database> --web` starts them. A web build holds no address: it reads
# /config.json, which the first and the third form answer from API. A phone build has API inside, and needs
# EXPO_PROJECT_ID, the id of the project at Expo, without which no phone gets an address for push.
# A browser takes a push where the server's key is known: WEBPUSH_PUBLIC_KEY for --serve, which is
# ${TMPDIR:-/tmp}/superseo-dev/<database>/vapid.public after scripts/dev-run.sh.
set -euo pipefail
which="${1:?app or admin}"
form="${2:-}"
root="$(cd "$(dirname "$0")/.." && pwd)"
case "$which" in
  app) port="${PORT:-8081}" api="${API:-http://localhost:8080}" ;;
  admin) port="${PORT:-8082}" api="${API:-http://localhost:8090}" ;;
  *) echo "The front ends are app and admin" >&2; exit 2 ;;
esac
cd "$root/apps/$which"

# Nothing is asked of Expo's servers, nothing is reported to them, and tsconfig.json stays as it is.
export EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 EXPO_NO_TYPESCRIPT_SETUP=1 EXPO_NO_GIT_STATUS=1

# The fonts have one home, packages/ui. An app serves them from its public folder, which git ignores.
# A folder that differs is replaced whole, by a name of its own: a build that reads it now finds every file.
fonts() {
  local from="$root/packages/ui/fonts/web" next="dist/.fonts-$$"
  [ -d "$from" ] || return 0
  if diff -rq "$from" public/fonts >/dev/null 2>&1; then return 0; fi
  mkdir -p dist
  rm -rf "$next"
  cp -R "$from" "$next"
  rm -rf public/fonts
  mv "$next" public/fonts
}

case "$form" in
  '')
    fonts
    SUPERSEO_API_ORIGIN="$api" exec pnpm exec expo start --web --port "$port"
    ;;
  --export)
    # All of it is one heavy command: another export may be reading what this one is about to write.
    if [ -z "${WITH_LOCK_HELD:-}" ]; then
      exec bash "$root/scripts/with-lock.sh" bash "$root/scripts/dev-web.sh" "$@"
    fi
    platform="${3:-web}"
    case "$platform" in web | ios | android) ;; *) echo "The platforms are web, ios and android" >&2; exit 2 ;; esac
    if [ "$which" = admin ] && [ "$platform" != web ]; then echo "The admin app runs on the web only" >&2; exit 2; fi
    fonts
    export CI=1 NODE_ENV=production
    if [ "$platform" = web ]; then unset SUPERSEO_API_ORIGIN SUPERSEO_EXPO_PROJECT_ID; else
      export SUPERSEO_API_ORIGIN="${API:?The address of the API that the phone app calls}"
      export SUPERSEO_EXPO_PROJECT_ID="${EXPO_PROJECT_ID:?The id of the project at Expo, which push needs}"
    fi
    # The end-to-end tests ask how old a build is, and it is as old as its start: a file that was saved while the
    # bundler ran may have been read before.
    rm -f "dist/$platform.began" "dist/$platform.read-at"
    mkdir -p dist
    touch "dist/$platform.began"
    pnpm exec expo export --platform "$platform" --output-dir "dist/$platform" --max-workers 2
    mv "dist/$platform.began" "dist/$platform.read-at"
    ;;
  --serve) exec node "$root/scripts/dev-web-serve.ts" "$which" "$port" "$api" ;;
  *) echo "Unknown: $form" >&2; exit 2 ;;
esac
