#!/usr/bin/env bash
# The Android checks, on the emulator android.yml has booted. Their results go
# to $GLOW_ANDROID_REPORT whatever they are: failed checks are news for the
# report, not a failed run.
set -uo pipefail
export PATH="${ANDROID_HOME:-/usr/local/lib/android/sdk}/platform-tools:$PATH"
# The screen stays on and unlocked for the whole run.
adb shell svc power stayon true
adb shell settings put system screen_off_timeout 2147483647
adb shell input keyevent KEYCODE_WAKEUP
npx playwright test --config android/playwright.config.ts
echo "The checks ended with code $?."
exit 0
