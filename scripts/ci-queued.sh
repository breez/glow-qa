#!/usr/bin/env bash
# Prints a Slack notice when another run is using the CI wallets, so this one
# waits (run.yml's mainnet jobs share a concurrency group per wallet set).
# Prints nothing when they are free. Needs gh, GITHUB_REPOSITORY, GITHUB_RUN_ID,
# RUN_TITLE and RUN_URL.
set -euo pipefail
runs=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/run.yml/runs?status=in_progress&per_page=50" --jq '.workflow_runs[].id')
for id in $runs; do
  [ "$id" != "$GITHUB_RUN_ID" ] || continue
  busy=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$id/jobs?per_page=50" \
    --jq '[.jobs[] | select((.name | startswith("Mainnet ")) and .status == "in_progress")] | length')
  if [ "$busy" -gt 0 ]; then
    url="${RUN_URL%/*}/$id"
    echo "*$RUN_TITLE:* waiting. <$url|Another run> is using the CI wallets, and this one starts by itself when they are free. <$RUN_URL|Run>"
    exit 0
  fi
done
