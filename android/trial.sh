#!/usr/bin/env bash
# The trial: can Glow's Play build run on GitHub's emulator? Installs the APK,
# opens Glow, and passes when Glow stays in front and shows its first screen.
# Prints that screen's texts; the first screen holds no wallet.
set -euo pipefail
apk="$1"
pkg=technology.breez.glow

adb install -r "$apk"
adb shell monkey -p "$pkg" -c android.intent.category.LAUNCHER 1 > /dev/null

# The first start loads the web app and the SDK: give it up to three minutes.
for _ in $(seq 36); do
  sleep 5
  if ! adb shell pidof "$pkg" > /dev/null; then
    echo "::error::Glow closed by itself on start."
    adb logcat -d -b crash | tail -40
    exit 1
  fi
  texts=$(adb exec-out uiautomator dump /dev/tty 2> /dev/null | grep -o 'text="[^"]\+"' | sed 's/^text="//; s/"$//' || true)
  if grep -qiE 'get started|restore|recovery phrase|passkey' <<< "$texts"; then
    echo "Glow's first screen:"
    echo "$texts"
    exit 0
  fi
done
echo "::error::Glow opened but showed no first screen within three minutes. It shows:"
echo "${texts:-nothing}"
exit 1
