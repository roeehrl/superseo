#!/usr/bin/env bash
# From a merge to the images that infra/deploy.sh can take (chapter 25 section 6, chapter 26 section 16).
#
#   REGISTRY=<registry>/<name> bash scripts/ci/images.sh build <commit>      builds them once, and pushes them as unchecked
#   REGISTRY=... bash scripts/ci/images.sh check                             runs the whole stack from those digests
#   REGISTRY=... bash scripts/ci/images.sh publish <commit>                  gives the same digests their names
#   REGISTRY=... bash scripts/ci/images.sh clean                             drops the unchecked images but the newest 10
#   REGISTRY=... bash scripts/ci/images.sh prepare                           the image store of Docker. Only on GitHub
#   REGISTRY=... bash scripts/ci/images.sh private                           creates every package, empty and private: once, by the owner
#   REGISTRY=... bash scripts/ci/images.sh ours <package> ...                stops where one of them is not such a package
#
# `check` and `publish` read APP_DIGEST, BROKER_DIGEST and WEB_DIGEST, which `build` puts out. What was checked is what
# is published: nothing is built a second time. Until `publish`, $REGISTRY/app:<commit> does not exist, and a deploy
# of the commit is refused with "Did the build of this commit pass?".
#
# `build` needs NIMERPAY_REPOSITORY_KEY (scripts/build-images.sh). It stops where a package was not made with
# `private`, or where everybody can read one.
# BUILD_CACHE=registry keeps the layers beside the unchecked images. PLATFORM is that of the server, linux/amd64 without it.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${REGISTRY:?The registry and the name before /app}"
REGISTRY="${REGISTRY,,}" # a registry has no capitals
names=(app broker web)
export PLATFORM="${PLATFORM:-linux/amd64}"
unchecked="$REGISTRY/unchecked"
summarize() {
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then cat >>"$GITHUB_STEP_SUMMARY"; else cat; fi
}
fail() { echo "$*" >&2; exit 1; }
commit() {
  [[ "${1:-}" =~ ^[0-9a-f]{40}$ ]] || fail 'Name the whole commit'
  echo "$1"
}
digest_of() { # <app|broker|web>
  local name
  name="$(tr '[:lower:]' '[:upper:]' <<<"$1")_DIGEST"
  [[ "${!name:-}" =~ ^sha256:[0-9a-f]{64}$ ]] || fail "$name holds no digest"
  echo "${!name}"
}

# The image app, and the cached layers of all three, hold a package from a private repository (private-packages.sh), so nothing
# is pushed to where everybody can read it. A package that a workflow creates with the token of its own run takes over that the
# repository is public, and what was public once cannot be made private. So the owner creates every package beforehand, with
# `private`, and it gets a tag that says so. Nothing is pushed to a package without that tag. Whether it is public is asked
# as a stranger would ask: GitHub's registry lets one read a public package, and refuses one that is private or is not there.
mark=private
every=("${names[@]}" "${names[@]/#/unchecked/}" runner)
known() { local one; for one in "${every[@]}"; do [ "$one" != "$1" ] || return 0; done; return 1; }
no_stranger() { # <package>
  if [[ "$REGISTRY" != ghcr.io/* ]]; then
    [ "${ALLOW_NON_GHCR_PRIVATE_REGISTRY:-}" = "1" ] && return 0
    fail "Refusing non-GHCR registry $REGISTRY without ALLOW_NON_GHCR_PRIVATE_REGISTRY=1 confirming its packages and build caches are private."
  fi
  local answer
  answer="$(curl --silent --show-error --retry 3 --output /dev/null --write-out '%{http_code}' \
    "https://ghcr.io/token?service=ghcr.io&scope=repository:${REGISTRY#ghcr.io/}/$1:pull")" || true
  case "$answer" in
    401 | 403 | 404) ;;
    200)
      fail "Everybody can read the package $REGISTRY/$1, and GitHub cannot make it private again. Delete it now: at GitHub," \
        'under Packages, its settings, Delete this package. If an image was in it, infra/runbooks/secret-leaked.md says what' \
        'that means. Then create it anew with: bash scripts/ci/images.sh private'
      ;;
    *) fail "ghcr.io did not say whether $REGISTRY/$1 is private: $answer" ;;
  esac
}
only_ours() { # <package> ...
  if [[ "$REGISTRY" != ghcr.io/* ]]; then
    [ "${ALLOW_NON_GHCR_PRIVATE_REGISTRY:-}" = "1" ] && return 0
    fail "Refusing non-GHCR registry $REGISTRY without ALLOW_NON_GHCR_PRIVATE_REGISTRY=1 confirming its packages and build caches are private."
  fi
  local package found
  for package in "$@"; do
    no_stranger "$package"
    found="$(docker buildx imagetools inspect "$REGISTRY/$package:$mark" 2>&1)" || fail "$found
The package $REGISTRY/$package was not created as a private one, or this sign-in cannot read it, so nothing is pushed.
infra/FIRST-SETUP.md, part 5, says how the packages are created, with: bash scripts/ci/images.sh private"
  done
}

# The local stack has an environment of its own, and Compose would take ours before it.
stack() { env -u REGISTRY -u APP_DIGEST -u BROKER_DIGEST -u WEB_DIGEST bash infra/images/local.sh "$@"; }

case "${1:-}" in
  prepare)
    [ "${GITHUB_ACTIONS:-}" = true ] || fail 'This changes Docker on the machine. It is for a machine of GitHub'
    # The local stack names an image by the digest that the registry has too, and only this store keeps it.
    file=/etc/docker/daemon.json
    old="$(sudo cat "$file" 2>/dev/null || echo '{}')"
    jq '.features["containerd-snapshotter"] = true' <<<"${old:-"{}"}" | sudo tee "$file" >/dev/null
    sudo systemctl restart docker
    [[ "$(docker info --format '{{json .DriverStatus}}')" = *containerd* ]] || fail 'Docker did not take its new image store'
    ;;
  build)
    commit="$(commit "${2:-}")"
    only_ours "${names[@]}" "${names[@]/#/unchecked/}"
    if [ "${BUILD_CACHE:-}" = registry ]; then
      # The same builds as the ones below, only into the builder: those then find each layer there.
      context="$(mktemp -d)"
      trap 'rm -rf "$context"' EXIT
      git archive "$commit" | tar --extract --directory "$context"
      secrets=()
      [ -z "${BUILD_CA:-}" ] || secrets=(--network host --secret "id=ca,src=$BUILD_CA")
      if [ -n "${NIMERPAY_REPOSITORY_KEY:-}" ]; then
        secrets+=(--secret "id=nimerpay,env=NIMERPAY_REPOSITORY_KEY")
      elif [ -n "${NIMERPAY_REPOSITORY_KEY_FILE:-}" ]; then
        secrets+=(--secret "id=nimerpay,src=$NIMERPAY_REPOSITORY_KEY_FILE")
      fi
      for name in "${names[@]}"; do
        case "$name" in
          broker) of=(--file "$context/services/broker/Dockerfile" --target broker) ;;
          *) of=(--file "$context/infra/images/$name/Dockerfile") ;;
        esac
        docker buildx build "${of[@]}" --platform "$PLATFORM" --provenance=false --build-arg "RELEASE=$commit" \
          --cache-from "type=registry,ref=$unchecked/$name:cache" "${secrets[@]}" \
          --cache-to "type=registry,ref=$unchecked/$name:cache,mode=max,ignore-error=true" \
          --output type=cacheonly "$context"
      done
    fi
    digests="$(REGISTRY="$unchecked" bash scripts/build-images.sh --release "$commit" --push)"
    [ "$(grep -cE '^(APP|BROKER|WEB)_DIGEST=sha256:[0-9a-f]{64}$' <<<"$digests")" = 3 ] || fail "Not three digests: $digests"
    tee -a "${GITHUB_OUTPUT:-/dev/null}" <<<"$digests"
    ;;
  check)
    export SUPERSEO_LOCAL_DIR="${SUPERSEO_LOCAL_DIR:-$(mktemp -d)/local}"
    for name in "${names[@]}"; do
      image="$unchecked/$name@$(digest_of "$name")"
      docker pull --quiet "$image"
      docker tag "$image" "superseo/$name:development"
    done
    end() {
      code=$?
      trap - EXIT
      if [ "$code" != 0 ]; then
        echo '--- The containers, and the end of their logs'
        stack compose ps --all || true
        stack compose logs --no-color --tail 60 || true
      fi
      stack down || true
      exit "$code"
    }
    trap end EXIT
    stack up
    stack check
    ;;
  publish)
    commit="$(commit "${2:-}")"
    only_ours "${names[@]}"
    # Looked at before anything is named, so that a commit has all three or none.
    for name in "${names[@]}"; do docker buildx imagetools inspect "$unchecked/$name@$(digest_of "$name")" >/dev/null; done
    {
      echo "### The images of $commit"
      echo
    } | summarize
    for name in "${names[@]}"; do
      digest="$(digest_of "$name")" to="$REGISTRY/$name:$commit"
      docker buildx imagetools create --prefer-index=false --tag "$to" "$unchecked/$name@$digest"
      found="$(docker buildx imagetools inspect "$to" --format '{{.Manifest.Digest}}')"
      [ "$found" = "$digest" ] || fail "$to is $found, and $digest was checked"
      echo "- \`$REGISTRY/$name@$digest\`" | summarize
    done
    printf '\nTo deploy it: infra/deploy.sh %s\n' "$commit" | summarize
    ;;
  clean)
    # Only of GitHub's own registry, by its API. A name that has no image yet has nothing to drop.
    [[ "$REGISTRY" =~ ^ghcr\.io/([^/]+)/(.+)$ ]] || fail "$REGISTRY is not on ghcr.io"
    owner="${BASH_REMATCH[1]}" path="${BASH_REMATCH[2]}"
    kind="$(gh api "users/$owner" --jq '.type')"
    packages="users/$owner/packages/container"
    [ "$kind" != Organization ] || packages="orgs/$owner/packages/container"
    for name in "${names[@]}"; do
      package="$packages/$(jq -rn --arg name "$path/unchecked/$name" '$name | @uri')"
      # What `private` made and the cached layers are no old images, whatever their age.
      kept='.[] | select((.metadata.container.tags // []) | any(. == "private" or . == "cache") | not) | .id'
      if ! found="$(gh api --paginate "$package/versions" --jq "$kept" 2>&1)"; then
        grep -q 'HTTP 404' <<<"$found" && continue
        fail "$found"
      fi
      # The newest come first.
      while read -r id; do gh api --method DELETE "$package/versions/$id"; done < <(tail -n +11 <<<"$found")
    done
    ;;
  private)
    # On the owner's machine. There is nothing in the image, so nothing is lost where a package turns out to be public.
    [ "${GITHUB_ACTIONS:-}" != true ] || fail 'A package that a workflow creates can be public. This is for the machine of the owner'
    for name in "${every[@]}"; do
      no_stranger "$name"
      docker buildx build --quiet --provenance=false --push --tag "$REGISTRY/$name:$mark" - >/dev/null <<'IMAGE'
FROM scratch
COPY <<TEXT /README
This package was created by hand, so that it is private. scripts/ci/images.sh pushes to no other.
TEXT
IMAGE
      only_ours "$name"
      echo "$REGISTRY/$name is there, and a stranger cannot read it"
    done
    ;;
  ours)
    shift
    [ "$#" -gt 0 ] || fail 'Name a package'
    for name in "$@"; do known "$name" || fail "Unknown: $name. The packages are ${every[*]}"; done
    only_ours "$@"
    ;;
  *) sed -n '2,18s/^# \{0,1\}//p' "$0" >&2; exit 2 ;;
esac
