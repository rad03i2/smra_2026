#!/usr/bin/env bash
# يجهّز مفتاح توقيع ثابتًا في GitHub Actions ويكتب KEYSTORE_FILE / KEYSTORE_PASS / KEY_ALIAS / SIGN_MODE في $GITHUB_ENV.
#
# بدون مفتاح ثابت يرفض أندرويد تثبيت التحديث فوق النسخة القديمة (ويضطر المستخدم لحذف التطبيق فتضيع بياناته).
# الأولوية:
#  1) KEYSTORE_B64 + KEYSTORE_PASS في الأسرار: keystore كامل (base64).                            SIGN_MODE=secret
#  2) KEYSTORE_PASS وحده (كلمة يختارها صاحب المستودع): المفتاح محفوظ مشفّرًا (AES-256-CBC + PBKDF2)
#     كملف في إصدار «مسودة» خاص باسم signing-key (المسودات لا يراها إلا من له صلاحية الكتابة).
#     أول مرة: يُولَّد المفتاح ويُرفع مشفّرًا (SIGN_MODE=created). بعدها: يُنزَّل ويُفك (SIGN_MODE=stored).
#     إن وُجد الملف وفشل فكّه (تغيّرت الكلمة) يتوقف البناء — لا يُولَّد مفتاح جديد أبدًا فوق القديم.
#  3) بلا أسرار: مفتاح مؤقت لهذا البناء فقط ← نسخة تجريبية لا يمكن التحديث فوقها.                  SIGN_MODE=ephemeral
set -euo pipefail

KS="${RUNNER_TEMP:-/tmp}/release.keystore"
ALIAS="${KEY_ALIAS:-gasagent}"
REPO="${GITHUB_REPOSITORY:?}"
TAG="signing-key"
ASSET="release.keystore.enc"
DNAME="CN=Gas Agent, OU=Mobile, O=Gas Agent, C=IQ"
GITHUB_ENV="${GITHUB_ENV:-/dev/null}"

enc() { openssl enc -aes-256-cbc -pbkdf2 -iter 300000 -salt -in "$1" -out "$2" -pass env:KEYSTORE_PASS; }
dec() { openssl enc -d -aes-256-cbc -pbkdf2 -iter 300000 -in "$1" -out "$2" -pass env:KEYSTORE_PASS; }
gen() {
  rm -f "$KS"
  keytool -genkeypair -keystore "$KS" -storetype PKCS12 -alias "$ALIAS" -keyalg RSA -keysize 2048 \
    -validity 10000 -dname "$DNAME" -storepass:env KEYSTORE_PASS -keypass:env KEYSTORE_PASS >/dev/null 2>&1
}

# يبحث في كل صفحات الإصدارات (المسودات تظهر لصاحب الصلاحية). خطأ الشبكة يوقف البناء ولا يُعتبر «غير موجود».
find_asset() {
  local page=1 out n
  ASSET_ID=""
  while :; do
    out="$(gh api "repos/$REPO/releases?per_page=100&page=$page")"
    n="$(echo "$out" | jq 'length')"
    [ "$n" -eq 0 ] && return 0
    ASSET_ID="$(echo "$out" | jq -r --arg t "$TAG" --arg a "$ASSET" \
      '[.[] | select(.tag_name == $t) | .assets[] | select(.name == $a) | .id][0] // empty')"
    [ -n "$ASSET_ID" ] && return 0
    page=$((page + 1))
  done
}

if [ -n "${KEYSTORE_B64:-}" ]; then
  [ -n "${KEYSTORE_PASS:-}" ] || { echo "::error::يوجد KEYSTORE_B64 بلا KEYSTORE_PASS"; exit 1; }
  echo "$KEYSTORE_B64" | base64 -d > "$KS"
  MODE=secret
elif [ -n "${KEYSTORE_PASS:-}" ]; then
  if [ "${#KEYSTORE_PASS}" -lt 8 ]; then
    echo "::error::السر KEYSTORE_PASS قصير جدًا (8 أحرف على الأقل، والأفضل 12+)"; exit 1
  fi
  find_asset
  if [ -n "$ASSET_ID" ]; then
    gh api -H "Accept: application/octet-stream" "repos/$REPO/releases/assets/$ASSET_ID" > "$KS.enc"
    if ! dec "$KS.enc" "$KS" 2>/dev/null; then
      echo "::error::تعذّر فك مفتاح التوقيع المحفوظ في المسودة «$TAG». هل تغيّر السر KEYSTORE_PASS؟ أرجِع الكلمة القديمة. (لن يُولَّد مفتاح جديد حتى لا ينكسر التحديث)"
      exit 1
    fi
    keytool -list -keystore "$KS" -storepass:env KEYSTORE_PASS >/dev/null
    MODE=stored
  else
    gen
    enc "$KS" "$KS.enc"
    gh release create "$TAG" "$KS.enc#$ASSET" --draft \
      --title "مفتاح توقيع التطبيق (مشفّر) — لا تحذف هذه المسودة" \
      --notes "هذا الملف هو مفتاح توقيع تطبيق «وكيل الغاز» مشفّرًا بكلمة السر KEYSTORE_PASS (AES-256 + PBKDF2).
البناء يستعمله لتوقيع كل إصدار بالمفتاح نفسه، وبدونه لا يمكن تثبيت التحديث فوق النسخة القديمة.
- لا تحذف هذه المسودة ولا تنشرها، ولا تغيّر السر KEYSTORE_PASS.
- يُستحسن تنزيل الملف وحفظه في مكان آمن (Google Drive مثلًا) مع تذكّر كلمة السر." >/dev/null
    MODE=created
    echo "::notice::وُلّد مفتاح توقيع ثابت وحُفظ مشفّرًا في المسودة «$TAG»."
  fi
else
  KEYSTORE_PASS="$(openssl rand -hex 24)"
  export KEYSTORE_PASS
  echo "::add-mask::$KEYSTORE_PASS"
  gen
  MODE=ephemeral
  echo "::warning::لا يوجد السر KEYSTORE_PASS في المستودع: وُقّع هذا البناء بمفتاح مؤقت (نسخة تجريبية لا يمكن التحديث فوقها). أضف السر من Settings ← Secrets and variables ← Actions."
fi

{
  echo "KEYSTORE_FILE=$KS"
  echo "KEYSTORE_PASS=$KEYSTORE_PASS"
  echo "KEY_ALIAS=$ALIAS"
  echo "SIGN_MODE=$MODE"
} >> "$GITHUB_ENV"
echo "signing: $MODE"
