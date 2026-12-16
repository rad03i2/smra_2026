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
#  3) بلا أسرار: يُولَّد المفتاح مرة بكلمة عشوائية، ويُحفظ المفتاح المشفّر وكلمته (keystore.pass) في المسودة نفسها.
#     المفتاح الموجود في المسودة يُستعمل دائمًا قبل أي شيء آخر، فلا ينكسر التحديث إن أُضيف السر لاحقًا.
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

PASS_ASSET="release.keystore.pass"  # اسم الملف المرفوع (النص بعد # في gh release create عنوان لا اسم)

# يبحث في كل صفحات الإصدارات (المسودات تظهر لمن له صلاحية الكتابة، ومنها GITHUB_TOKEN بـcontents:write)
# عن مسودة signing-key ← ENC_ID (المفتاح المشفّر) وPASS_ID (كلمة المفتاح إن وُلّدت تلقائيًا).
# خطأ الشبكة يوقف البناء ولا يُعتبر «غير موجود» (حتى لا يُولَّد مفتاح ثانٍ أبدًا).
find_assets() {
  local page=1 out n rel
  ENC_ID=""; PASS_ID=""
  while :; do
    out="$(gh api "repos/$REPO/releases?per_page=100&page=$page")"
    n="$(echo "$out" | jq 'length')"
    [ "$n" -eq 0 ] && return 0
    rel="$(echo "$out" | jq -c --arg t "$TAG" '[.[] | select(.tag_name == $t)][0] // empty')"
    if [ -n "$rel" ]; then
      ENC_ID="$(echo "$rel" | jq -r --arg a "$ASSET" '[.assets[] | select(.name == $a or .label == $a) | .id][0] // empty')"
      PASS_ID="$(echo "$rel" | jq -r --arg a "$PASS_ASSET" '[.assets[] | select(.name == $a or .name == "keystore.pass" or .label == "keystore.pass") | .id][0] // empty')"
      return 0
    fi
    page=$((page + 1))
  done
}
dl() { gh api -H "Accept: application/octet-stream" "repos/$REPO/releases/assets/$1" > "$2"; }

if [ -n "${KEYSTORE_B64:-}" ]; then
  [ -n "${KEYSTORE_PASS:-}" ] || { echo "::error::يوجد KEYSTORE_B64 بلا KEYSTORE_PASS"; exit 1; }
  echo "$KEYSTORE_B64" | base64 -d > "$KS"
  MODE=secret
else
  find_assets
  if [ -n "$ENC_ID" ]; then
    # المفتاح موجود: لا يُولَّد غيره أبدًا. الكلمة من المسودة (توليد تلقائي) أو من السر.
    if [ -n "$PASS_ID" ]; then
      dl "$PASS_ID" "$KS.pass"
      KEYSTORE_PASS="$(tr -d '\r\n' < "$KS.pass")"; export KEYSTORE_PASS
      echo "::add-mask::$KEYSTORE_PASS"
    elif [ -z "${KEYSTORE_PASS:-}" ]; then
      echo "::error::مفتاح التوقيع في المسودة «$TAG» مشفّر بالسر KEYSTORE_PASS وهو غير موجود الآن. أرجِع السر."; exit 1
    fi
    dl "$ENC_ID" "$KS.enc"
    if ! dec "$KS.enc" "$KS" 2>/dev/null; then
      echo "::error::تعذّر فك مفتاح التوقيع المحفوظ في المسودة «$TAG». هل تغيّر السر KEYSTORE_PASS؟ أرجِع الكلمة القديمة. (لن يُولَّد مفتاح جديد حتى لا ينكسر التحديث)"
      exit 1
    fi
    keytool -list -keystore "$KS" -storepass:env KEYSTORE_PASS >/dev/null
    MODE=stored
  else
    rm -f "$KS.pass"
    FILES=("$KS.enc")
    if [ -n "${KEYSTORE_PASS:-}" ]; then
      [ "${#KEYSTORE_PASS}" -ge 8 ] || { echo "::error::السر KEYSTORE_PASS قصير جدًا (8 أحرف على الأقل)"; exit 1; }
      HOW="مشفّرًا بكلمة السر KEYSTORE_PASS (AES-256 + PBKDF2). لا تغيّر السر."
    else
      # بلا أسرار: كلمة عشوائية تُحفظ في المسودة نفسها. المسودات خاصة (لا يراها إلا من له صلاحية الكتابة).
      KEYSTORE_PASS="$(openssl rand -hex 24)"; export KEYSTORE_PASS
      echo "::add-mask::$KEYSTORE_PASS"
      printf '%s' "$KEYSTORE_PASS" > "$KS.pass"
      FILES+=("$KS.pass")
      HOW="مع كلمته (keystore.pass). المسودات لا يراها إلا صاحب المستودع."
    fi
    gen
    enc "$KS" "$KS.enc"
    gh release create "$TAG" "${FILES[@]}" --draft \
      --title "مفتاح توقيع التطبيق — لا تحذف هذه المسودة" \
      --notes "هذا مفتاح توقيع تطبيق «وكيل الغاز» $HOW
البناء يوقّع به كل إصدار، وبدونه لا يمكن تثبيت التحديث فوق النسخة المثبّتة.
- لا تحذف هذه المسودة ولا تنشرها.
- يُستحسن تنزيل ملفاتها وحفظها في مكان آمن." >/dev/null
    # تحقق أن البناءات القادمة ستجده (وإلا لولّد كل بناء مفتاحًا جديدًا). قائمة الإصدارات قد تتأخر ثواني.
    for t in 2 4 8 16 30; do
      find_assets
      if [ -n "$ENC_ID" ] && { [ ! -f "$KS.pass" ] || [ -n "$PASS_ID" ]; }; then break; fi
      sleep "$t"
    done
    [ -n "$ENC_ID" ] || { echo "::error::حُفظ المفتاح لكن تعذّر العثور عليه في المسودة «$TAG»"; exit 1; }
    if [ -f "$KS.pass" ] && [ -z "$PASS_ID" ]; then echo "::error::حُفظ المفتاح لكن ملف كلمته غير موجود في المسودة «$TAG»"; exit 1; fi
    MODE=created
    echo "::notice::وُلّد مفتاح توقيع ثابت وحُفظ في المسودة «$TAG»."
  fi
fi

{
  echo "KEYSTORE_FILE=$KS"
  echo "KEYSTORE_PASS=$KEYSTORE_PASS"
  echo "KEY_ALIAS=$ALIAS"
  echo "SIGN_MODE=$MODE"
} >> "$GITHUB_ENV"
echo "signing: $MODE"
