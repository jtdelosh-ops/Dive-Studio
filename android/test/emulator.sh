#!/usr/bin/env bash
set -euo pipefail
tools="$ANDROID_HOME/build-tools/35.0.0"
for kind in app test; do
  "$tools/apksigner" sign --ks "$APK_BUILD_DIR/ci.p12" --ks-pass pass:ephemeral-test --out "$APK_BUILD_DIR/$kind-test-signed.apk" "$APK_BUILD_DIR/$kind-unsigned.apk"
done
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
adb shell svc wifi disable
adb shell svc data disable
adb install --no-incremental "$APK_BUILD_DIR/app-test-signed.apk"
adb install --no-incremental "$APK_BUILD_DIR/test-test-signed.apk"
adb logcat -v brief -s DiveStudioQA:I AndroidRuntime:E &
logger=$!
trap 'kill "$logger" 2>/dev/null || true' EXIT
adb shell am instrument -w org.divestudio.offline.test/.OfflineTest | tee "$APK_BUILD_DIR/results.txt"
if ! grep -q OFFLINE_APK_PASS "$APK_BUILD_DIR/results.txt"; then
  adb shell dumpsys activity activities | grep -E "mResumedActivity|topResumedActivity" || true
  adb shell uiautomator dump /sdcard/qa-window.xml >/dev/null && adb shell cat /sdcard/qa-window.xml | head -c 6000 || true
  adb logcat -d -t 2000 | grep -E 'chromium|FATAL EXCEPTION|AndroidRuntime' | tail -n 45 || true
  exit 1
fi
echo "Fresh offline launch, JPEG export and trimmed MP4 with AAC verified through Android Downloads."
