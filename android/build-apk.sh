#!/usr/bin/env bash
# Manual debug APK build: aapt2 -> javac -> d8 -> zipalign -> apksigner.
# Needs JDK 17 + Android SDK platform 34 + build-tools 34.0.0.
# Env: JAVA_HOME, ANDROID_HOME (defaults: ~/workspace/android-toolchain).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
JAVA_HOME="${JAVA_HOME:-$HOME/workspace/android-toolchain/jdk}"
ANDROID_HOME="${ANDROID_HOME:-$HOME/workspace/android-toolchain/sdk}"
export PATH="$JAVA_HOME/bin:$PATH"
BT="$ANDROID_HOME/build-tools/34.0.0"
JAR="$ANDROID_HOME/platforms/android-34/android.jar"
OUT="${1:-$HERE/jerusalem-boost-debug.apk}"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/jerusalem-apk.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/classes" "$WORK/dex"
"$BT/aapt2" link -o "$WORK/unsigned.apk" -I "$JAR" \
  --manifest "$HERE/app/src/main/AndroidManifest.xml" \
  --java "$WORK/gen" --min-sdk-version 24 --target-sdk-version 34
"$JAVA_HOME/bin/javac" -encoding UTF-8 -source 17 -target 17 -cp "$JAR" -d "$WORK/classes" \
  $(find "$HERE/app/src/main/java" -name '*.java')
"$BT/d8" --lib "$JAR" --min-api 24 --output "$WORK/dex" \
  $(find "$WORK/classes" -name '*.class')
cd "$WORK/dex" && zip -q "$WORK/unsigned.apk" classes.dex && cd - >/dev/null
"$BT/zipalign" -f 4 "$WORK/unsigned.apk" "$WORK/aligned.apk"
KEY="$WORK/debug.keystore"
"$JAVA_HOME/bin/keytool" -genkeypair -keystore "$KEY" -storepass android \
  -keypass android -alias androiddebugkey -keyalg RSA -keysize 2048 \
  -validity 10000 -dname "CN=Android Debug,O=Jerusalem,C=BD" >/dev/null 2>&1
"$BT/apksigner" sign --ks "$KEY" --ks-pass pass:android \
  --key-pass pass:android --out "$OUT" "$WORK/aligned.apk"
"$BT/apksigner" verify --verbose "$OUT"
"$BT/aapt2" dump badging "$OUT" | head -5
echo "APK: $OUT"
sha256sum "$OUT"
