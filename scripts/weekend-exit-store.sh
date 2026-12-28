#!/usr/bin/env bash
# The weekend exit's wallet between GitHub runs (scripts/weekend-exit.mjs):
# one commit on the branch weekend-exit of the private breez/glow-qa-reports
# repo, replaced at each save. It holds the wallet's phrase and the browser's
# storage, so it never goes into this repo, an artifact or a cache: this repo
# is public.
#
#   weekend-exit-store.sh fetch <dir>   the last save into <dir>, or an empty <dir>
#   weekend-exit-store.sh save <dir>    <dir> becomes the save
#
# Needs REPORTS_KEY, the QA_REPORTS_DEPLOY_KEY secret.
set -euo pipefail
what=$1 dir=$2
remote=git@github.com:breez/glow-qa-reports.git
branch=${WEEKEND_EXIT_BRANCH:-weekend-exit}

tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
(umask 077; printf '%s\n' "$REPORTS_KEY" > "$tmp/key")
# GitHub's own key, from https://docs.github.com/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints
echo 'github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl' > "$tmp/hosts"
export GIT_SSH_COMMAND="ssh -i $tmp/key -o IdentitiesOnly=yes -o UserKnownHostsFile=$tmp/hosts -o StrictHostKeyChecking=yes"

mkdir -p "$dir"
case $what in
  fetch)
    # No branch yet: nothing was ever saved. Any other failure to reach it stops here.
    if [ -z "$(git ls-remote "$remote" "refs/heads/$branch")" ]; then echo "No weekend exit was saved yet."; exit 0; fi
    git init -q "$tmp/repo"
    git -C "$tmp/repo" fetch -q --depth 1 "$remote" "refs/heads/$branch"
    git -C "$tmp/repo" archive FETCH_HEAD | tar -x -C "$dir"
    ;;
  save)
    git init -q "$tmp/repo"
    cp -R "$dir/." "$tmp/repo/"
    cd "$tmp/repo"
    git add -A -f
    git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
      commit -qm "The weekend exit's wallet and log"
    # Losing a save can lose the exit, so a network hiccup gets another try.
    for wait in 10 30 0; do
      if git push -q -f "$remote" "HEAD:refs/heads/$branch"; then exit 0; fi
      sleep "$wait"
    done
    exit 1
    ;;
  *) echo "Use fetch or save"; exit 2 ;;
esac
