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
# No vibration: the emulator, running without a window, stopped dead each time
# Glow vibrated for a payment received. Vibration is not what is checked.
adb shell settings put system vibrate_on 0
adb shell settings put system haptic_feedback_enabled 0
for kind in haptic_feedback notification_vibration ring_vibration media_vibration alarm_vibration hardware_haptic_feedback; do
  adb shell settings put system "${kind}_intensity" 0
done
# A smaller screen for the setup that tries drawing fewer pixels: the same width in Glow's terms.
if [ -n "${EMULATOR_SMALL:-}" ]; then
  adb shell wm size 720x1600
  adb shell wm density 280
fi
# Android's warnings and errors, kept for the end of the run in case the emulator stops.
adb logcat -c
adb logcat -v time '*:W' > "${RUNNER_TEMP:-/tmp}/logcat.txt" 2>&1 < /dev/null &
logcat=$!
npx playwright test --config android/playwright.config.ts
echo "The checks ended with code $?."
kill "$logcat" 2>/dev/null
adb devices
echo "Vibrations asked for during the run (none should have reached the emulator):"
adb shell dumpsys vibrator_manager 2>/dev/null | grep -iE 'ignored|vibrate_on|usage|Recent' | head -20 || true
exit 0
