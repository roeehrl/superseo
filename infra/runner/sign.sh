#!/usr/bin/env bash
# Signs a runner release (chapter 24 section 11, chapter 25 section 6). It runs on the owner's own machine, where
# the release key is, and never on a server or in the build. It needs OpenSSL 3 or later and, to look up a digest, Docker.
#
#   sign.sh new-key <id> [--signed-by <id>]       a new key pair. The public half goes into infra/runner/keys
#   sign.sh sign <version> <commit> <image>       <image>: sha256:... or a name with its tag or digest
#        [--channel stable|early] [--notes <text>] [--new-key <id>] [--out <folder>]
#   sign.sh check <runner.release> [<keys>]       whether a file is signed with one of the keys
#
# `sign` writes three things into <folder>, runner-<version> when none is named:
#   publish.json      for: docker compose run --rm ops call release.runner_publish --file publish.json --confirm
#   runner.release    the signed release, as a machine reads it
#   install/          the folder to install a new machine from
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
secret="${SUPERSEO_RELEASE_KEYS:-$HOME/.config/superseo/release-keys}"
public="${SUPERSEO_RELEASE_PUBLIC_KEYS:-$here/keys}"
openssl="${OPENSSL:-openssl}"
fail() { echo "$*" >&2; exit 1; }
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

usage() { sed -n '2,15s/^# \{0,1\}//p' "${BASH_SOURCE[0]}"; }
# The openssl that macOS brings is LibreSSL, which signs no Ed25519. That of Homebrew is OpenSSL 4, and Debian's 3.
grep -qE '^OpenSSL ([3-9]|[1-9][0-9])\.' <<<"$("$openssl" version)" ||
  fail "This needs OpenSSL 3 or later, and $("$openssl" version) is something else. On a Mac: brew install openssl@3, then OPENSSL=\$(brew --prefix openssl@3)/bin/openssl"

is_key_id() { [[ "$1" =~ ^[0-9A-Za-z][0-9A-Za-z-]{0,39}$ ]]; }
base64_line() { "$openssl" base64 -A; }
raw_public() { "$openssl" pkey -pubin -in "$public/$1.pem" -outform DER | tail -c 32; }
sign_text() { # <key id> <file>
  [ -f "$secret/$1.key" ] || fail "$secret/$1.key is not on this machine"
  "$openssl" pkeyutl -sign -inkey "$secret/$1.key" -rawin -in "$2" -out "$work/signature" >&2
  "$openssl" pkeyutl -verify -pubin -inkey "$public/$1.pem" -rawin -in "$2" -sigfile "$work/signature" >/dev/null ||
    fail "The signature does not check with $public/$1.pem. The two halves are not of one key."
  base64_line <"$work/signature"
}
in_json() { # A text of one line.
  printf '%s' "$1" | tr -d '\000-\037' | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'
}

new_key() {
  local id="${1:-}" by=''
  [ $# -gt 0 ] && shift
  [ "${1:-}" != --signed-by ] || by="${2:?}"
  is_key_id "$id" || fail 'An id has letters, digits and dashes, such as 2027-1'
  [ ! -e "$secret/$id.key" ] && [ ! -e "$public/$id.pem" ] || fail "There is a key $id already"
  mkdir -p "$secret" "$public"
  chmod 0700 "$secret"
  # With a passphrase, which OpenSSL asks for here and at each signature.
  local cipher=(-aes-256-cbc)
  [ -z "${SUPERSEO_RELEASE_KEY_PLAIN:-}" ] || cipher=()
  (umask 077 && "$openssl" genpkey -algorithm ed25519 "${cipher[@]}" -out "$secret/$id.key")
  "$openssl" pkey -in "$secret/$id.key" -pubout -out "$public/$id.pem"
  if [ -n "$by" ]; then
    printf 'superseo runner release key 1\n%s\n%s' "$id" "$(raw_public "$id" | base64_line)" >"$work/key"
    printf '%s %s\n' "$by" "$(sign_text "$by" "$work/key")" >"$public/$id.signed-by"
  fi
  cat <<TEXT
Secret:  $secret/$id.key. Keep a copy off this machine: without it no release can be signed.
Public:  $public/$id.pem. Commit it: the next release brings it to every runner.
The platform learns of it with the first release that is signed: sign.sh sign ... --new-key $id
TEXT
}

digest_of() {
  [[ "$1" =~ ^sha256:[0-9a-f]{64}$ ]] && { echo "$1"; return; }
  # The list over all kinds of processor has one digest, and that is what is signed.
  docker buildx imagetools inspect "$1" --format '{{.Manifest.Digest}}'
}

sign() {
  [ $# -ge 3 ] || { usage; exit 2; }
  local version="$1" commit="$2" image="$3" channel=early notes='' new_key='' out='' key_id digest signature more=''
  shift 3
  while [ $# -gt 0 ]; do
    case "$1" in
      --channel) channel="${2:?}" ;;
      --notes) notes="${2:?}" ;;
      --new-key) new_key="${2:?}" ;;
      --out) out="${2:?}" ;;
      *) fail "sign does not know $1" ;;
    esac
    shift 2
  done
  [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]{1,30})?$ ]] || fail 'A version looks like 1.4.0'
  [[ "$commit" =~ ^[0-9a-f]{40}$ ]] || fail 'The commit has 40 characters: git rev-parse HEAD'
  [[ "$channel" =~ ^(stable|early)$ ]] || fail 'The channel is stable or early'
  digest="$(digest_of "$image")"
  [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || fail "$image has no digest that could be read"

  # The key in use, unless another is named: the only one here, or the one of SUPERSEO_RELEASE_KEY.
  key_id="${SUPERSEO_RELEASE_KEY:-}"
  if [ -z "$key_id" ]; then
    local found=("$secret"/*.key)
    [ "${#found[@]}" = 1 ] && [ -f "${found[0]}" ] || fail "Name the key that signs: SUPERSEO_RELEASE_KEY=<id>. They are in $secret"
    key_id="$(basename "${found[0]}" .key)"
  fi
  if [ -n "$new_key" ]; then
    [ "$new_key" = "$key_id" ] || fail "The platform takes a new key with a release that it signed itself: SUPERSEO_RELEASE_KEY=$new_key"
  fi
  out="${out:-runner-$version}"
  mkdir -p "$out/install"
  printf 'superseo runner release 1\n%s\ncontainer=%s' "$version" "$digest" >"$work/release"
  signature="$(sign_text "$key_id" "$work/release")"
  { printf 'superseo runner release file 1\nkey %s\nsignature %s\n\n' "$key_id" "$signature"
    cat "$work/release"
    echo; } >"$out/runner.release"

  if [ -n "$new_key" ]; then
    more=",\"new_key\":{\"public_key\":\"$(raw_public "$new_key" | base64_line)\""
    if [ -f "$public/$new_key.signed-by" ]; then
      local by by_signature
      read -r by by_signature <"$public/$new_key.signed-by"
      more+=",\"signed_by\":{\"signing_key_id\":\"$by\",\"signature\":\"$by_signature\"}"
    fi
    more+='}'
  fi
  [ -z "$notes" ] || more+=",\"notes\":\"$(in_json "$notes")\""
  printf '{"version":"%s","channel":"%s","commit_sha":"%s","images":{"container":"%s"},"signature":"%s","signing_key_id":"%s"%s}\n' \
    "$version" "$channel" "$commit" "$digest" "$signature" "$key_id" "$more" >"$out/publish.json"
  cp "$here/superseo-runner" "$here/mac-mini.yaml" "$out/runner.release" "$out/install/"
  mkdir -p "$out/install/keys"
  cp "$public"/*.pem "$out/install/keys/"
  echo "Signed $version, $digest, with $key_id. It is in $out:"
  echo "  ops call release.runner_publish --file $out/publish.json --confirm"
}

check() {
  local file="${1:?}" keys="${2:-$public}" key_id
  key_id="$(sed -n '2s/^key //p' "$file")"
  is_key_id "$key_id" && [ -f "$keys/$key_id.pem" ] || fail "It is signed with a key that is not in $keys"
  printf '%s' "$(tail -n +5 "$file")" >"$work/release"
  sed -n '3s/^signature //p' "$file" | "$openssl" base64 -d -A >"$work/signature"
  "$openssl" pkeyutl -verify -pubin -inkey "$keys/$key_id.pem" -rawin -in "$work/release" \
    -sigfile "$work/signature" >/dev/null 2>&1 || fail 'The signature does not check'
  echo "Signed with $key_id:"
  tail -n +2 "$work/release"
  echo
}

command="${1:-help}"
[ $# -eq 0 ] || shift
case "$command" in
  new-key) new_key "$@" ;;
  sign) sign "$@" ;;
  check) check "$@" ;;
  help | --help | -h) usage ;;
  *) usage >&2; exit 2 ;;
esac
