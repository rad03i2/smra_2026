#!/usr/bin/env bash
# يجهّز مشروع أندرويد المولَّد من Capacitor (android/) بعد `npx cap add/sync android`.
# آمن للتكرار (idempotent). يُشغَّل في GitHub Actions قبل Gradle، ويمكن تشغيله محليًا.
#
# المتغيرات (اختيارية):
#   BUILD_NUMBER   رقم البناء ← versionCode و versionName (رقم تشغيل Actions)
#   KEYSTORE_FILE  مسار مفتاح التوقيع ← يُضاف signingConfig للإصدار release
#   KEYSTORE_PASS  كلمة مرور المفتاح (تقرؤها Gradle وقت البناء من البيئة، لا تُكتب في أي ملف)
#   KEY_ALIAS      اسم المفتاح داخل الـkeystore (افتراضيًا gasagent)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
A="$ROOT/android"
APP="$A/app"
RES="$APP/src/main/res"
[ -d "$APP" ] || { echo "android/ غير موجود: شغّل npx cap add android أولًا" >&2; exit 1; }

APP_ID="$(node -p "require('$ROOT/capacitor.config.json').appId")"
PKG_DIR="$APP/src/main/java/${APP_ID//.//}"

# 1) الكود الأصلي
mkdir -p "$PKG_DIR"
cp "$ROOT"/native/droid/*.java "$PKG_DIR/"

# 2) الموارد: الأيقونات (مولّدة بـ scripts/build-app-icon.mjs) + الأنماط والألوان
rm -f "$RES/drawable-v24/ic_launcher_foreground.xml" "$RES/drawable/ic_launcher_background.xml"
rm -f "$RES"/drawable*/splash.png
cp -R "$ROOT/branding/android/res/." "$RES/"
cp -R "$ROOT/native/res/." "$RES/"
node "$ROOT/scripts/widget-res.mjs" "$RES" "$APP/src/main/AndroidManifest.xml"

# صوت قناة الإشعارات: www/sounds/notify.wav ← res/raw/gas_notify.wav
if [ -f "$ROOT/www/sounds/notify.wav" ]; then
  mkdir -p "$RES/raw"
  cp "$ROOT/www/sounds/notify.wav" "$RES/raw/gas_notify.wav"
fi

# 3) AndroidManifest: الأذونات + adjustResize + <queries> (واتساب، التعرف على الكلام، SMS)
#    «اسم:رقم» = maxSdkVersion (أذونات البلوتوث القديمة حتى أندرويد 11 فقط)
PERMS="INTERNET VIBRATE POST_NOTIFICATIONS RECEIVE_BOOT_COMPLETED WAKE_LOCK SCHEDULE_EXACT_ALARM USE_EXACT_ALARM REQUEST_IGNORE_BATTERY_OPTIMIZATIONS RECORD_AUDIO READ_CONTACTS WRITE_CONTACTS BLUETOOTH:30 BLUETOOTH_ADMIN:30 BLUETOOTH_CONNECT REQUEST_INSTALL_PACKAGES" PKG="$APP_ID" node - "$APP/src/main/AndroidManifest.xml" <<'NODE'
const fs = require('fs');
const f = process.argv[2];
let x = fs.readFileSync(f, 'utf8');
for (const p of process.env.PERMS.split(/\s+/).filter(Boolean)) {
  const [name, max] = p.split(':');
  const tag = `<uses-permission android:name="android.permission.${name}"${max ? ` android:maxSdkVersion="${max}"` : ''} />`;
  if (!x.includes(`android.permission.${name}"`)) x = x.replace('</manifest>', `    ${tag}\n</manifest>`);
}
if (!x.includes('windowSoftInputMode')) {
  x = x.replace('android:name=".MainActivity"', 'android:name=".MainActivity"\n            android:windowSoftInputMode="adjustResize"');
}
if (!x.includes('<queries>')) {
  x = x.replace('<application', `<queries>
        <package android:name="com.whatsapp" />
        <package android:name="com.whatsapp.w4b" />
        <intent><action android:name="android.speech.RecognitionService" /></intent>
        <intent><action android:name="android.intent.action.SENDTO" /><data android:scheme="smsto" /></intent>
        <intent><action android:name="android.intent.action.VIEW" /><data android:scheme="https" /></intent>
    </queries>

    <application`);
}
if (!x.includes('android.intent.action.TTS_SERVICE')) {
  x = x.replace('</queries>', '    <intent><action android:name="android.intent.action.TTS_SERVICE" /></intent>\n    </queries>');
}
fs.writeFileSync(f, x);
NODE

# مكتبة BiometricPrompt (القفل بالبصمة/رمز الهاتف)
if ! grep -q "androidx.biometric" "$APP/build.gradle"; then
  printf '\n// --- مضاف بـ scripts/patch-android.sh: القفل بالبصمة ---\ndependencies {\n    implementation "androidx.biometric:biometric:1.1.0"\n}\n' >> "$APP/build.gradle"
fi

# 4) رقم الإصدار = رقم البناء
GRADLE="$APP/build.gradle"
if [ -n "${BUILD_NUMBER:-}" ]; then
  sed -i -E "s/versionCode [0-9]+/versionCode ${BUILD_NUMBER}/; s/versionName \"[^\"]*\"/versionName \"${BUILD_NUMBER}\"/" "$GRADLE"
fi

# معلومات البناء للتطبيق (التحديث داخل التطبيق يحذّر إن كانت النسخة المثبّتة تجريبية بمفتاح مؤقت)
PUB="$APP/src/main/assets/public"
if [ -d "$PUB" ]; then
  SIGNED=false
  case "${SIGN_MODE:-}" in secret|created|stored) SIGNED=true ;; esac
  printf '{"build":%s,"signed":%s}\n' "${BUILD_NUMBER:-0}" "$SIGNED" > "$PUB/build-info.json"
fi

# 5) التوقيع بمفتاح ثابت (بدونه يرفض أندرويد التحديث فوق النسخة القديمة)
if [ -n "${KEYSTORE_FILE:-}" ] && ! grep -q "gasRelease" "$GRADLE"; then
  cat >> "$GRADLE" <<'GRADLE'

// --- مضاف بـ scripts/patch-android.sh: توقيع ثابت + تعطيل lint الحاجب للبناء ---
android {
    signingConfigs {
        gasRelease {
            storeFile file(System.getenv("KEYSTORE_FILE"))
            storePassword System.getenv("KEYSTORE_PASS")
            keyAlias(System.getenv("KEY_ALIAS") ?: "gasagent")
            keyPassword(System.getenv("KEY_PASS") ?: System.getenv("KEYSTORE_PASS"))
        }
    }
    buildTypes {
        release {
            signingConfig signingConfigs.gasRelease
        }
    }
    lint {
        checkReleaseBuilds false
        abortOnError false
    }
}
GRADLE
fi

echo "patch-android: ok (appId=$APP_ID, build=${BUILD_NUMBER:-dev}, signed=$([ -n "${KEYSTORE_FILE:-}" ] && echo yes || echo no))"
