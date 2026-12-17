#!/usr/bin/env bash
# Prepare the *APK*, never the phone, with a pinned multilingual model and a static CPU backend.
set -euo pipefail
if [ -n "${CAPACITOR_PLATFORM_NAME:-}" ] && [ "$CAPACITOR_PLATFORM_NAME" != "android" ]; then exit 0; fi
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MAIN="$ROOT/android/app/src/main"
TMP="${RUNNER_TEMP:-$ROOT/android}/samra-speech"
ASSETS="$MAIN/assets/voice"
mkdir -p "$TMP" "$ASSETS"
REV=a8d002cfd879315632a579e73f0148d06959de36 # whisper.cpp v1.7.6
MODEL_REV=0b364b566045a405be7225ee1e415a073e04da77
SUM=ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb
download() {
  curl --fail --location --silent --show-error --retry 3 --retry-all-errors --connect-timeout 20 --max-time 300 "$1" -o "$2"
}
valid_model() { echo "$SUM  $1" | sha256sum -c --status; }
if ! valid_model "$TMP/model.bin"; then
  for ref in "$MODEL_REV" main; do
    url="https://huggingface.co/ggerganov/whisper.cpp/resolve/$ref/ggml-small-q5_1.bin?download=true"
    if download "$url" "$TMP/model.part" && valid_model "$TMP/model.part"; then
      mv "$TMP/model.part" "$TMP/model.bin"
      break
    fi
  done
fi
valid_model "$TMP/model.bin" || { echo "::error::Missing or invalid Arabic speech model"; exit 1; }
cp "$TMP/model.bin" "$ASSETS/arabic.bin"
if [ ! -f "$TMP/$REV/include/whisper.h" ]; then
  mkdir -p "$TMP/$REV"
  download "https://codeload.github.com/ggml-org/whisper.cpp/tar.gz/$REV" "$TMP/src.tgz"
  tar -xzf "$TMP/src.tgz" -C "$TMP/$REV" --strip-components=1
fi
cp "$TMP/$REV/LICENSE" "$ASSETS/whisper-cpp-LICENSE.txt"
cp "$ROOT/native/whisper/model-LICENSE.txt" "$ASSETS/model-LICENSE.txt"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
NDK="${ANDROID_NDK_HOME:-${ANDROID_NDK_ROOT:-}}"
if [ ! -f "$NDK/build/cmake/android.toolchain.cmake" ]; then
  NDK="$(find "$SDK/ndk" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)"
fi
test -f "$NDK/build/cmake/android.toolchain.cmake"
for ABI in arm64-v8a armeabi-v7a x86_64 x86; do
  OUT="$TMP/$ABI"
  cmake -S "$ROOT/native/whisper" -B "$OUT" -DCMAKE_BUILD_TYPE=Release \
    -DGGML_BUILD_NUMBER=1 -DGGML_BUILD_COMMIT="$REV" -DCMAKE_CXX_FLAGS="-fexceptions -frtti" \
    -DWHISPER_SRC="$TMP/$REV" -DCMAKE_TOOLCHAIN_FILE="$NDK/build/cmake/android.toolchain.cmake" \
    -DANDROID_ABI="$ABI" -DANDROID_PLATFORM=android-23 -DANDROID_STL=c++_static \
    -DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON -DGGML_OPENMP=OFF -DGGML_NATIVE=OFF \
    -DGGML_AVX=OFF -DGGML_AVX2=OFF -DGGML_F16C=OFF -DGGML_FMA=OFF -DGGML_BMI2=OFF \
    -DBUILD_SHARED_LIBS=OFF -DGGML_CCACHE=OFF -DGGML_CPU_REPACK=OFF
  cmake --build "$OUT" --target samra_voice --parallel 3
  mkdir -p "$MAIN/jniLibs/$ABI"
  cp "$OUT/libsamra_voice.so" "$MAIN/jniLibs/$ABI/"
  readelf -Ws "$OUT/libsamra_voice.so" | grep 'Java_com_gasagent_app_VoicePlugin_decode'
done
echo "Offline voice model verified, packaged for four Android ABIs"

GRADLE="$ROOT/android/app/build.gradle"
if ! grep -q 'samra_offline_voice' "$GRADLE"; then
  cat >> "$GRADLE" <<'GRADLE'
// samra_offline_voice
android { androidResources { noCompress += 'bin' } }
GRADLE
fi
