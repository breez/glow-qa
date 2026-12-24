#!/usr/bin/env bash
# Posts a text file to the team's Slack channel (run.yml, ci-balances.yml).
# An empty file posts nothing. Fails when Slack refuses the message.
# Needs SLACK_BOT_TOKEN and the channel ID in SLACK_CHANNEL.
set -uo pipefail
text="$(cat "$1")" || exit 1
[ -n "$text" ] || { echo "Nothing to report, so nothing is posted."; exit 0; }
refused=0
for channel in ${SLACK_CHANNEL:-}; do
  answer=$(jq -n --arg channel "$channel" --arg text "$text" '{channel: $channel, text: $text, unfurl_links: false}' \
    | curl -sS -X POST https://slack.com/api/chat.postMessage \
        -H "Authorization: Bearer $SLACK_BOT_TOKEN" -H 'Content-Type: application/json; charset=utf-8' -d @-)
  if ! echo "$answer" | jq -e .ok > /dev/null; then
    echo "::error::Slack did not take the report in $channel: $(echo "$answer" | jq -r '.error // "no answer"')"
    refused=1
  fi
done
exit $refused
