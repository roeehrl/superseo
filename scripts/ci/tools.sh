#!/usr/bin/env bash
# Fetches the programs that check the repository and are no npm package, each at one version and with its checksum:
#
#   bash scripts/ci/tools.sh actionlint zizmor shellcheck gitleaks osv-scanner
#
# They go into CI_TOOLS, a folder of the machine without it. On GitHub the folder joins the PATH of the later steps.
# To take a newer version, change its line here. The checksum is that of the file on the release page.
set -euo pipefail
dir="${CI_TOOLS:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}/superseo-ci-tools}"
github=https://github.com
platform="$(uname -s)-$(uname -m)"
case "$platform" in
  Linux-x86_64|Darwin-arm64) ;;
  *) echo "These are programs for Linux on x86-64 or macOS on arm64 (got $platform)" >&2; exit 1 ;;
esac
[ "$#" -gt 0 ] || { sed -n '2,8s/^# \{0,1\}//p' "$0" >&2; exit 2; }
mkdir -p "$dir"

for name in "$@"; do
  case "$name" in
    actionlint) version=1.7.12
      if [ "$platform" = Linux-x86_64 ]; then
        sum=8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8
        from="$github/rhysd/actionlint/releases/download/v$version/actionlint_${version}_linux_amd64.tar.gz"
      else
        sum=aba9ced2dee8d27fecca3dc7feb1a7f9a52caefa1eb46f3271ea66b6e0e6953f
        from="$github/rhysd/actionlint/releases/download/v$version/actionlint_${version}_darwin_arm64.tar.gz"
      fi
      inside=actionlint ;;
    zizmor) version=1.33.1
      if [ "$platform" = Linux-x86_64 ]; then
        sum=3e6a301c7a820a2501915f5a9de8c0486da82bdec7965f068477538a98743d43
        from="$github/zizmorcore/zizmor/releases/download/v$version/zizmor-x86_64-unknown-linux-gnu.tar.gz"
      else
        sum=68516d45723aac36e9c87c47d56e8418009fcb919c6ceb44514d85b9d0c1c011
        from="$github/zizmorcore/zizmor/releases/download/v$version/zizmor-aarch64-apple-darwin.tar.gz"
      fi
      inside=zizmor ;;
    shellcheck) version=0.12.0
      if [ "$platform" = Linux-x86_64 ]; then
        sum=28827970d4166f58329182a0593f506ea54b40e34f18414ff43392baff9dc754
        from="$github/koalaman/shellcheck/releases/download/v$version/shellcheck-v$version.linux.x86_64.tar.xz"
      else
        sum=4ea9ce683eb2a3350fb87940161b0c2c15e5d98dff3f410860401c9c9664c11a
        from="$github/koalaman/shellcheck/releases/download/v$version/shellcheck-v$version.darwin.aarch64.tar.xz"
      fi
      inside="shellcheck-v$version/shellcheck" ;;
    gitleaks) version=8.30.1
      if [ "$platform" = Linux-x86_64 ]; then
        sum=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb
        from="$github/gitleaks/gitleaks/releases/download/v$version/gitleaks_${version}_linux_x64.tar.gz"
      else
        sum=b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5
        from="$github/gitleaks/gitleaks/releases/download/v$version/gitleaks_${version}_darwin_arm64.tar.gz"
      fi
      inside=gitleaks ;;
    osv-scanner) version=2.8.1
      if [ "$platform" = Linux-x86_64 ]; then
        sum=57f5f728d1d2e5fe74c38e9e900d3ce707316b206360cfc3a798eb997d183b1f
        from="$github/google/osv-scanner/releases/download/v$version/osv-scanner_linux_amd64"
      else
        sum=93c32a5854767fe0d99a5065ee082d9d9f62a20499b3dae2d0d7d21e62d84fe5
        from="$github/google/osv-scanner/releases/download/v$version/osv-scanner_darwin_arm64"
      fi
      inside='' ;;
    *) echo "There is no line for $name in $0" >&2; exit 2 ;;
  esac
  kept="$dir/.$name-$version"
  if [ ! -x "$dir/$name" ] || [ ! -e "$kept" ]; then
    work="$(mktemp -d)"
    curl --fail --silent --show-error --location --retry 3 --output "$work/file" "$from"
    if command -v shasum >/dev/null 2>&1; then
      got="$(shasum -a 256 "$work/file" | awk '{print $1}')"
    else
      got="$(sha256sum "$work/file" | awk '{print $1}')"
    fi
    [ "$got" = "$sum" ] || { echo "$from is not the file with the checksum $sum" >&2; exit 1; }
    if [ -n "$inside" ]; then
      tar --extract --file "$work/file" --directory "$work" "$inside"
      mv "$work/$inside" "$dir/$name"
    else
      mv "$work/file" "$dir/$name"
    fi
    chmod 755 "$dir/$name"
    rm -rf "$work" "$dir/.$name-"*
    touch "$kept"
  fi
  echo "$dir/$name is $version"
done
[ -z "${GITHUB_PATH:-}" ] || echo "$dir" >>"$GITHUB_PATH"
