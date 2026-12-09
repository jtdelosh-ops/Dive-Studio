#!/usr/bin/env bash
# Build an aligned unsigned package using the Android SDK and JDK 17+.
set -euo pipefail
cd "$(dirname "$0")/.."
sdk="${ANDROID_HOME:?Set ANDROID_HOME to the Android SDK}"
tools="$sdk/build-tools/35.0.0"
platform="$sdk/platforms/android-35/android.jar"
out="${APK_BUILD_DIR:-$(mktemp -d)}"
mkdir -p "$out"
out="$(cd "$out" && pwd)"
if [[ -e "$out/app" || -e "$out/test" ]]; then
  echo "Choose a fresh APK_BUILD_DIR." >&2; exit 1
fi
node build.mjs
mkdir -p "$out/app/assets" "$out/app/res/drawable-nodpi"
cp dist/* "$out/app/assets/"
cp android/bridge.js "$out/app/assets/"
cp public/icon-192.png "$out/app/res/drawable-nodpi/studio.png"
python3 - "$out/app/assets" <<'PY'
from pathlib import Path
import sys
assets = Path(sys.argv[1])
for name in ('index.html','video.html'):
    path = assets / name
    text = path.read_text().replace('<head>', '<head><script src="./bridge.js"></script>')
    text = text.replace('<footer>', '<p id="nativeStatus" role="status"></p><footer>')
    path.write_text(text)
PY

compile_package() {
  local kind="$1" manifest="$2" src="$3"
  local work="$out/$kind"
  local extra=()
  mkdir -p "$work/classes" "$work/dex"
  if [[ -d "$work/res" ]]; then
    "$tools/aapt2" compile --dir "$work/res" -o "$work/resources.zip"
    extra+=("$work/resources.zip")
  fi
  "$tools/aapt2" link -I "$platform" --manifest "$manifest" -A "$work/assets" "${extra[@]}" -o "$work/package.apk"
  local classpath="$platform"
  if [[ "$kind" == test ]]; then classpath+=":$out/app/classes"; fi
  javac -encoding UTF-8 -source 8 -target 8 -classpath "$classpath" -d "$work/classes" "$src"/*.java
  (cd "$work/classes" && jar cf "$work/classes.jar" .)
  local libs=()
  if [[ "$kind" == test ]]; then libs+=(--classpath "$out/app/classes.jar"); fi
  "$tools/d8" --lib "$platform" --min-api 29 "${libs[@]}" --output "$work/dex" "$work/classes.jar"
  (cd "$work/dex" && zip -q -0 "$work/package.apk" classes.dex)
  "$tools/zipalign" -f -p 4 "$work/package.apk" "$out/$kind-unsigned.apk"
}
compile_package app android/AndroidManifest.xml android/src
if [[ "${1:-}" == --test ]]; then
  mkdir -p "$out/test/assets"
  cp references/synthetic-motion.mp4 "$out/test/assets/"
  cp android/test/smoke.js.txt "$out/test/assets/smoke.js"
  compile_package test android/test/AndroidManifest.xml android/test
fi
echo "Unsigned package: $out/app-unsigned.apk"
