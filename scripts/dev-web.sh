#!/usr/bin/env bash
# The front ends on this machine.
#   bash scripts/dev-web.sh app|admin                         the development server, with reload. It stays running
#   bash scripts/dev-web.sh app|admin --export [web|ios|android]   a production build in dist/<platform>
#   bash scripts/dev-web.sh app|admin --serve                 serves dist/web with the headers of production
# The main app is at http://localhost:8081 and the admin app at http://localhost:8082. PORT moves them.
# API is the address of the server they call: http://localhost:8080, and http://localhost:8090 for the admin
# app, where `scripts/dev-run.sh main|admin <database> --web` starts them. A web build holds no address: it reads
# /config.json, which the first and the third form answer from API. A phone build has API inside.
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
fonts() {
  rm -rf public/fonts
  if [ -d "$root/packages/ui/fonts/web" ]; then cp -R "$root/packages/ui/fonts/web" public/fonts; fi
}

case "$form" in
  '')
    fonts
    SUPERSEO_API_ORIGIN="$api" exec pnpm exec expo start --web --port "$port"
    ;;
  --export)
    platform="${3:-web}"
    case "$platform" in web | ios | android) ;; *) echo "The platforms are web, ios and android" >&2; exit 2 ;; esac
    if [ "$which" = admin ] && [ "$platform" != web ]; then echo "The admin app runs on the web only" >&2; exit 2; fi
    fonts
    export CI=1 NODE_ENV=production
    if [ "$platform" = web ]; then unset SUPERSEO_API_ORIGIN; else
      export SUPERSEO_API_ORIGIN="${API:?The address of the API that the phone app calls}"
    fi
    exec bash "$root/scripts/with-lock.sh" \
      pnpm exec expo export --platform "$platform" --output-dir "dist/$platform" --max-workers 2
    ;;
  --serve) exec node "$root/scripts/dev-web-serve.ts" "$which" "$port" "$api" ;;
  *) echo "Unknown: $form" >&2; exit 2 ;;
esac
