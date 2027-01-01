#!/usr/bin/env bash
# A one-off probe for building the Android checks: can the run read Glow's
# screens (WebView debugging), is breez.cash blocked, and what does the
# emulator's camera show. Prints findings; pictures go to $RUNNER_TEMP/probe.
set -uo pipefail
apk="$1"
pkg=technology.breez.glow
out="$RUNNER_TEMP/probe"
mkdir -p "$out"

echo "== build type: $(adb shell getprop ro.build.type)"
echo "== screen: $(adb shell wm size) $(adb shell wm density)"
echo "== breez.cash from the emulator:"
adb shell ping -c1 -W2 breez.cash 2>&1 | head -2
echo "== glow-app.co from the emulator:"
adb shell ping -c1 -W2 glow-app.co 2>&1 | head -2

adb install -r "$apk" > /dev/null && echo "== installed"
adb shell monkey -p "$pkg" -c android.intent.category.LAUNCHER 1 > /dev/null
for _ in $(seq 36); do
  sleep 5
  adb exec-out uiautomator dump /dev/tty 2> /dev/null | grep -q 'Get Started' && break
done
pid=$(adb shell pidof "$pkg")
echo "== pid $pid; devtools sockets:"
adb shell cat /proc/net/unix | grep -a -o 'webview_devtools_remote_[0-9]*\|chrome_devtools_remote' | sort -u
adb forward tcp:9222 "localabstract:webview_devtools_remote_$pid" && {
  echo "== /json/version:"; curl -s --max-time 5 localhost:9222/json/version; echo
  echo "== /json:"; curl -s --max-time 5 localhost:9222/json; echo
}
adb exec-out screencap -p > "$out/landing.png"

echo "== the camera app:"
adb shell am start -a android.media.action.STILL_IMAGE_CAMERA > /dev/null
sleep 8
adb shell input tap 540 1500; sleep 3
adb exec-out uiautomator dump /dev/tty 2> /dev/null | grep -o 'text="[^"]\+"' | head -10
adb exec-out screencap -p > "$out/camera-1.png"
sleep 5
adb exec-out screencap -p > "$out/camera-2.png"
ls -la "$out"
exit 0
