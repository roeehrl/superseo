# shellcheck shell=sh
# The right to read the one package of the lock file that is not public: nimerpay-sdk, in the private repository
# roeehrl/nimerpay (D47). pnpm fetches it with git from git@github.com:roeehrl/nimerpay.git, whatever address the catalog
# of pnpm-workspace.yaml says. Sourced right before `pnpm install`, by scripts/install.sh and by the three Dockerfiles, so
# it runs in bash and in the `sh` of a slim image. It takes the EXIT trap of the shell that sources it.
#
#   NIMERPAY_REPOSITORY_KEY         the private half of a deploy key, as text: the build at GitHub
#   NIMERPAY_REPOSITORY_KEY_FILE    the same in a file: the secret of a build of an image
#   neither                         what git of this machine signs in to https://github.com with, as `gh auth setup-git`
#                                   sets it. GIT_CONFIG_COUNT=0 leaves the address alone, for an ssh key of this machine

private_packages_dir=''
private_packages_end() { # <status of the shell>
  [ -z "$private_packages_dir" ] || rm -rf "$private_packages_dir"
  [ "$1" = 0 ] || cat >&2 <<'TEXT'
If git could not read a repository: this needs the right to read NimerPay's repository, roeehrl/nimerpay, which is
private. Give NIMERPAY_REPOSITORY_KEY_FILE=<file of a deploy key>, or sign git in with `gh auth setup-git`. At GitHub it is
the secret NIMERPAY_REPOSITORY_KEY, which a pull request from a fork does not get.
TEXT
}
trap 'private_packages_end "$?"' EXIT

if [ -n "${NIMERPAY_REPOSITORY_KEY:-}${NIMERPAY_REPOSITORY_KEY_FILE:-}" ]; then
  private_packages_key="${NIMERPAY_REPOSITORY_KEY:-$(cat "${NIMERPAY_REPOSITORY_KEY_FILE:-}")}"
  case "$private_packages_key" in
    *'PRIVATE KEY-----'*) ;;
    *) echo 'What was given for NIMERPAY_REPOSITORY_KEY is not the private half of a key.' >&2; return 1 ;;
  esac
  private_packages_dir="$(mktemp -d)"
  # ssh takes a key only from a file that nobody else can read, and only with the line break at its end.
  (umask 077 && printf '%s\n' "$private_packages_key" | tr -d '\r' >"$private_packages_dir/key")
  # One of the keys of github.com that GitHub publishes under "GitHub's SSH key fingerprints":
  # SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU
  echo 'github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl' \
    >"$private_packages_dir/known_hosts"
  # This key and no other, whatever the settings and the agent of this machine have.
  GIT_SSH_COMMAND="ssh -F /dev/null -i $private_packages_dir/key -o IdentitiesOnly=yes -o IdentityAgent=none"
  GIT_SSH_COMMAND="$GIT_SSH_COMMAND -o BatchMode=yes -o StrictHostKeyChecking=yes"
  export GIT_SSH_COMMAND="$GIT_SSH_COMMAND -o UserKnownHostsFile=$private_packages_dir/known_hosts"
  # Nothing that is installed gets to see it.
  unset private_packages_key NIMERPAY_REPOSITORY_KEY NIMERPAY_REPOSITORY_KEY_FILE
elif [ -z "${GIT_CONFIG_COUNT:-}" ]; then
  export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=url.https://github.com/.insteadOf GIT_CONFIG_VALUE_0=git@github.com:
  # Nobody types a password into an install, and GitHub takes none.
  export GIT_TERMINAL_PROMPT=0
fi
