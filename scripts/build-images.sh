#!/usr/bin/env bash
# Builds the three images of the platform (chapter 25 section 6): app, broker and web.
#
#   bash scripts/build-images.sh [app] [broker] [web]              from the files as they are, as release `development`
#   REGISTRY=<registry>/<name> bash scripts/build-images.sh --release <commit> --push
#
# A release is built from the files of that commit and from nothing that lies beside them. It is named by the whole
# commit, and pushed to $REGISTRY/app, $REGISTRY/broker and $REGISTRY/web. Then this prints the digests, as the
# lines of the file .env that infra/compose.yml reads: an image is started by its digest and never by a tag.
#
# PLATFORM is what the server runs on, linux/amd64 or linux/arm64: this machine's own without it. BUILD_CA=<file> names
# the certificate of a proxy that the builder is behind. One package is in a private repository, so a build needs
# NIMERPAY_REPOSITORY_KEY_FILE=<file> or NIMERPAY_REPOSITORY_KEY (scripts/private-packages.sh). It gets it as a secret, which
# is in no layer. The images app and broker hold that package, so they are pushed only where nobody else can read them.
# The runner has a version of its own, and is built as
# services/broker/README.md says.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
registry="${REGISTRY:-superseo}"
release=development
push=no
names=()
while [ "$#" -gt 0 ]; do
  case "$1" in
    --release) release="$(git -C "$root" rev-parse --verify "${2:?A commit}^{commit}")"; shift 2 ;;
    --push) push=yes; shift ;;
    app | broker | web) names+=("$1"); shift ;;
    *) echo "Unknown: $1. The images are app, broker and web" >&2; exit 2 ;;
  esac
done
[ "${#names[@]}" -gt 0 ] || names=(app broker web)
if [ "$push" = yes ] && [ "$release" = development ]; then
  echo 'Only a release is pushed: --release <commit>' >&2
  exit 2
fi
if [ "$push" = yes ] && [ -z "${REGISTRY:-}" ]; then echo 'Set REGISTRY to push' >&2; exit 2; fi

scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
source="$root"
if [ "$release" != development ]; then
  source="$scratch/source"
  mkdir "$source"
  git -C "$root" archive "$release" | tar --extract --directory "$source"
fi

options=(--provenance=false --build-arg "RELEASE=$release")
[ -z "${PLATFORM:-}" ] || options+=(--platform "$PLATFORM")
[ -z "${BUILD_CA:-}" ] || options+=(--network host --secret "id=ca,src=$BUILD_CA")
if [ -n "${NIMERPAY_REPOSITORY_KEY:-}" ]; then
  options+=(--secret "id=nimerpay,env=NIMERPAY_REPOSITORY_KEY")
elif [ -n "${NIMERPAY_REPOSITORY_KEY_FILE:-}" ]; then
  options+=(--secret "id=nimerpay,src=$NIMERPAY_REPOSITORY_KEY_FILE")
fi
if [ "$push" = yes ]; then options+=(--push); else options+=(--load); fi

for name in "${names[@]}"; do
  case "$name" in
    broker) file=services/broker/Dockerfile; target=(--target broker) ;;
    *) file="infra/images/$name/Dockerfile"; target=() ;;
  esac
  echo "Building $registry/$name:$release" >&2
  docker buildx build --file "$source/$file" "${target[@]}" "${options[@]}" --tag "$registry/$name:$release" \
    --metadata-file "$scratch/$name.json" "$source" >&2
done
for name in "${names[@]}"; do
  digest="$(node -p 'JSON.parse(fs.readFileSync(process.argv[1], "utf8"))["containerimage.digest"]' "$scratch/$name.json")"
  [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || { echo "$name has no digest" >&2; exit 1; }
  echo "$(tr '[:lower:]' '[:upper:]' <<<"$name")_DIGEST=$digest"
done
