#!/usr/bin/env bash
# ينشر الـAPK في GitHub Releases. الوسم build-<رقم التشغيل> للنسخ الموقّعة بالمفتاح الثابت،
# و test-<رقم> (prerelease) للنسخ التجريبية بمفتاح مؤقت. اسم الملف دائمًا gas-agent.apk.
set -euo pipefail
N="${BUILD_NUMBER:?}"
SRC="android/app/build/outputs/apk/release/app-release.apk"
[ -f "$SRC" ] || { echo "::error::لم يُبنَ $SRC"; exit 1; }
# لا ننشر تحديثًا يحتوي على النموذج القديم أو مكتباته ولو بقيت في مجلد بناء سابق.
ENTRIES="$(unzip -Z1 "$SRC")"
if grep -Eq '^(assets/voice/|lib/[^/]+/libsamra_voice[.]so$)' <<< "$ENTRIES"; then
  echo "::error::Unexpected embedded speech model or voice library"
  exit 1
fi
unzip -tq "$SRC" assets/public/img/manager.webp 'assets/public/sounds/*.wav'
echo "Verified APK: system speech, no bundled voice engine, app sounds and manager portrait"
OUT="${RUNNER_TEMP:-/tmp}/gas-agent.apk"
cp "$SRC" "$OUT"
SIZE="$(du -k "$OUT" | cut -f1)"
SUM="$(sha256sum "$OUT" | cut -d' ' -f1)"
MSG="$(git log -1 --pretty=%s)"
BRANCH="${GITHUB_REF_NAME:-?}"

if [ "${SIGN_MODE:-ephemeral}" = "ephemeral" ]; then
  TAG="test-$N"
  TITLE="نسخة تجريبية $N (مفتاح مؤقت)"
  HEAD="⚠️ موقّعة بمفتاح مؤقت: للتجربة فقط، ولا يمكن تثبيت أي تحديث فوقها (يلزم حذفها أولًا). أضف السر KEYSTORE_PASS ليصير التوقيع ثابتًا."
  FLAGS=(--prerelease)
else
  TAG="build-$N"
  TITLE="وكيل الغاز — إصدار $N"
  HEAD="موقّعة بالمفتاح الثابت: تُثبَّت كتحديث فوق النسخة السابقة دون حذف البيانات."
  FLAGS=(--latest)
fi

gh release create "$TAG" "$OUT#gas-agent.apk" --target "${GITHUB_SHA:?}" --title "$TITLE" "${FLAGS[@]}" --notes "$HEAD

- الفرع: \`$BRANCH\` — \`${GITHUB_SHA:0:7}\` $MSG
- الحجم: ${SIZE} KB
- SHA-256: \`$SUM\`"
echo "released: $TAG ($SIZE KB)"
