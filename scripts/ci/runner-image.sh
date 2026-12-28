#!/usr/bin/env bash
# Builds a release of the runner for both kinds of machine and pushes it (chapter 24 section 11, chapter 25 section 6):
#
#   REGISTRY=<registry>/<name> bash scripts/ci/runner-image.sh <version> <commit>
#
# No machine takes it from here. The owner signs its digest with infra/runner/sign.sh, where the release key is, and
# publishes the signed release. A version that is there already is left as it is: a signed digest must not change.
set -euo pipefail
cd "$(dirname "$0")/../.."
version="${1:?A version, such as 1.4.0}" commit="${2:?A commit}"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "Not a version: $version" >&2; exit 2; }
[[ "$commit" =~ ^[0-9a-f]{40}$ ]] || { echo 'Name the whole commit' >&2; exit 2; }
: "${REGISTRY:?The registry and the name before /runner}"
image="${REGISTRY,,}/runner:$version" # a registry has no capitals
if docker buildx imagetools inspect "$image" >/dev/null 2>&1; then
  echo "$image is there already. Take the next version" >&2
  exit 1
fi
# It stays private as the others do, and a workflow does not create it (scripts/ci/images.sh).
bash scripts/ci/images.sh ours runner
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/source"
git archive "$commit" | tar --extract --directory "$work/source"
options=(--provenance=false)
[ -z "${BUILD_CA:-}" ] || options+=(--network host --secret "id=ca,src=$BUILD_CA")
if [ -n "${NIMERPAY_REPOSITORY_KEY:-}" ]; then # as in scripts/build-images.sh
  options+=(--secret "id=nimerpay,env=NIMERPAY_REPOSITORY_KEY")
elif [ -n "${NIMERPAY_REPOSITORY_KEY_FILE:-}" ]; then
  options+=(--secret "id=nimerpay,src=$NIMERPAY_REPOSITORY_KEY_FILE")
fi
docker buildx build --file "$work/source/services/broker/Dockerfile" --target runner "${options[@]}" \
  --platform "${PLATFORM:-linux/amd64,linux/arm64}" --build-arg "RELEASE=$version" --tag "$image" --push \
  --metadata-file "$work/built.json" "$work/source" >&2
digest="$(node -p 'JSON.parse(fs.readFileSync(process.argv[1], "utf8"))["containerimage.digest"]' "$work/built.json")"
[[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || { echo 'The image has no digest' >&2; exit 1; }
write_summary() {
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then cat >>"$GITHUB_STEP_SUMMARY"; else cat; fi
}
write_summary <<EOF
### The runner $version

\`${image%:*}@$digest\`

To release it, on the machine that has the release key: \`infra/runner/sign.sh sign $version $commit $digest\`
EOF
