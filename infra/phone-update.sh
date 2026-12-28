#!/usr/bin/env bash
# Publishes an over-the-air JavaScript update for the phone app via EAS Update.
#
#   infra/phone-update.sh [--channel production|preview] --message "<text>"
#   infra/phone-update.sh [--channel production|preview] [--message "<text>"] --dry-run
#
# Required environment variables:
#   SUPERSEO_API_ORIGIN       HTTPS API origin without trailing slash or userinfo (e.g. https://api.example.com)
#   SUPERSEO_EXPO_PROJECT_ID  Expo project UUID
set -euo pipefail

usage() {
  sed -n '2,9s/^# \{0,1\}//p' "$0" >&2
}

fail() {
  printf '%s\n' "$1" >&2
  exit 1
}

root="$(cd "$(dirname "$0")/.." && pwd)"
channel="production"
message=""
dry_run=false

while [ "$#" -gt 0 ]; do
  case "$1" in
    --channel)
      [ "$#" -ge 2 ] || { echo "Missing value for --channel" >&2; usage; exit 2; }
      channel="$2"
      shift 2
      ;;
    --channel=*)
      channel="${1#--channel=}"
      shift
      ;;
    --message)
      [ "$#" -ge 2 ] || { echo "Missing value for --message" >&2; usage; exit 2; }
      message="$2"
      shift 2
      ;;
    --message=*)
      message="${1#--message=}"
      shift
      ;;
    --dry-run)
      dry_run=true
      shift
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      printf 'Unknown argument: %s\n' "$1" >&2
      usage
      exit 2
      ;;
  esac
done

case "$channel" in
  production | preview) ;;
  *)
    echo "Invalid --channel '$channel': expected 'production' or 'preview'." >&2
    exit 2
    ;;
esac

if [ -z "$message" ]; then
  if [ "$dry_run" = true ]; then
    message="Dry run verification ($channel)"
  else
    echo "Missing required --message <text> (optional only with --dry-run)." >&2
    exit 2
  fi
fi

api_origin="${SUPERSEO_API_ORIGIN:-}"
if [ -z "$api_origin" ]; then
  fail "SUPERSEO_API_ORIGIN is required (expected https://<host> without trailing slash or userinfo)."
fi
if [[ "$api_origin" != https://* ]]; then
  fail "SUPERSEO_API_ORIGIN must start with https:// (got: $api_origin)."
fi
if [[ "$api_origin" == */ ]]; then
  fail "SUPERSEO_API_ORIGIN must not have a trailing slash (got: $api_origin)."
fi
authority="${api_origin#https://}"
authority_only="${authority%%[/?#]*}"
if [ -z "$authority_only" ]; then
  fail "SUPERSEO_API_ORIGIN must include a host after https://."
fi
if [[ "$authority_only" == *@* ]]; then
  fail "SUPERSEO_API_ORIGIN must not contain userinfo (got: $api_origin)."
fi
if [[ ! "$api_origin" =~ ^https://[^/@[:space:]?#]+$ ]]; then
  fail "SUPERSEO_API_ORIGIN must be a bare HTTPS origin with no path, query, fragment, or whitespace (got: $api_origin)."
fi

project_id="${SUPERSEO_EXPO_PROJECT_ID:-}"
uuid_re='^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
if [ -z "$project_id" ]; then
  fail "SUPERSEO_EXPO_PROJECT_ID is required (expected a UUID)."
fi
if [[ ! "$project_id" =~ $uuid_re ]]; then
  fail "SUPERSEO_EXPO_PROJECT_ID must be a valid UUID (got: $project_id)."
fi

export SUPERSEO_API_ORIGIN="$api_origin"
export SUPERSEO_EXPO_PROJECT_ID="$project_id"

cd "$root"

if [ "$dry_run" = true ]; then
  echo "Dry run: exporting iOS and Android Metro JS bundles..."
  API="$SUPERSEO_API_ORIGIN" EXPO_PROJECT_ID="$SUPERSEO_EXPO_PROJECT_ID" bash scripts/dev-web.sh app --export ios
  API="$SUPERSEO_API_ORIGIN" EXPO_PROJECT_ID="$SUPERSEO_EXPO_PROJECT_ID" bash scripts/dev-web.sh app --export android
  printf 'Dry run succeeded. Would run:\n'
  printf 'SUPERSEO_API_ORIGIN=%q SUPERSEO_EXPO_PROJECT_ID=%q pnpm --filter @superseo/app exec eas update --channel %q --message %q --non-interactive\n' \
    "$SUPERSEO_API_ORIGIN" "$SUPERSEO_EXPO_PROJECT_ID" "$channel" "$message"
  exit 0
fi

if ! command -v git >/dev/null 2>&1; then
  fail "git is required to verify a clean working tree."
fi
if [ -n "$(git status --porcelain)" ]; then
  fail "Git working tree is not clean. Commit or clean changes before publishing an OTA update (or pass --dry-run)."
fi

if ! command -v pnpm >/dev/null 2>&1; then
  fail "pnpm is required to run EAS Update."
fi
if ! pnpm --filter @superseo/app exec eas --version >/dev/null 2>&1; then
  fail "eas CLI is not available. Install it (for example: npm install -g eas-cli@28.5.0) and retry."
fi
if ! pnpm --filter @superseo/app exec eas whoami >/dev/null 2>&1; then
  fail "EAS login check failed. Run 'eas login' (or set EXPO_TOKEN) and verify network access before retrying."
fi

exec pnpm --filter @superseo/app exec eas update --channel "$channel" --message "$message" --non-interactive
