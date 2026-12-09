#!/usr/bin/env bash
set -euo pipefail

adb shell pm path com.android.chrome | grep -F 'package:'
adb shell dumpsys package com.android.chrome | grep -m1 'versionName=' || true
adb shell am set-debug-app --persistent com.android.chrome
adb reverse tcp:4173 tcp:4173
export NODE_PATH="$RUNNER_TEMP/android-tools/node_modules"
node ci/android-smoke.cjs
